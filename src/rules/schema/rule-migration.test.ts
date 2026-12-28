import { describe, expect, it } from "vitest";

import { migrateRuleToCurrent } from "./rule-migration";
import { validateSiteRule } from "./rule-schema";

function rawRule(schemaVersion: unknown) {
  return {
    schemaVersion,
    id: "migration-rule",
    name: "Migration rule",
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
  };
}

describe("rule schema migration", () => {
  it("passes current-schema rules through unchanged", () => {
    const rule = rawRule(1);
    const result = migrateRuleToCurrent(rule);

    expect(result).toEqual({ rule, migrated: false, diagnostics: [] });
  });

  it("rejects newer schema versions with a stable diagnostic", () => {
    const result = migrateRuleToCurrent(rawRule(2));

    expect(result.rule).toBeNull();
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        code: "UNSUPPORTED_SCHEMA_VERSION",
        ruleId: "migration-rule",
        field: "schemaVersion",
      }),
    ]);
  });

  it("reports a failed migration when no step is available", () => {
    const result = migrateRuleToCurrent(rawRule(0));

    expect(result.rule).toBeNull();
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        code: "MIGRATION_FAILED",
        ruleId: "migration-rule",
      }),
    ]);
  });

  it("lets validation reject malformed non-object payloads", () => {
    expect(migrateRuleToCurrent("not a rule")).toEqual({
      rule: "not a rule",
      migrated: false,
      diagnostics: [],
    });
    expect(validateSiteRule("not a rule").rule).toBeNull();
  });
});
