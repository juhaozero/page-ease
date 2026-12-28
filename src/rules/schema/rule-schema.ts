import { z } from "zod";

import { normalizeHost } from "../../core/matcher/host";
import { isValidPathPattern } from "../../core/matcher/path";

export const RULE_SCHEMA_VERSION = 1;
export const DEFAULT_RULE_PRIORITY = 0;
export const DEFAULT_MAX_MATCHES = 20;
export const MAX_MATCHES_LIMIT = 100;

export const RULE_ACTION_TYPES = [
  "hide-element",
  "remove-element",
  "restore-selection",
  "restore-copy",
  "restore-context-menu",
  "restore-scroll",
] as const;

export const SELECTOR_ACTION_TYPES = [
  "hide-element",
  "remove-element",
] as const;
export const INTERACTION_ACTION_TYPES = [
  "restore-selection",
  "restore-copy",
  "restore-context-menu",
  "restore-scroll",
] as const;

export type RuleActionType = (typeof RULE_ACTION_TYPES)[number];
export type SelectorRuleActionType = (typeof SELECTOR_ACTION_TYPES)[number];
export type InteractionRuleActionType =
  (typeof INTERACTION_ACTION_TYPES)[number];
export type RiskLevel = "low" | "medium" | "high";

export interface SiteMatch {
  host: string;
  includeSubdomains: boolean;
  paths?: string[];
}

export interface BaseRuleAction {
  id: string;
  type: RuleActionType;
  enabled: boolean;
}

export interface SelectorRuleAction extends BaseRuleAction {
  type: SelectorRuleActionType;
  selector: string;
  maxMatches: number;
}

export interface InteractionRuleAction extends BaseRuleAction {
  type: InteractionRuleActionType;
}

export type RuleAction = SelectorRuleAction | InteractionRuleAction;

export interface SiteRule {
  schemaVersion: typeof RULE_SCHEMA_VERSION;
  id: string;
  name: string;
  description?: string;
  version: string;
  author?: string;
  license?: string;
  matches: SiteMatch[];
  enabledByDefault: boolean;
  riskLevel: RiskLevel;
  priority: number;
  actions: RuleAction[];
}

export type RuleDiagnosticCode =
  | "UNSUPPORTED_SCHEMA_VERSION"
  | "INVALID_RULE_FIELD"
  | "INVALID_HOST"
  | "INVALID_PATH_PATTERN"
  | "UNKNOWN_ACTION_TYPE"
  | "INVALID_ACTION_FIELD"
  | "INVALID_SELECTOR"
  | "INVALID_MAX_MATCHES"
  | "DUPLICATE_ACTION_ID"
  | "NO_VALID_ACTIONS"
  | "INVALID_USER_RULE_RECORD"
  | "DUPLICATE_RULE_ID"
  | "MIGRATION_FAILED";

export interface RuleDiagnostic {
  code: RuleDiagnosticCode;
  ruleId?: string;
  actionId?: string;
  field?: string;
  message?: string;
}

export interface RuleValidationResult {
  rule: SiteRule | null;
  diagnostics: RuleDiagnostic[];
}

const RULE_OR_ACTION_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const WHITESPACE_ONLY = /^\s*$/;
const PAGE_WIDE_SELECTOR =
  /^(?:\s*(?:html|body|:root|\*)\s*(?:>\s*|\s+))*(?:html|body|:root|\*)\s*$/i;
const MAX_SELECTOR_LENGTH = 500;
const MAX_MATCHES_PER_RULE = 100;
const MAX_ACTIONS_PER_RULE = 100;
const MAX_PATHS_PER_MATCH = 50;

const identifierSchema = z
  .string()
  .regex(
    RULE_OR_ACTION_ID,
    "Expected 1-100 characters using letters, digits, dots, underscores or hyphens.",
  );

const textSchema = (maxLength: number) =>
  z
    .string()
    .min(1)
    .max(maxLength)
    .refine(
      (value) => !WHITESPACE_ONLY.test(value),
      "Expected non-empty text.",
    );

const hostSchema = z
  .string()
  .min(1)
  .max(260)
  .transform((value, context) => {
    const host = normalizeHost(value);
    if (!host) {
      context.addIssue({
        code: "custom",
        message:
          "Expected a bare hostname without a path, port, query or wildcard.",
      });
      return z.NEVER;
    }
    return host;
  });

