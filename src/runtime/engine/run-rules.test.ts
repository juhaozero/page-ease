// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";

import { loadRuleRegistry } from "../../rules/registry/rule-registry";
import type { RegisteredRule } from "../../rules/registry/types";
import {
  DEFAULT_SETTINGS,
  DEFAULT_SITE_FEATURES,
  type PageEaseSettings,
  type SiteFeatures,
  type SitePreferences,
} from "../../shared/settings/settings";
import { HIDE_ATTRIBUTE } from "../dom/protection";
import { UndoManager } from "../undo/undo-manager";
import { runRules } from "./run-rules";

function rawRule(
  id: string,
  overrides: Record<string, unknown> = {},
  actions?: unknown[],
) {
  return {
    schemaVersion: 1,
    id,
    name: `Rule ${id}`,
    version: "1.0.0",
    matches: [{ host: "example.com" }],
    enabledByDefault: true,
    riskLevel: "low",
    actions: actions ?? [
      {
        id: "hide",
        type: "hide-element",
        selector: `.${id}`,
        enabled: true,
      },
    ],
    ...overrides,
  };
}

function userRecord(
  id: string,
  overrides: Record<string, unknown> = {
    matches: [{ host: "example.com" }],
  },
) {
  return {
    id,
    rule: rawRule(id, overrides),
    enabled: true,
    createdAt: 1,
    updatedAt: 1,
  };
}

function load(
  builtin: unknown[] = [],
  userRules: unknown[] = [],
): RegisteredRule[] {
  return loadRuleRegistry({ builtin, userRules }).rules;
}

function settings(overrides: Partial<PageEaseSettings> = {}): PageEaseSettings {
  return {
    ...DEFAULT_SETTINGS,
    enabled: true,
    manualRulesEnabled: true,
    ...overrides,
  };
}

function site(overrides: Partial<SitePreferences> = {}): SitePreferences {
  return {
    hostname: "example.com",
    enabled: true,
    configured: true,
    features: { ...DEFAULT_SITE_FEATURES },
    ...overrides,
  };
}

const NO_SITE_FEATURES: SiteFeatures = {
  restoreSelection: false,
  restoreCopy: false,
  restoreContextMenu: false,
  cleanupOverlays: false,
};

function siteWithFeatures(
  features: Partial<SitePreferences["features"]>,
): SitePreferences {
  return site({ features: { ...NO_SITE_FEATURES, ...features } });
}

beforeEach(() => {
  document.head.innerHTML = "";
  document.body.innerHTML = "";
});

