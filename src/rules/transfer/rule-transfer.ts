import { migrateRuleToCurrent } from "../schema/rule-migration";
import {
  RULE_SCHEMA_VERSION,
  validateSiteRule,
  type RuleDiagnostic,
  type SiteRule,
} from "../schema/rule-schema";

export interface ImportPreview {
  rules: SiteRule[];
  diagnostics: RuleDiagnostic[];
  rejectedCount: number;
  riskWarningCount: number;
}

export type ImportParseResult =
  | { ok: true; preview: ImportPreview }
  | {
      ok: false;
      error: "invalid-json" | "unsupported-version" | "invalid-format";
    };

export function parseRulesImportText(text: string): ImportParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: "invalid-json" };
  }

  let rawRules: unknown[];
  if (Array.isArray(parsed)) {
    rawRules = parsed;
  } else if (isRecord(parsed) && "schemaVersion" in parsed) {
    if (parsed.schemaVersion !== RULE_SCHEMA_VERSION) {
      return { ok: false, error: "unsupported-version" };
    }
    if (Array.isArray(parsed.rules)) {
      rawRules = parsed.rules;
    } else if (Array.isArray(parsed.actions)) {
      rawRules = [parsed];
    } else {
      return { ok: false, error: "invalid-format" };
    }
  } else {
    return { ok: false, error: "invalid-format" };
  }

  const rules: SiteRule[] = [];
  const diagnostics: RuleDiagnostic[] = [];
  let rejectedCount = 0;
  let riskWarningCount = 0;

  for (const rawRule of rawRules) {
    const migrated = migrateRuleToCurrent(rawRule);
    diagnostics.push(...migrated.diagnostics);
    if (migrated.rule === null) {
      rejectedCount += 1;
      continue;
    }
    const validated = validateSiteRule(migrated.rule);
    diagnostics.push(...validated.diagnostics);
    if (!validated.rule || validated.diagnostics.length > 0) {
      rejectedCount += 1;
      continue;
    }
    rules.push(validated.rule);
    if (
      validated.rule.riskLevel !== "low" ||
      validated.rule.actions.some((action) => action.type === "remove-element")
    ) {
      riskWarningCount += 1;
    }
  }

  return {
    ok: true,
    preview: { rules, diagnostics, rejectedCount, riskWarningCount },
  };
}

export function serializeRulesExport(rules: readonly SiteRule[]): string {
  return JSON.stringify({ schemaVersion: RULE_SCHEMA_VERSION, rules }, null, 2);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