const pathPatternSchema = z
  .string()
  .max(512)
  .refine(
    isValidPathPattern,
    "Expected a path glob starting with '/' using '*' as the only wildcard.",
  );

const siteMatchSchema = z.strictObject({
  host: hostSchema,
  includeSubdomains: z.boolean().default(false),
  paths: z.array(pathPatternSchema).min(1).max(MAX_PATHS_PER_MATCH).optional(),
});

const ruleBaseSchema = z.strictObject({
  schemaVersion: z.literal(RULE_SCHEMA_VERSION),
  id: identifierSchema,
  name: textSchema(200),
  description: textSchema(2000).optional(),
  version: textSchema(50),
  author: textSchema(200).optional(),
  license: textSchema(100).optional(),
  matches: z.array(siteMatchSchema).min(1).max(MAX_MATCHES_PER_RULE),
  enabledByDefault: z.boolean(),
  riskLevel: z.enum(["low", "medium", "high"]),
  priority: z.number().int().default(DEFAULT_RULE_PRIORITY),
  actions: z.array(z.unknown()).min(1).max(MAX_ACTIONS_PER_RULE),
});

const baseActionShape = {
  id: identifierSchema,
  enabled: z.boolean(),
};

const selectorActionSchema = z.strictObject({
  ...baseActionShape,
  type: z.enum(SELECTOR_ACTION_TYPES),
  selector: z
    .string()
    .min(1)
    .max(MAX_SELECTOR_LENGTH)
    .refine(
      (selector) => !hasControlCharacters(selector),
      "Selector must not contain control characters.",
    )
    .refine(
      (selector) => !WHITESPACE_ONLY.test(selector),
      "Selector must not be empty.",
    )
    .refine(
      (selector) => !PAGE_WIDE_SELECTOR.test(selector),
      "Selector must not target the whole page.",
    ),
  maxMatches: z
    .number()
    .int()
    .min(1)
    .max(MAX_MATCHES_LIMIT)
    .default(DEFAULT_MAX_MATCHES),
});

const interactionActionSchema = z.strictObject({
  ...baseActionShape,
  type: z.enum(INTERACTION_ACTION_TYPES),
});

export function validateSiteRule(value: unknown): RuleValidationResult {
  if (!isRecord(value)) {
    return {
      rule: null,
      diagnostics: [
        {
          code: "INVALID_RULE_FIELD",
          message: "Expected a rule object.",
        },
      ],
    };
  }

  const candidateRuleId =
    typeof value.id === "string" && RULE_OR_ACTION_ID.test(value.id)
      ? value.id
      : undefined;

  if ("schemaVersion" in value && value.schemaVersion !== RULE_SCHEMA_VERSION) {
    return {
      rule: null,
      diagnostics: [
        {
          code: "UNSUPPORTED_SCHEMA_VERSION",
          ruleId: candidateRuleId,
          field: "schemaVersion",
          message: `Only schemaVersion ${RULE_SCHEMA_VERSION} is supported.`,
        },
      ],
    };
  }

  const baseResult = ruleBaseSchema.safeParse(value);
  if (!baseResult.success) {
    return {
      rule: null,
      diagnostics: baseResult.error.issues.flatMap((issue) =>
        mapRuleIssue(issue, candidateRuleId),
      ),
    };
  }

  const { actions: rawActions, ...base } = baseResult.data;
  const ruleId = base.id;
  const diagnostics: RuleDiagnostic[] = [];
  const actions: RuleAction[] = [];
  const seenActionIds = new Set<string>();

  rawActions.forEach((rawAction, index) => {
    const candidateActionId =
      isRecord(rawAction) &&
      typeof rawAction.id === "string" &&
      RULE_OR_ACTION_ID.test(rawAction.id)
        ? rawAction.id
        : undefined;
    const fieldPrefix = `actions.${index}`;

    if (!isRecord(rawAction)) {
      diagnostics.push({
        code: "INVALID_ACTION_FIELD",
        ruleId,
        actionId: candidateActionId,
        field: fieldPrefix,
        message: "Expected an action object.",
      });
      return;
    }

    if (typeof rawAction.type !== "string") {
      diagnostics.push({
        code: "INVALID_ACTION_FIELD",
        ruleId,
        actionId: candidateActionId,
        field: `${fieldPrefix}.type`,
        message: "Expected an action type.",
      });
      return;
    }

    const actionType = rawAction.type;
    if (!isRuleActionType(actionType)) {
      diagnostics.push({
        code: "UNKNOWN_ACTION_TYPE",
        ruleId,
        actionId: candidateActionId,
        field: `${fieldPrefix}.type`,
        message: `Unknown action type: ${actionType}`,
      });
      return;
    }

    const schema = isSelectorActionType(actionType)
      ? selectorActionSchema
      : interactionActionSchema;
    const actionResult = schema.safeParse(rawAction);
    if (!actionResult.success) {
      diagnostics.push(
        ...actionResult.error.issues.flatMap((issue) =>
          mapActionIssue(issue, ruleId, candidateActionId, fieldPrefix),
        ),
      );
      return;
    }

    const action = actionResult.data as RuleAction;
    if (seenActionIds.has(action.id)) {
      diagnostics.push({
        code: "DUPLICATE_ACTION_ID",
        ruleId,
        actionId: action.id,
        field: `${fieldPrefix}.id`,
        message: "Action ids must be unique within a rule.",
      });
      return;
    }

    seenActionIds.add(action.id);
    actions.push(action);
  });

  if (actions.length === 0) {
    diagnostics.push({
      code: "NO_VALID_ACTIONS",
      ruleId,
      field: "actions",
      message: "Rule has no valid actions.",
    });
    return { rule: null, diagnostics };
  }

  return {
    rule: { ...base, actions },
    diagnostics,
  };
}

