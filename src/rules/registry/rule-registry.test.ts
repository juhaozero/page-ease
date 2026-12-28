import { describe, expect, it } from "vitest";

import { builtinRules } from "../../../rules/builtin";
import { loadRuleRegistry } from "./rule-registry";

function rawRule(id: string, overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    id,
    name: `Rule ${id}`,
    version: "1.0.0",
    matches: [{ host: "example.com" }],
    enabledByDefault: false,
    riskLevel: "low",
    actions: [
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

function userRecord(id: string, enabled = true, ruleOverrides = {}) {
  return {
    id,
    rule: rawRule(id, ruleOverrides),
    enabled,
    createdAt: 100,
    updatedAt: 200,
  };
}

describe("rule registry", () => {
  it("loads the empty production built-in rule set", () => {
    expect(builtinRules).toEqual([]);
    expect(loadRuleRegistry({ builtin: builtinRules, userRules: [] })).toEqual({
      rules: [],
      diagnostics: [],
    });
  });

  it("isolates invalid built-in rules and keeps valid rules available", () => {
    const result = loadRuleRegistry({
      builtin: [
        rawRule("good-a"),
        rawRule("broken", { schemaVersion: 2 }),
        { not: "a rule" },
        rawRule("good-b"),
      ],
      userRules: [],
    });

    expect(result.rules.map((entry) => entry.rule.id)).toEqual([
      "good-a",
      "good-b",
    ]);
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "UNSUPPORTED_SCHEMA_VERSION",
          ruleId: "broken",
        }),
        expect.objectContaining({ code: "INVALID_RULE_FIELD" }),
      ]),
    );
  });

  it("resolves built-in enabled state from enabledByDefault and overrides", () => {
    const result = loadRuleRegistry({
      builtin: [
        rawRule("default-on", { enabledByDefault: true }),
        rawRule("default-off", { enabledByDefault: false }),
        rawRule("paused", { enabledByDefault: true }),
        rawRule("forced-on", { enabledByDefault: false }),
      ],
      userRules: [],
      builtinOverrides: { paused: false, "forced-on": true },
    });

    expect(
      Object.fromEntries(
        result.rules.map((entry) => [entry.rule.id, entry.enabled]),
      ),
    ).toEqual({
      "default-off": false,
      "default-on": true,
      "forced-on": true,
      paused: false,
    });
  });

  it("uses UserRuleRecord.enabled for user rules instead of enabledByDefault", () => {
    const result = loadRuleRegistry({
      builtin: [],
      userRules: [
        userRecord("user-on", true, { enabledByDefault: false }),
        userRecord("user-off", false, { enabledByDefault: true }),
      ],
    });

    expect(result.rules).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: "user",
          enabled: true,
          rule: expect.objectContaining({ id: "user-on" }),
        }),
        expect.objectContaining({
          source: "user",
          enabled: false,
          rule: expect.objectContaining({ id: "user-off" }),
        }),
      ]),
    );
    expect(result.diagnostics).toEqual([]);
  });

  it("isolates malformed user rule records", () => {
    const result = loadRuleRegistry({
      builtin: [],
      userRules: [
        userRecord("valid"),
        {
          ...userRecord("bad-rule"),
          rule: rawRule("bad-rule", { schemaVersion: 9 }),
        },
        { ...userRecord("bad-enabled"), enabled: "yes" },
        null,
      ],
    });

    expect(result.rules.map((entry) => entry.rule.id)).toEqual(["valid"]);
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "UNSUPPORTED_SCHEMA_VERSION",
          ruleId: "bad-rule",
        }),
        expect.objectContaining({
          code: "INVALID_USER_RULE_RECORD",
          ruleId: "bad-enabled",
        }),
        expect.objectContaining({ code: "INVALID_USER_RULE_RECORD" }),
      ]),
    );
  });

  it("keeps a user rule when only one of its actions is invalid", () => {
    const result = loadRuleRegistry({
      builtin: [],
      userRules: [
        {
          id: "partial-user",
          rule: rawRule("partial-user", {
            actions: [
              {
                id: "keep",
                type: "hide-element",
                selector: ".ok",
                enabled: true,
              },
              { id: "drop", type: "run-script", enabled: true },
            ],
          }),
          enabled: true,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    });

    expect(result.rules).toHaveLength(1);
    expect(result.rules[0]?.rule.actions.map((action) => action.id)).toEqual([
      "keep",
    ]);
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        code: "UNKNOWN_ACTION_TYPE",
        ruleId: "partial-user",
        actionId: "drop",
      }),
    ]);
  });

  it("reports action-level problems without discarding the rule", () => {
    const result = loadRuleRegistry({
      builtin: [
        rawRule("partial", {
          actions: [
            {
              id: "keep",
              type: "hide-element",
              selector: ".ok",
              enabled: true,
            },
            { id: "drop", type: "run-script", enabled: true },
          ],
        }),
      ],
      userRules: [],
    });

    expect(result.rules).toHaveLength(1);
    expect(result.rules[0]?.rule.actions.map((action) => action.id)).toEqual([
      "keep",
    ]);
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        code: "UNKNOWN_ACTION_TYPE",
        ruleId: "partial",
        actionId: "drop",
      }),
    ]);
  });

  it("rejects duplicate rule ids across built-in and user sources", () => {
    const result = loadRuleRegistry({
      builtin: [rawRule("shared"), rawRule("only-builtin")],
      userRules: [userRecord("shared"), userRecord("only-user")],
    });

    expect(result.rules.map((entry) => entry.rule.id)).toEqual([
      "only-builtin",
      "only-user",
    ]);
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "DUPLICATE_RULE_ID",
          ruleId: "shared",
        }),
      ]),
    );
  });
});