describe("rule runner gating", () => {
  it("does not run rules when the global or site switch is disabled", () => {
    document.body.innerHTML = `<div class="user-rule"></div>`;
    const rules = load([], [userRecord("user-rule")]);
    const url = "https://example.com/";

    expect(
      runRules(document, url, rules, new UndoManager(), {
        settings: settings({ enabled: false }),
        sitePreferences: site(),
      }).results,
    ).toEqual([]);
    expect(
      runRules(document, url, rules, new UndoManager(), {
        settings: settings(),
        sitePreferences: site({ enabled: false }),
      }).results,
    ).toEqual([]);
    expect(document.querySelector("[data-pageease-hidden]")).toBeNull();
  });

  it("requires manualRulesEnabled for user rules", () => {
    document.body.innerHTML = `<div class="user-rule"></div>`;
    const rules = load([], [userRecord("user-rule")]);
    const url = "https://example.com/";
    const cleanupOn = siteWithFeatures({ cleanupOverlays: true });

    const disabled = runRules(document, url, rules, new UndoManager(), {
      settings: settings({ manualRulesEnabled: false }),
      sitePreferences: cleanupOn,
    });
    expect(disabled.results).toEqual([]);
    expect(
      document.querySelector(".user-rule")?.hasAttribute(HIDE_ATTRIBUTE),
    ).toBe(false);

    const enabled = runRules(document, url, rules, new UndoManager(), {
      settings: settings({ manualRulesEnabled: true }),
      sitePreferences: cleanupOn,
    });
    expect(enabled.results).toMatchObject([
      { ruleId: "user-rule", actionId: "hide", status: "applied" },
    ]);
    expect(
      document.querySelector(".user-rule")?.getAttribute(HIDE_ATTRIBUTE),
    ).toBe("true");
  });

  it("gates user rules by the matching site feature", () => {
    document.body.innerHTML = `<div class="user-rule" style="user-select:none">x</div>`;
    const rules = load(
      [],
      [
        userRecord("user-rule", {
          matches: [{ host: "example.com" }],
          actions: [
            { id: "restore", type: "restore-selection", enabled: true },
            {
              id: "hide",
              type: "hide-element",
              selector: ".user-rule",
              enabled: true,
            },
          ],
        }),
      ],
    );
    const url = "https://example.com/";

    const featuresOff = runRules(document, url, rules, new UndoManager(), {
      settings: settings(),
      sitePreferences: site({ features: { ...NO_SITE_FEATURES } }),
    });
    expect(featuresOff.results).toEqual([]);
    expect(
      document.querySelector(".user-rule")?.hasAttribute(HIDE_ATTRIBUTE),
    ).toBe(false);

    const selectionOnly = runRules(document, url, rules, new UndoManager(), {
      settings: settings(),
      sitePreferences: siteWithFeatures({ restoreSelection: true }),
    });
    expect(selectionOnly.results.map((result) => result.actionId)).toEqual([
      "restore",
    ]);
    expect(
      document.querySelector(".user-rule")?.hasAttribute(HIDE_ATTRIBUTE),
    ).toBe(false);

    const cleanupOnly = runRules(document, url, rules, new UndoManager(), {
      settings: settings(),
      sitePreferences: siteWithFeatures({ cleanupOverlays: true }),
    });
    expect(cleanupOnly.results.map((result) => result.actionId)).toEqual([
      "hide",
    ]);
    expect(
      document.querySelector(".user-rule")?.getAttribute(HIDE_ATTRIBUTE),
    ).toBe("true");
  });

  it("gates built-in rules by autoRepairEnabled and the matching site feature", () => {
    document.body.innerHTML = `<div class="builtin-rule"></div>`;
    const rules = load([rawRule("builtin-rule")], []);
    const url = "https://example.com/";

    const autoOff = runRules(document, url, rules, new UndoManager(), {
      settings: settings({ autoRepairEnabled: false }),
      sitePreferences: site(),
    });
    expect(autoOff.results).toEqual([]);

    const featureOff = runRules(document, url, rules, new UndoManager(), {
      settings: settings({ autoRepairEnabled: true }),
      sitePreferences: site({ features: { ...NO_SITE_FEATURES } }),
    });
    expect(featureOff.results).toEqual([]);

    const enabled = runRules(document, url, rules, new UndoManager(), {
      settings: settings({ autoRepairEnabled: true }),
      sitePreferences: site({
        features: { ...DEFAULT_SITE_FEATURES, cleanupOverlays: true },
      }),
    });
    expect(enabled.results).toMatchObject([
      { ruleId: "builtin-rule", status: "applied" },
    ]);
  });

  it("filters built-in actions by feature type", () => {
    document.body.innerHTML = `<div class="selection-rule" style="user-select:none">x</div>`;
    const rules = load(
      [
        rawRule("selection-rule", { matches: [{ host: "example.com" }] }, [
          { id: "restore", type: "restore-selection", enabled: true },
          {
            id: "hide",
            type: "hide-element",
            selector: ".selection-rule",
            enabled: true,
          },
        ]),
      ],
      [],
    );

    const disabled = runRules(
      document,
      "https://example.com/",
      rules,
      new UndoManager(),
      {
        settings: settings({ autoRepairEnabled: true }),
        sitePreferences: siteWithFeatures({ cleanupOverlays: true }),
      },
    );
    expect(disabled.results.map((result) => result.actionId)).toEqual(["hide"]);

    const selection = runRules(
      document,
      "https://example.com/",
      rules,
      new UndoManager(),
      {
        settings: settings({ autoRepairEnabled: true }),
        sitePreferences: siteWithFeatures({ restoreSelection: true }),
      },
    );
    expect(selection.results.map((result) => result.actionId)).toEqual([
      "restore",
    ]);
  });
});

