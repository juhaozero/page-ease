import { describe, expect, it } from "vitest";

import {
  validateSiteRule,
  type SiteRule,
} from "../../rules/schema/rule-schema";
import { hostLabelCount, matchHost, normalizeHost } from "./host";
import { parsePageUrl } from "./page-location";
import {
  getPathPatternSpecificity,
  isValidPathPattern,
  matchPathPattern,
} from "./path";
import { matchRuleToUrl } from "./rule-matcher";

function makeRule(overrides: Partial<SiteRule> = {}): SiteRule {
  const parsed = validateSiteRule({
    schemaVersion: 1,
    id: "example-rule",
    name: "Example rule",
    version: "1.0.0",
    matches: [{ host: "example.com" }],
    enabledByDefault: true,
    riskLevel: "low",
    actions: [
      {
        id: "hide-overlay",
        type: "hide-element",
        selector: ".overlay",
        enabled: true,
      },
    ],
    ...overrides,
  });
  if (!parsed.rule) throw new Error("Expected a valid test rule.");
  return parsed.rule;
}

describe("host normalization and matching", () => {
  it("normalizes case, trailing dots, IDNs, localhost and IP literals", () => {
    expect(normalizeHost("EXAMPLE.COM.")).toBe("example.com");
    expect(normalizeHost("localhost")).toBe("localhost");
    expect(normalizeHost("127.0.0.1")).toBe("127.0.0.1");
    expect(normalizeHost("[::1]")).toBe("[::1]");
    expect(normalizeHost("例子.测试")).toBe("xn--fsqu00a.xn--0zwm56d");
  });

  it("rejects hosts carrying URL parts or invalid labels", () => {
    for (const invalid of [
      "",
      " ",
      "https://example.com",
      "example.com/path",
      "example.com:8080",
      "user@example.com",
      "example.com?x=1",
      "example.com#hash",
      "*.example.com",
      "example..com",
      "-example.com",
      "example-.com",
      "[not-ipv6]",
    ]) {
      expect(normalizeHost(invalid), invalid).toBeNull();
    }
  });

  it("matches exact hosts before explicit subdomain matches", () => {
    expect(matchHost("example.com", false, "example.com")).toBe("exact");
    expect(matchHost("example.com", false, "sub.example.com")).toBeNull();
    expect(matchHost("example.com", true, "sub.example.com")).toBe("subdomain");
    expect(matchHost("example.com", true, "deep.sub.example.com")).toBe(
      "subdomain",
    );
    expect(matchHost("example.com", true, "notexample.com")).toBeNull();
    expect(matchHost("localhost", true, "app.localhost")).toBe("subdomain");
    expect(matchHost("127.0.0.1", true, "1.127.0.0.1")).toBeNull();
    expect(matchHost("[::1]", true, "[::1]")).toBe("exact");
    expect(hostLabelCount("sub.example.com")).toBe(3);
  });
});

describe("path glob matching", () => {
  it("accepts restricted globs and rejects unsafe patterns", () => {
    expect(isValidPathPattern("/articles/*")).toBe(true);
    expect(isValidPathPattern("/")).toBe(true);
    expect(isValidPathPattern("")).toBe(false);
    expect(isValidPathPattern("articles/*")).toBe(false);
    expect(isValidPathPattern("/articles/?id=1")).toBe(false);
    expect(isValidPathPattern("/articles/#top")).toBe(false);
    expect(isValidPathPattern("/articles/\\d+")).toBe(false);
    expect(isValidPathPattern("/articles/ bad")).toBe(false);
    expect(isValidPathPattern("/articles/\u0007")).toBe(false);
  });

  it("treats only '*' as a wildcard and anchors the whole pathname", () => {
    expect(matchPathPattern("/articles/*", "/articles/hello")).toBe(true);
    expect(matchPathPattern("/articles/*", "/articles/a/b")).toBe(true);
    expect(matchPathPattern("/articles/*", "/articles/")).toBe(true);
    expect(matchPathPattern("/articles/*", "/articles")).toBe(false);
    expect(matchPathPattern("/articles/*", "/articles/hello/extra")).toBe(true);
    expect(matchPathPattern("/articles/*", "/articles2/hello")).toBe(false);
    expect(matchPathPattern("/articles/a.b", "/articles/a.b")).toBe(true);
    expect(matchPathPattern("/articles/a.b", "/articles/axb")).toBe(false);
    expect(getPathPatternSpecificity("/articles/*")).toEqual({
      literalLength: 10,
      wildcardCount: 1,
    });
  });
});

describe("page URL scope", () => {
  it("extracts normalized host and pathname from http(s) pages", () => {
    expect(
      parsePageUrl("https://user:pass@EXAMPLE.com./articles/1?x=1#top"),
    ).toEqual({ host: "example.com", pathname: "/articles/1" });
    expect(parsePageUrl("http://localhost:3000/app")).toEqual({
      host: "localhost",
      pathname: "/app",
    });
  });

  it("excludes non-web pages and extension stores", () => {
    for (const url of [
      "chrome://extensions/",
      "chrome-extension://abc/page.html",
      "edge://settings/profiles",
      "about:blank",
      "file:///C:/page.html",
      "https://chromewebstore.google.com/detail/abc",
      "https://chrome.google.com/webstore/category/extensions",
      "https://microsoftedge.microsoft.com/addons/detail/abc",
      "https://addons.mozilla.org/en-US/firefox/",
      "not a url",
    ]) {
      expect(parsePageUrl(url), url).toBeNull();
    }
    expect(parsePageUrl("https://chrome.google.com/search?q=1")).toEqual({
      host: "chrome.google.com",
      pathname: "/search",
    });
  });
});

describe("rule matching", () => {
  it("matches hosts and paths while ignoring query and hash", () => {
    const rule = makeRule({
      matches: [
        {
          host: "example.com",
          includeSubdomains: false,
          paths: ["/articles/*"],
        },
      ],
    });

    expect(
      matchRuleToUrl(rule, "https://example.com/articles/1?ref=x#part"),
    ).toMatchObject({
      hostKind: "exact",
      host: "example.com",
      pathDeclared: true,
      pathPattern: "/articles/*",
    });
    expect(matchRuleToUrl(rule, "https://example.com/other")).toBeNull();
    expect(
      matchRuleToUrl(rule, "https://sub.example.com/articles/1"),
    ).toBeNull();
  });

  it("chooses the most specific matching host and path declaration", () => {
    const rule = makeRule({
      matches: [
        { host: "example.com", includeSubdomains: true, paths: ["/*"] },
        {
          host: "example.com",
          includeSubdomains: false,
          paths: ["/articles/*"],
        },
        {
          host: "example.com",
          includeSubdomains: false,
          paths: ["/articles/featured"],
        },
      ],
    });

    const subdomainMatch = matchRuleToUrl(
      rule,
      "https://news.example.com/articles/1",
    );
    expect(subdomainMatch).toMatchObject({
      hostKind: "subdomain",
      pathPattern: "/*",
    });

    const exactMatch = matchRuleToUrl(
      rule,
      "https://example.com/articles/featured",
    );
    expect(exactMatch).toMatchObject({
      hostKind: "exact",
      pathPattern: "/articles/featured",
    });
  });

  it("does not match unsupported pages even when host matches", () => {
    const rule = makeRule();
    expect(matchRuleToUrl(rule, "chrome://example.com/")).toBeNull();
    expect(
      matchRuleToUrl(rule, "chrome-extension://example.com/page"),
    ).toBeNull();
  });
});
