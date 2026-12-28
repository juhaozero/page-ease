import { parseUserRuleRecord } from "../../rules/registry/user-rule-record";
import type { UserRuleRecord } from "../../rules/registry/types";
import { migrateRuleToCurrent } from "../../rules/schema/rule-migration";
import {
  isValidRuleId,
  validateSiteRule,
  type RuleDiagnostic,
  type SiteRule,
} from "../../rules/schema/rule-schema";
import { isRecord } from "../../shared/settings/settings";
import type { LocalStorageArea } from "./storage-area";

export const USER_RULES_STORAGE_KEY = "userRules";

export interface UserRulesReadResult {
  records: UserRuleRecord[];
  diagnostics: RuleDiagnostic[];
}

export class InvalidRuleError extends Error {
  readonly diagnostics: RuleDiagnostic[];

  constructor(diagnostics: RuleDiagnostic[]) {
    super("The rule payload is invalid.");
    this.name = "InvalidRuleError";
    this.diagnostics = diagnostics;
  }
}

export class UserRuleNotFoundError extends Error {
  constructor(ruleId: string) {
    super(`User rule not found: ${ruleId}`);
    this.name = "UserRuleNotFoundError";
  }
}

export class UserRuleIdConflictError extends Error {
  constructor(ruleId: string) {
    super(`A user rule with id "${ruleId}" already exists.`);
    this.name = "UserRuleIdConflictError";
  }
}

export async function readUserRulesFromStorage(
  storage: LocalStorageArea,
): Promise<UserRulesReadResult> {
  const rawRecords = await readRawUserRules(storage);
  const records: UserRuleRecord[] = [];
  const diagnostics: RuleDiagnostic[] = [];

  for (const [key, rawRecord] of Object.entries(rawRecords)) {
    const parsed = parseUserRuleRecord(rawRecord, key);
    diagnostics.push(...parsed.diagnostics);
    if (parsed.record) records.push(parsed.record);
  }

  records.sort((left, right) => {
    if (left.id === right.id) return 0;
    return left.id < right.id ? -1 : 1;
  });
  return { records, diagnostics };
}

export async function createUserRuleInStorage(
  storage: LocalStorageArea,
  rawRule: unknown,
  now = Date.now(),
): Promise<UserRuleRecord> {
  const rule = requireValidRule(rawRule);
  const rawRecords = await readRawUserRules(storage);
  if (rule.id in rawRecords) throw new UserRuleIdConflictError(rule.id);

  const record: UserRuleRecord = {
    id: rule.id,
    rule,
    enabled: true,
    createdAt: now,
    updatedAt: now,
  };
  await storage.set({
    [USER_RULES_STORAGE_KEY]: { ...rawRecords, [rule.id]: record },
  });
  return record;
}