describe("rule runner execution", () => {
  it("isolates failed actions and continues with other rules", () => {
    document.body.innerHTML = `<div class="good"></div>`;
    const rules = load(
      [],
      [
        userRecord("broken", {
          matches: [{ host: "example.com" }],
          actions: [
            {
              id: "bad-selector",
              type: "hide-element",
              selector: "div[",
              enabled: true,
            },
          ],
        }),
        userRecord("good", {
          matches: [{ host: "example.com" }],
          actions: [
            {
              id: "hide-good",
              type: "hide-element",
              selector: ".good",
              enabled: true,
            },
          ],
        }),
      ],
    );

    const outcome = runRules(
      document,
      "https://example.com/",
      rules,
      new UndoManager(),
      {
        settings: settings(),
        sitePreferences: siteWithFeatures({ cleanupOverlays: true }),
      },
    );

    expect(outcome.results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: "broken",
          status: "failed",
          code: "INVALID_SELECTOR",
        }),
        expect.objectContaining({
          ruleId: "good",
          actionId: "hide-good",
          status: "applied",
        }),
      ]),
    );
    expect(document.querySelector(".good")?.getAttribute(HIDE_ATTRIBUTE)).toBe(
      "true",
    );
  });

  it("reports planner conflicts as skipped results and hides only once", () => {
    document.body.innerHTML = `<div class="overlay"></div>`;
    const rules = load(
      [],
      [
        userRecord("low-rule", {
          priority: 0,
          matches: [{ host: "example.com" }],
          actions: [
            {
              id: "hide-overlay",
              type: "hide-element",
              selector: ".overlay",
              enabled: true,
            },
          ],
        }),
        userRecord("high-rule", {
          priority: 5,
          matches: [{ host: "example.com" }],
          actions: [
            {
              id: "remove-overlay",
              type: "hide-element",
              selector: ".overlay",
              enabled: true,
            },
          ],
        }),
      ],
    );

    const outcome = runRules(
      document,
      "https://example.com/",
      rules,
      new UndoManager(),
      {
        settings: settings(),
        sitePreferences: siteWithFeatures({ cleanupOverlays: true }),
      },
    );

    expect(outcome.conflicts).toHaveLength(1);
    expect(outcome.results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: "high-rule",
          status: "applied",
        }),
        expect.objectContaining({
          ruleId: "low-rule",
          status: "skipped",
          code: "ACTION_CONFLICT",
        }),
      ]),
    );
  });

  it("skips remove-element by default even for user rules", () => {
    document.body.innerHTML = `<div class="remove-me"></div>`;
    const rules = load(
      [],
      [
        userRecord("remove-rule", {
          matches: [{ host: "example.com" }],
          riskLevel: "low",
          actions: [
            {
              id: "remove-action",
              type: "remove-element",
              selector: ".remove-me",
              enabled: true,
            },
          ],
        }),
      ],
    );

    const outcome = runRules(
      document,
      "https://example.com/",
      rules,
      new UndoManager(),
      {
        settings: settings(),
        sitePreferences: siteWithFeatures({ cleanupOverlays: true }),
      },
    );

    expect(outcome.results[0]).toMatchObject({
      status: "skipped",
      code: "REMOVE_ELEMENT_NOT_ALLOWED",
    });
    expect(document.querySelector(".remove-me")).not.toBeNull();
  });

  it("allows explicit test-only remove execution and undo", () => {
    document.body.innerHTML = `<div class="remove-me"></div>`;
    const rules = load(
      [],
      [
        userRecord("remove-rule", {
          matches: [{ host: "example.com" }],
          actions: [
            {
              id: "remove-action",
              type: "remove-element",
              selector: ".remove-me",
              enabled: true,
            },
          ],
        }),
      ],
    );
    const undoManager = new UndoManager();

    const outcome = runRules(
      document,
      "https://example.com/",
      rules,
      undoManager,
      {
        settings: settings(),
        sitePreferences: siteWithFeatures({ cleanupOverlays: true }),
        allowRemoveElement: true,
      },
    );
    expect(outcome.results[0]?.status).toBe("applied");
    expect(document.querySelector(".remove-me")).toBeNull();
    expect(undoManager.undoLast().status).toBe("undone");
    expect(document.querySelector(".remove-me")).not.toBeNull();
  });
});