export function isValidRuleId(value: string): boolean {
  return RULE_OR_ACTION_ID.test(value);
}

function mapRuleIssue(
  issue: z.core.$ZodIssue,
  ruleId: string | undefined,
): RuleDiagnostic[] {
  const field = issue.path.map(String).join(".");
  const path = issue.path.map(String);

  if (issue.code === "unrecognized_keys" && "keys" in issue) {
    const keys = Array.isArray(issue.keys) ? issue.keys : [];
    return keys.map((key) => ({
      code: "INVALID_RULE_FIELD",
      ruleId,
      field: field ? `${field}.${String(key)}` : String(key),
      message: "Unknown rule field.",
    }));
  }

  let code: RuleDiagnosticCode = "INVALID_RULE_FIELD";
  if (path[0] === "matches" && path[2] === "host") code = "INVALID_HOST";
  else if (path[0] === "matches" && path[2] === "paths") {
    code = "INVALID_PATH_PATTERN";
  }

  return [{ code, ruleId, field: field || undefined, message: issue.message }];
}

function mapActionIssue(
  issue: z.core.$ZodIssue,
  ruleId: string,
  actionId: string | undefined,
  fieldPrefix: string,
): RuleDiagnostic[] {
  const path = issue.path.map(String);
  const field = [fieldPrefix, ...path].join(".");

  if (issue.code === "unrecognized_keys" && "keys" in issue) {
    const keys = Array.isArray(issue.keys) ? issue.keys : [];
    return keys.map((key) => ({
      code: "INVALID_ACTION_FIELD",
      ruleId,
      actionId,
      field: `${fieldPrefix}.${String(key)}`,
      message: "Unknown action field.",
    }));
  }

  let code: RuleDiagnosticCode = "INVALID_ACTION_FIELD";
  if (path[0] === "selector") code = "INVALID_SELECTOR";
  else if (path[0] === "maxMatches") code = "INVALID_MAX_MATCHES";

  return [
    {
      code,
      ruleId,
      actionId,
      field,
      message: issue.message,
    },
  ];
}

function isRuleActionType(value: string): value is RuleActionType {
  return (RULE_ACTION_TYPES as readonly string[]).includes(value);
}

function isSelectorActionType(
  value: RuleActionType,
): value is SelectorRuleActionType {
  return (SELECTOR_ACTION_TYPES as readonly string[]).includes(value);
}

function hasControlCharacters(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
