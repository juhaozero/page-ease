import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { parseRulesImportText, serializeRulesExport } from "./rule-transfer";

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
        id: "hide",
        type: "hide-element",
        selector: ".overlay",
        enabled: true,
      },
    ],
    ...overrides,
  };
}

describe("rule import and export", () => {
  it("parses an exported JSON object and can round-trip it", () => {
    const parsed = parseRulesImportText(
      JSON.stringify({
        schemaVersion: 1,
        rules: [
          rawRule("one"),
          rawRule("two", { riskLevel: "medium" }),
          rawRule("three", {
            actions: [
              {
                id: "remove",
                type: "remove-element",
                selector: ".overlay",
                enabled: true,
              },
            ],
          }),
        ],
      }),
    );

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.preview.rules.map((rule) => rule.id)).toEqual([
      "one",
      "two",
      "three",
    ]);
    expect(parsed.preview.riskWarningCount).toBe(2);
    expect(parsed.preview.rejectedCount).toBe(0);

    const exported = serializeRulesExport(parsed.preview.rules);
    const reparsed = parseRulesImportText(exported);
    expect(reparsed.ok).toBe(true);
    if (!reparsed.ok) return;
    expect(reparsed.preview.rules).toEqual(parsed.preview.rules);
  });

  it("accepts a bare rule array", () => {
    const parsed = parseRulesImportText(JSON.stringify([rawRule("one")]));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.preview.rules).toHaveLength(1);
  });

  it("rejects invalid JSON, unsupported versions and invalid formats", () => {
    expect(parseRulesImportText("{")).toEqual({
      ok: false,
      error: "invalid-json",
    });
    expect(
      parseRulesImportText(JSON.stringify({ schemaVersion: 2, rules: [] })),
    ).toEqual({
      ok: false,
      error: "unsupported-version",
    });
    expect(parseRulesImportText(JSON.stringify({ schemaVersion: 1 }))).toEqual({
      ok: false,
      error: "invalid-format",
    });
    expect(parseRulesImportText(JSON.stringify("text"))).toEqual({
      ok: false,
      error: "invalid-format",
    });
  });

  it("keeps the rule contribution template valid", () => {
    const template = readFileSync(
      new URL(
        "../../../rules/templates/site-rule.template.json",
        import.meta.url,
      ),
      "utf8",
    );
    const parsed = parseRulesImportText(template);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.preview.rejectedCount).toBe(0);
    expect(parsed.preview.riskWarningCount).toBe(0);
    expect(parsed.preview.rules[0]?.license).toBe("MIT");
  });

  it("accepts a bare rule array and a single rule object", () => {
    const parsed = parseRulesImportText(JSON.stringify([rawRule("one")]));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.preview.rules).toHaveLength(1);

    const single = parseRulesImportText(JSON.stringify(rawRule("single")));
    expect(single.ok).toBe(true);
    if (single.ok) {
      expect(single.preview.rules.map((rule) => rule.id)).toEqual(["single"]);
    }
  });

  it("rejects unknown actions and newer schema versions inside a payload", () => {
    const parsed = parseRulesImportText(
      JSON.stringify([
        rawRule("good"),
        rawRule("unknown-action", {
          actions: [{ id: "x", type: "run-script", enabled: true }],
        }),
        rawRule("future", { schemaVersion: 2 }),
      ]),
    );

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.preview.rules.map((rule) => rule.id)).toEqual(["good"]);
    expect(parsed.preview.rejectedCount).toBe(2);
    expect(parsed.preview.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "UNKNOWN_ACTION_TYPE",
          ruleId: "unknown-action",
        }),
        expect.objectContaining({
          code: "UNSUPPORTED_SCHEMA_VERSION",
          ruleId: "future",
        }),
      ]),
    );
  });
});
