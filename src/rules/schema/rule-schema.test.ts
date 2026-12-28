import { describe, expect, it } from "vitest";

import {
  DEFAULT_MAX_MATCHES,
  DEFAULT_RULE_PRIORITY,
  RULE_SCHEMA_VERSION,
  validateSiteRule,
} from "./rule-schema";

function baseRule(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    id: "example-site-cleanup",
    name: "Example Site Cleanup",
    version: "1.0.0",
    matches: [{ host: "example.com" }],
    enabledByDefault: false,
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
  };
}

describe("rule schema validation", () => {
  it("accepts a minimal valid rule and applies documented defaults", () => {
    const result = validateSiteRule(baseRule());

    expect(result.diagnostics).toEqual([]);
    expect(result.rule).toMatchObject({
      schemaVersion: RULE_SCHEMA_VERSION,
      priority: DEFAULT_RULE_PRIORITY,
      matches: [{ host: "example.com", includeSubdomains: false }],
      actions: [
        {
          id: "hide-overlay",
          maxMatches: DEFAULT_MAX_MATCHES,
        },
      ],
    });
  });

  it("allows optional description, author and license text", () => {
    const result = validateSiteRule(
      baseRule({
        description: "Hides a known overlay.",
        author: "PageEase Contributors",
        license: "MIT",
      }),
    );

    expect(result.rule).toMatchObject({
      description: "Hides a known overlay.",
      author: "PageEase Contributors",
      license: "MIT",
    });
  });

  it("normalizes hosts and rejects hosts with URL parts", () => {
    const valid = validateSiteRule(
      baseRule({
        matches: [{ host: "EXAMPLE.COM." }, { host: "例子.测试" }],
      }),
    );
    expect(valid.rule?.matches.map((match) => match.host)).toEqual([
      "example.com",
      "xn--fsqu00a.xn--0zwm56d",
    ]);

    for (const host of [
      "https://example.com",
      "example.com/path",
      "example.com:443",
      "*.example.com",
    ]) {
      const invalid = validateSiteRule(baseRule({ matches: [{ host }] }));
      expect(invalid.rule).toBeNull();
      expect(invalid.diagnostics).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: "INVALID_HOST" }),
        ]),
      );
    }
  });

  it("accepts restricted path globs and rejects invalid patterns", () => {
    const valid = validateSiteRule(
      baseRule({
        matches: [{ host: "example.com", paths: ["/articles/*"] }],
      }),
    );
    expect(valid.rule?.matches[0]?.paths).toEqual(["/articles/*"]);

    for (const pattern of ["", "articles/*", "/articles/?q=1", "/a\\d+"]) {
      const invalid = validateSiteRule(
        baseRule({
          matches: [{ host: "example.com", paths: [pattern] }],
        }),
      );
      expect(invalid.rule, pattern).toBeNull();
      expect(invalid.diagnostics).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: "INVALID_PATH_PATTERN" }),
        ]),
      );
    }
  });

  it("rejects missing required fields and unknown top-level fields", () => {
    const missingName = baseRule();
    delete (missingName as Record<string, unknown>).name;
    expect(validateSiteRule(missingName)).toMatchObject({
      rule: null,
      diagnostics: [expect.objectContaining({ code: "INVALID_RULE_FIELD" })],
    });

    const unknownField = validateSiteRule(
      baseRule({ script: "alert('never')" }),
    );
    expect(unknownField.rule).toBeNull();
    expect(unknownField.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "INVALID_RULE_FIELD" }),
      ]),
    );
  });

  it("rejects unknown schema versions before other validation", () => {
    const result = validateSiteRule(
      baseRule({ schemaVersion: 2, actions: [{ type: "unknown" }] }),
    );

    expect(result.rule).toBeNull();
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        code: "UNSUPPORTED_SCHEMA_VERSION",
        ruleId: "example-site-cleanup",
        field: "schemaVersion",
      }),
    ]);
  });

  it("keeps valid actions and reports unknown action types in isolation", () => {
    const result = validateSiteRule(
      baseRule({
        actions: [
          {
            id: "hide-overlay",
            type: "hide-element",
            selector: ".overlay",
            enabled: true,
          },
          {
            id: "evil-script",
            type: "run-script",
            enabled: true,
          },
        ],
      }),
    );

    expect(result.rule?.actions.map((action) => action.id)).toEqual([
      "hide-overlay",
    ]);
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        code: "UNKNOWN_ACTION_TYPE",
        ruleId: "example-site-cleanup",
        actionId: "evil-script",
      }),
    ]);
  });

  it("rejects a rule when no actions remain valid", () => {
    const result = validateSiteRule(
      baseRule({
        actions: [{ id: "bad", type: "eval", enabled: true }],
      }),
    );

    expect(result.rule).toBeNull();
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "UNKNOWN_ACTION_TYPE" }),
        expect.objectContaining({ code: "NO_VALID_ACTIONS" }),
      ]),
    );
  });

  it("supports every schemaVersion 1 action type", () => {
    const result = validateSiteRule(
      baseRule({
        actions: [
          { id: "hide-1", type: "hide-element", selector: ".a", enabled: true },
          {
            id: "remove-1",
            type: "remove-element",
            selector: ".b",
            enabled: true,
          },
          { id: "select", type: "restore-selection", enabled: true },
          { id: "copy", type: "restore-copy", enabled: true },
          { id: "menu", type: "restore-context-menu", enabled: true },
          { id: "scroll", type: "restore-scroll", enabled: true },
        ],
      }),
    );

    expect(result.rule?.actions.map((action) => action.type)).toEqual([
      "hide-element",
      "remove-element",
      "restore-selection",
      "restore-copy",
      "restore-context-menu",
      "restore-scroll",
    ]);
  });

  it("rejects invalid, missing and page-wide selectors per action", () => {
    for (const action of [
      { id: "a", type: "hide-element", selector: "", enabled: true },
      { id: "a", type: "hide-element", selector: "*", enabled: true },
      { id: "a", type: "hide-element", selector: "body", enabled: true },
      {
        id: "a",
        type: "hide-element",
        selector: "html > body *",
        enabled: true,
      },
      { id: "a", type: "hide-element", selector: ":root", enabled: true },
      { id: "a", type: "hide-element", enabled: true },
      { id: "a", type: "hide-element", selector: ".ok", enabled: "yes" },
    ]) {
      const result = validateSiteRule(baseRule({ actions: [action] }));
      expect(result.rule, JSON.stringify(action)).toBeNull();
      expect(
        result.diagnostics.some(
          (diagnostic) =>
            diagnostic.code === "INVALID_SELECTOR" ||
            diagnostic.code === "INVALID_ACTION_FIELD",
        ),
      ).toBe(true);
    }
  });

  it("enforces the maxMatches range and default", () => {
    const defaulted = validateSiteRule(baseRule());
    expect(defaulted.rule?.actions[0]).toMatchObject({
      maxMatches: DEFAULT_MAX_MATCHES,
    });

    const explicit = validateSiteRule(
      baseRule({
        actions: [
          {
            id: "hide-overlay",
            type: "hide-element",
            selector: ".overlay",
            enabled: true,
            maxMatches: 100,
          },
        ],
      }),
    );
    expect(explicit.rule?.actions[0]).toMatchObject({ maxMatches: 100 });

    for (const maxMatches of [0, 101, 1.5, "20"]) {
      const result = validateSiteRule(
        baseRule({
          actions: [
            {
              id: "hide-overlay",
              type: "hide-element",
              selector: ".overlay",
              enabled: true,
              maxMatches,
            },
          ],
        }),
      );
      expect(result.rule, String(maxMatches)).toBeNull();
      expect(result.diagnostics).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: "INVALID_MAX_MATCHES" }),
        ]),
      );
    }
  });

  it("rejects extra fields on interaction and selector actions", () => {
    const extraOnInteraction = validateSiteRule(
      baseRule({
        actions: [
          {
            id: "menu",
            type: "restore-context-menu",
            enabled: true,
            selector: ".x",
          },
        ],
      }),
    );
    expect(extraOnInteraction.rule).toBeNull();
    expect(extraOnInteraction.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "INVALID_ACTION_FIELD" }),
      ]),
    );

    const extraOnSelector = validateSiteRule(
      baseRule({
        actions: [
          {
            id: "hide-overlay",
            type: "hide-element",
            selector: ".overlay",
            enabled: true,
            script: "alert(1)",
          },
        ],
      }),
    );
    expect(extraOnSelector.rule).toBeNull();
    expect(extraOnSelector.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "INVALID_ACTION_FIELD" }),
      ]),
    );
  });

  it("drops duplicate action ids and keeps the first declared action", () => {
    const result = validateSiteRule(
      baseRule({
        actions: [
          { id: "dup", type: "hide-element", selector: ".a", enabled: true },
          { id: "dup", type: "hide-element", selector: ".b", enabled: true },
        ],
      }),
    );

    expect(result.rule?.actions).toHaveLength(1);
    expect(result.rule?.actions[0]).toMatchObject({ selector: ".a" });
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        code: "DUPLICATE_ACTION_ID",
        actionId: "dup",
      }),
    ]);
  });

  it("rejects non-object input", () => {
    for (const value of [null, [], "rule", 42]) {
      const result = validateSiteRule(value);
      expect(result.rule).toBeNull();
      expect(result.diagnostics[0]).toMatchObject({
        code: "INVALID_RULE_FIELD",
      });
    }
  });
});
