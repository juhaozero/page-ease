import type { RuleDiagnostic, SiteRule } from "../schema/rule-schema";

export type RuleSource = "builtin" | "user";

export interface RegisteredRule {
  rule: SiteRule;
  source: RuleSource;
  enabled: boolean;
}

export interface RuleRegistryInput {
  builtin: readonly unknown[];
  userRules: readonly unknown[];
  builtinOverrides?: Readonly<Record<string, boolean>>;
}

export interface RuleRegistryResult {
  rules: RegisteredRule[];
  diagnostics: RuleDiagnostic[];
}

export interface UserRuleRecord {
  id: string;
  rule: SiteRule;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}
