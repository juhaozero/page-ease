import {
  isValidRuleId,
  validateSiteRule,
  type RuleDiagnostic,
} from "../schema/rule-schema";
import { migrateRuleToCurrent } from "../schema/rule-migration";
import type { UserRuleRecord } from "./types";

export interface UserRuleRecordParseResult {
  record: UserRuleRecord | null;
  diagnostics: RuleDiagnostic[];
}

export function parseUserRuleRecord(
  value: unknown,
  expectedId?: string,
): UserRuleRecordParseResult {
  if (!isRecord(value)) {
    return invalidRecord(expectedId, "Expected a user rule record object.");
  }

  const candidateId =
    typeof value.id === "string" && isValidRuleId(value.id)
      ? value.id
      : undefined;
  const diagnostics: RuleDiagnostic[] = [];
  let recordInvalid = false;

  if (!candidateId) {
    recordInvalid = true;
    diagnostics.push({
      code: "INVALID_USER_RULE_RECORD",
      field: "id",
      message: "Expected a valid rule id.",
    });
  } else if (expectedId !== undefined && candidateId !== expectedId) {
    recordInvalid = true;
    diagnostics.push({
      code: "INVALID_USER_RULE_RECORD",
      ruleId: candidateId,
      field: "id",
      message: "Record id does not match its storage key.",
    });
  }

  const migratedRule = migrateRuleToCurrent(value.rule);
  diagnostics.push(
    ...migratedRule.diagnostics.map((diagnostic) => ({
      ...diagnostic,
      ruleId: diagnostic.ruleId ?? candidateId,
    })),
  );
  const parsedRule =
    migratedRule.rule === null
      ? { rule: null, diagnostics: [] }
      : validateSiteRule(migratedRule.rule);
  diagnostics.push(
    ...parsedRule.diagnostics.map((diagnostic) => ({
      ...diagnostic,
      ruleId: diagnostic.ruleId ?? candidateId,
    })),
  );

  if (parsedRule.rule && candidateId && parsedRule.rule.id !== candidateId) {
    recordInvalid = true;
    diagnostics.push({
      code: "INVALID_USER_RULE_RECORD",
      ruleId: candidateId,
      field: "rule.id",
      message: "Rule id does not match its record id.",
    });
  }

  if (typeof value.enabled !== "boolean") {
    recordInvalid = true;
    diagnostics.push({
      code: "INVALID_USER_RULE_RECORD",
      ruleId: candidateId,
      field: "enabled",
      message: "Expected a boolean enabled state.",
    });
  }

  if (!isTimestamp(value.createdAt)) {
    recordInvalid = true;
    diagnostics.push({
      code: "INVALID_USER_RULE_RECORD",
      ruleId: candidateId,
      field: "createdAt",
      message: "Expected a non-negative timestamp.",
    });
  }

  if (!isTimestamp(value.updatedAt)) {
    recordInvalid = true;
    diagnostics.push({
      code: "INVALID_USER_RULE_RECORD",
      ruleId: candidateId,
      field: "updatedAt",
      message: "Expected a non-negative timestamp.",
    });
  }

  if (
    recordInvalid ||
    !candidateId ||
    !parsedRule.rule ||
    typeof value.enabled !== "boolean" ||
    !isTimestamp(value.createdAt) ||
    !isTimestamp(value.updatedAt)
  ) {
    return { record: null, diagnostics };
  }

  return {
    record: {
      id: candidateId,
      rule: parsedRule.rule,
      enabled: value.enabled,
      createdAt: value.createdAt,
      updatedAt: value.updatedAt,
    },
    diagnostics,
  };
}

function invalidRecord(
  ruleId: string | undefined,
  message: string,
): UserRuleRecordParseResult {
  return {
    record: null,
    diagnostics: [
      {
        code: "INVALID_USER_RULE_RECORD",
        ruleId,
        message,
      },
    ],
  };
}

function isTimestamp(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
