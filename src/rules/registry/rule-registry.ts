import { validateSiteRule } from "../schema/rule-schema";
import type {
  RegisteredRule,
  RuleRegistryInput,
  RuleRegistryResult,
} from "./types";
import { parseUserRuleRecord } from "./user-rule-record";

export function loadRuleRegistry(input: RuleRegistryInput): RuleRegistryResult {
  const candidates: RegisteredRule[] = [];
  const diagnostics: RuleRegistryResult["diagnostics"] = [];

  for (const rawRule of input.builtin) {
    const result = validateSiteRule(rawRule);
    diagnostics.push(...result.diagnostics);
    if (!result.rule) continue;

    const override = input.builtinOverrides?.[result.rule.id];
    candidates.push({
      rule: result.rule,
      source: "builtin",
      enabled:
        typeof override === "boolean" ? override : result.rule.enabledByDefault,
    });
  }

  for (const rawRecord of input.userRules) {
    const parsed = parseUserRuleRecord(rawRecord);
    diagnostics.push(...parsed.diagnostics);
    if (!parsed.record) continue;

    candidates.push({
      rule: parsed.record.rule,
      source: "user",
      enabled: parsed.record.enabled,
    });
  }

  const idCounts = new Map<string, number>();
  for (const candidate of candidates) {
    idCounts.set(candidate.rule.id, (idCounts.get(candidate.rule.id) ?? 0) + 1);
  }

  const seenDuplicateIds = new Set<string>();
  const rules: RegisteredRule[] = [];
  for (const candidate of candidates) {
    if ((idCounts.get(candidate.rule.id) ?? 0) > 1) {
      // Reject every rule sharing an id so input order never decides a winner.
      if (!seenDuplicateIds.has(candidate.rule.id)) {
        seenDuplicateIds.add(candidate.rule.id);
        diagnostics.push({
          code: "DUPLICATE_RULE_ID",
          ruleId: candidate.rule.id,
          field: "id",
          message: "Duplicate rule id across builtin/user rules.",
        });
      }
      continue;
    }
    rules.push(candidate);
  }

  rules.sort(compareRegisteredRules);
  return { rules, diagnostics };
}

function compareRegisteredRules(
  left: RegisteredRule,
  right: RegisteredRule,
): number {
  if (left.source !== right.source) {
    return left.source === "builtin" ? -1 : 1;
  }
  if (left.rule.id === right.rule.id) return 0;
  return left.rule.id < right.rule.id ? -1 : 1;
}
