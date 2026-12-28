import { describe, expect, it } from "vitest";

import { loadRuleRegistry } from "../../rules/registry/rule-registry";
import type { RegisteredRule } from "../../rules/registry/types";
import { planRuleExecution } from "./rule-planner";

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
        id: `hide-${id}`,
        type: "hide-element",
        selector: `.${id}`,
        enabled: true,
      },
    ],
    ...overrides,
  };
}

function load(builtin: unknown[], userRules: unknown[] = []): RegisteredRule[] {
  return loadRuleRegistry({ builtin, userRules }).rules;
}

function plannedIds(rules: RegisteredRule[], url = "https://example.com/") {
  return planRuleExecution({ url, rules }).actions.map(
    (action) => `${action.ruleId}:${action.actionId}`,
  );
}

describe("rule planner ordering", () => {
  it("orders by priority, host specificity, path specificity, rule id and action id", () => {
    const rules = load([
      rawRule(
        "broad-low",
        {
          matches: [{ host: "example.com", includeSubdomains: true }],
        },
        [
          {
            id: "hide-broad",
            type: "hide-element",
            selector: ".broad",
            enabled: true,
          },
        ],
      ),
      rawRule(
        "priority-high",
        {
          priority: 5,
          matches: [{ host: "example.com", includeSubdomains: true }],
        },
        [{ id: "a", type: "restore-scroll", enabled: true }],
      ),
      rawRule(
        "subdomain-parent",
        {
          matches: [{ host: "example.com", includeSubdomains: true }],
        },
        [
          {
            id: "hide-sub",
            type: "hide-element",
            selector: ".sub",
            enabled: true,
          },
        ],
      ),
      rawRule("exact-host", { matches: [{ host: "news.example.com" }] }, [
        { id: "a", type: "restore-copy", enabled: true },
      ]),
      rawRule(
        "exact-path-broad",
        {
          matches: [{ host: "news.example.com", paths: ["/articles/*"] }],
        },
        [{ id: "a", type: "hide-element", selector: ".a", enabled: true }],
      ),
      rawRule(
        "exact-path-specific",
        {
          matches: [
            { host: "news.example.com", paths: ["/articles/featured"] },
          ],
        },
        [{ id: "a", type: "hide-element", selector: ".b", enabled: true }],
      ),
      rawRule("zeta-tie", { matches: [{ host: "news.example.com" }] }, [
        { id: "b-action", type: "hide-element", selector: ".c", enabled: true },
        { id: "a-action", type: "restore-context-menu", enabled: true },
      ]),
      rawRule("alpha-tie", { matches: [{ host: "news.example.com" }] }, [
        { id: "a-action", type: "restore-selection", enabled: true },
      ]),
    ]);

    expect(
      plannedIds(rules, "https://news.example.com/articles/featured?x=1"),
    ).toEqual([
      "priority-high:a",
      "exact-path-specific:a",
      "exact-path-broad:a",
      "alpha-tie:a-action",
      "exact-host:a",
      "zeta-tie:a-action",
      "zeta-tie:b-action",
      "broad-low:hide-broad",
      "subdomain-parent:hide-sub",
    ]);
  });

  it("does not depend on input order or action declaration order", () => {
    const entries = [
      rawRule("same-id-b", { matches: [{ host: "example.com" }] }),
      rawRule("same-id-a", {
        matches: [{ host: "example.com", includeSubdomains: true }],
      }),
      rawRule("multi-action", {}, [
        { id: "z", type: "hide-element", selector: ".z", enabled: true },
        { id: "a", type: "restore-selection", enabled: true },
      ]),
    ];

    const forward = load(entries);
    const backward = load(
      [...entries].reverse().map((rule) => {
        const actions = (rule as { actions?: unknown[] }).actions;
        return actions ? { ...rule, actions: [...actions].reverse() } : rule;
      }),
    );

    const forwardPlan = planRuleExecution({
      url: "https://example.com/",
      rules: forward,
    });
    const backwardPlan = planRuleExecution({
      url: "https://example.com/",
      rules: backward,
    });

    expect(plannedIds(forward)).toEqual(plannedIds(backward));
    expect(forwardPlan).toEqual(backwardPlan);
  });

  it("does not let rule source decide ordering", () => {
    const rules = load(
      [rawRule("a-builtin")],
      [
        {
          id: "b-user",
          rule: rawRule("b-user"),
          enabled: true,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    );

    expect(plannedIds(rules)).toEqual([
      "a-builtin:hide-a-builtin",
      "b-user:hide-b-user",
    ]);
  });
});

describe("rule planner filtering", () => {
  it("excludes disabled rules, disabled actions and non-matching rules", () => {
    const rules = load([
      rawRule("disabled-rule", { enabledByDefault: false }),
      rawRule("matching", {}, [
        { id: "enabled-action", type: "restore-selection", enabled: true },
        { id: "disabled-action", type: "restore-copy", enabled: false },
      ]),
      rawRule("other-host", { matches: [{ host: "other.com" }] }),
      rawRule("other-path", {
        matches: [{ host: "example.com", paths: ["/blog/*"] }],
      }),
    ]);

    expect(plannedIds(rules)).toEqual(["matching:enabled-action"]);
  });

  it("returns an empty plan for unsupported pages", () => {
    const rules = load([rawRule("matching")]);
    expect(plannedIds(rules, "chrome://extensions/")).toEqual([]);
    expect(
      plannedIds(rules, "https://chromewebstore.google.com/detail/x"),
    ).toEqual([]);
  });

  it("never admits invalid or unknown-schema rules from the registry", () => {
    const registry = loadRuleRegistry({
      builtin: [
        rawRule("valid"),
        rawRule("future", { schemaVersion: 99 }),
        rawRule("unknown-action", {}, [
          { id: "bad", type: "download-file", enabled: true },
        ]),
      ],
      userRules: [],
    });

    expect(plannedIds(registry.rules)).toEqual(["valid:hide-valid"]);
    expect(registry.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "UNSUPPORTED_SCHEMA_VERSION",
          ruleId: "future",
        }),
        expect.objectContaining({
          code: "UNKNOWN_ACTION_TYPE",
          ruleId: "unknown-action",
        }),
      ]),
    );
  });
});