export async function updateUserRuleInStorage(
  storage: LocalStorageArea,
  rawRule: unknown,
  enabled: boolean | undefined,
  now = Date.now(),
): Promise<UserRuleRecord> {
  const rule = requireValidRule(rawRule);
  const rawRecords = await readRawUserRules(storage);
  if (!(rule.id in rawRecords)) throw new UserRuleNotFoundError(rule.id);

  const existing = parseUserRuleRecord(rawRecords[rule.id], rule.id).record;
  const record: UserRuleRecord = {
    id: rule.id,
    rule,
    enabled:
      typeof enabled === "boolean" ? enabled : (existing?.enabled ?? true),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  await storage.set({
    [USER_RULES_STORAGE_KEY]: { ...rawRecords, [rule.id]: record },
  });
  return record;
}

export async function setUserRuleEnabledInStorage(
  storage: LocalStorageArea,
  ruleId: string,
  enabled: boolean,
  now = Date.now(),
): Promise<UserRuleRecord> {
  if (!isValidRuleId(ruleId)) {
    throw new InvalidRuleError([
      {
        code: "INVALID_USER_RULE_RECORD",
        ruleId,
        field: "id",
        message: "Expected a valid rule id.",
      },
    ]);
  }

  const rawRecords = await readRawUserRules(storage);
  const rawRecord = rawRecords[ruleId];
  if (!(ruleId in rawRecords)) throw new UserRuleNotFoundError(ruleId);

  const existing = parseUserRuleRecord(rawRecord, ruleId).record;
  if (!existing) {
    throw new InvalidRuleError([
      {
        code: "INVALID_USER_RULE_RECORD",
        ruleId,
        field: "rule",
        message: "Stored user rule is invalid.",
      },
    ]);
  }

  const record: UserRuleRecord = {
    ...existing,
    enabled,
    updatedAt: now,
  };
  await storage.set({
    [USER_RULES_STORAGE_KEY]: { ...rawRecords, [ruleId]: record },
  });
  return record;
}

export async function deleteUserRuleInStorage(
  storage: LocalStorageArea,
  ruleId: string,
): Promise<void> {
  if (!isValidRuleId(ruleId)) {
    throw new InvalidRuleError([
      {
        code: "INVALID_USER_RULE_RECORD",
        ruleId,
        field: "id",
        message: "Expected a valid rule id.",
      },
    ]);
  }

  const rawRecords = await readRawUserRules(storage);
  if (!(ruleId in rawRecords)) throw new UserRuleNotFoundError(ruleId);

  const next = { ...rawRecords };
  delete next[ruleId];
  await storage.set({ [USER_RULES_STORAGE_KEY]: next });
}

export async function upsertUserRulesInStorage(
  storage: LocalStorageArea,
  rawRules: readonly unknown[],
  now = Date.now(),
): Promise<UserRuleRecord[]> {
  const rules: SiteRule[] = [];
  const diagnostics: RuleDiagnostic[] = [];
  const seenIds = new Set<string>();

  for (const rawRule of rawRules) {
    const validated = validateRulePayload(rawRule);
    diagnostics.push(...validated.diagnostics);
    if (!validated.rule) continue;
    if (seenIds.has(validated.rule.id)) {
      diagnostics.push({
        code: "DUPLICATE_RULE_ID",
        ruleId: validated.rule.id,
        field: "id",
        message: "Duplicate rule id in imported payload.",
      });
      continue;
    }
    seenIds.add(validated.rule.id);
    rules.push(validated.rule);
  }

  if (diagnostics.length > 0) throw new InvalidRuleError(diagnostics);

  const rawRecords = await readRawUserRules(storage);
  const nextRaw: Record<string, unknown> = { ...rawRecords };
  const records: UserRuleRecord[] = [];

  for (const rule of rules) {
    const existing = parseUserRuleRecord(rawRecords[rule.id], rule.id).record;
    const record: UserRuleRecord = {
      id: rule.id,
      rule,
      enabled: existing?.enabled ?? true,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    nextRaw[rule.id] = record;
    records.push(record);
  }

  await storage.set({ [USER_RULES_STORAGE_KEY]: nextRaw });
  return records;
}

export function validateRulePayload(rawRule: unknown): {
  rule: SiteRule | null;
  diagnostics: RuleDiagnostic[];
} {
  const migrated = migrateRuleToCurrent(rawRule);
  if (migrated.rule === null) {
    return { rule: null, diagnostics: migrated.diagnostics };
  }
  const validated = validateSiteRule(migrated.rule);
  const diagnostics = [...migrated.diagnostics, ...validated.diagnostics];
  if (!validated.rule) {
    return { rule: null, diagnostics };
  }
  // Action-level diagnostics do not invalidate the rule itself, but stored or
  // imported rules must have every action valid.
  if (diagnostics.length > 0) {
    return { rule: null, diagnostics };
  }
  return { rule: validated.rule, diagnostics };
}

async function readRawUserRules(
  storage: LocalStorageArea,
): Promise<Record<string, unknown>> {
  const stored = await storage.get([USER_RULES_STORAGE_KEY]);
  const raw = stored[USER_RULES_STORAGE_KEY];
  return isRecord(raw) ? raw : {};
}

function requireValidRule(rawRule: unknown): SiteRule {
  const validated = validateRulePayload(rawRule);
  if (!validated.rule) throw new InvalidRuleError(validated.diagnostics);
  return validated.rule;
}