describe("rule planner conflicts", () => {
  it("lets the higher-priority action win and diagnoses the conflict", () => {
    const rules = load([
      rawRule("low", { priority: 0 }, [
        {
          id: "hide-overlay",
          type: "hide-element",
          selector: ".overlay",
          enabled: true,
        },
      ]),
      rawRule("high", { priority: 10 }, [
        {
          id: "remove-overlay",
          type: "remove-element",
          selector: ".overlay",
          enabled: true,
        },
      ]),
    ]);

    const plan = planRuleExecution({
      url: "https://example.com/",
      rules,
    });

    expect(
      plan.actions.map((action) => `${action.ruleId}:${action.actionId}`),
    ).toEqual(["high:remove-overlay"]);
    expect(plan.diagnostics).toEqual([
      {
        code: "ACTION_CONFLICT",
        ruleId: "low",
        actionId: "hide-overlay",
        conflictsWith: { ruleId: "high", actionId: "remove-overlay" },
      },
    ]);
  });

  it("normalizes selector whitespace when detecting conflicts", () => {
    const rules = load([
      rawRule("a", {}, [
        {
          id: "first",
          type: "hide-element",
          selector: ".overlay",
          enabled: true,
        },
      ]),
      rawRule("b", {}, [
        {
          id: "second",
          type: "hide-element",
          selector: "  .overlay  ",
          enabled: true,
        },
      ]),
    ]);

    const plan = planRuleExecution({ url: "https://example.com/", rules });
    expect(plan.actions).toHaveLength(1);
    expect(plan.actions[0]?.ruleId).toBe("a");
    expect(plan.diagnostics).toHaveLength(1);
  });

  it("allows the lower rule to run when the higher rule or action is disabled", () => {
    const rules = load([
      rawRule("high-disabled", { priority: 10, enabledByDefault: false }, [
        {
          id: "hide",
          type: "hide-element",
          selector: ".overlay",
          enabled: true,
        },
      ]),
      rawRule("high-disabled-action", { priority: 5 }, [
        {
          id: "hide",
          type: "hide-element",
          selector: ".overlay",
          enabled: false,
        },
      ]),
      rawRule("low", { priority: 0 }, [
        {
          id: "hide",
          type: "hide-element",
          selector: ".overlay",
          enabled: true,
        },
      ]),
    ]);

    const plan = planRuleExecution({ url: "https://example.com/", rules });
    expect(plan.actions.map((action) => action.ruleId)).toEqual(["low"]);
    expect(plan.diagnostics).toEqual([]);
  });

  it("treats repeated page-wide interaction actions as conflicts", () => {
    const rules = load([
      rawRule("a", {}, [
        { id: "copy-a", type: "restore-copy", enabled: true },
        { id: "select-a", type: "restore-selection", enabled: true },
      ]),
      rawRule("b", {}, [
        { id: "copy-b", type: "restore-copy", enabled: true },
        { id: "menu-b", type: "restore-context-menu", enabled: true },
      ]),
    ]);

    const plan = planRuleExecution({ url: "https://example.com/", rules });
    expect(
      plan.actions.map((action) => `${action.ruleId}:${action.actionId}`),
    ).toEqual(["a:copy-a", "a:select-a", "b:menu-b"]);
    expect(plan.diagnostics).toEqual([
      {
        code: "ACTION_CONFLICT",
        ruleId: "b",
        actionId: "copy-b",
        conflictsWith: { ruleId: "a", actionId: "copy-a" },
      },
    ]);
  });

  it("plans different selectors and different interaction types independently", () => {
    const rules = load([
      rawRule("a", {}, [
        { id: "hide-a", type: "hide-element", selector: ".a", enabled: true },
        { id: "select", type: "restore-selection", enabled: true },
      ]),
      rawRule("b", {}, [
        { id: "hide-b", type: "hide-element", selector: ".b", enabled: true },
        { id: "scroll", type: "restore-scroll", enabled: true },
      ]),
    ]);

    const plan = planRuleExecution({ url: "https://example.com/", rules });
    expect(plan.actions).toHaveLength(4);
    expect(plan.diagnostics).toEqual([]);
  });
});
