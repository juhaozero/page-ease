import type {
  RuleAction,
  RuleDiagnostic,
  RiskLevel,
  SiteMatch,
  SiteRule,
} from "../../rules/schema/rule-schema";
import type { ExecutionLogEntry } from "../diagnostics/execution-log";
import type {
  RuntimeCandidateApplyResult,
  RuntimeHighlightStatus,
  RuntimeStopPickerStatus,
  RuntimeSummary,
  RuntimeUndoStatus,
} from "./runtime-messages";
import type {
  PageEaseSettings,
  SitePreferences,
  SitePreferencesPatch,
  SettingsPatch,
} from "../settings/settings";

export type ExtensionErrorCode =
  | "INVALID_REQUEST"
  | "UNAUTHORIZED_SENDER"
  | "NO_ACTIVE_TAB"
  | "TAB_QUERY_FAILED"
  | "UNSUPPORTED_PAGE"
  | "PAGE_ACCESS_DENIED"
  | "INJECTION_FAILED"
  | "BACKGROUND_UNAVAILABLE"
  | "STORAGE_ERROR"
  | "UNSUPPORTED_STORAGE_VERSION"
  | "INVALID_RULE"
  | "RULE_NOT_FOUND"
  | "RULE_ID_CONFLICT"
  | "PAGE_RUNTIME_UNAVAILABLE";

export interface PopupState {
  settings: PageEaseSettings;
  tab:
    | { status: "available"; hostname: string }
    | { status: "unavailable"; reason: "no-active-tab" | "unsupported-page" };
  sitePreferences: SitePreferences | null;
}

export interface RuntimeActivationResult {
  status: "ready";
  summary: RuntimeSummary;
}

export interface ManagedRuleView {
  id: string;
  name: string;
  source: "builtin" | "user";
  enabled: boolean;
  enabledByDefault: boolean;
  riskLevel: RiskLevel;
  version: string;
  priority: number;
  matches: SiteMatch[];
  actions: RuleAction[];
  rule: SiteRule;
  updatedAt?: number;
}

export interface RuleOverview {
  rules: ManagedRuleView[];
  diagnostics: RuleDiagnostic[];
}

export interface ImportRulesResult {
  importedRuleIds: string[];
  diagnostics: RuleDiagnostic[];
}

export interface ExportRulesResult {
  json: string;
}

export interface AppInfo {
  appVersion: string;
  storageSchemaVersion: number;
  ruleSchemaVersion: number;
  builtinRuleCount: number;
  updateCheckStatus: "disabled-pending-source-policy";
}

export interface ExtensionResponseData {
  GET_POPUP_STATE: PopupState;
  GET_SETTINGS: PageEaseSettings;
  UPDATE_SETTINGS: PageEaseSettings;
  UPDATE_SITE_PREFERENCES: SitePreferences;
  ACTIVATE_CURRENT_PAGE: RuntimeActivationResult;
  START_ELEMENT_PICKER: { status: "started" };
  STOP_ELEMENT_PICKER: RuntimeStopPickerStatus;
  UNDO_LAST_ACTION: RuntimeUndoStatus;
  GET_RULE_SUMMARY: RuntimeSummary;
  APPLY_PAGE_CANDIDATE: RuntimeCandidateApplyResult;
  HIGHLIGHT_PAGE_CANDIDATE: RuntimeHighlightStatus;
  GET_RULES_OVERVIEW: RuleOverview;
  SET_RULE_ENABLED: { ruleId: string; enabled: boolean };
  UPDATE_USER_RULE: { status: "updated"; ruleId: string };
  DELETE_USER_RULE: { status: "deleted"; ruleId: string };
  RESET_BUILTIN_RULE_OVERRIDES: { status: "reset" };
  IMPORT_RULES: ImportRulesResult;
  EXPORT_RULES: ExportRulesResult;
  GET_EXECUTION_LOGS: ExecutionLogEntry[];
  CLEAR_EXECUTION_LOGS: { status: "cleared" };
  GET_APP_INFO: AppInfo;
  CLEAR_ALL_DATA: { status: "cleared" };
}

export type ExtensionRequest =
  | { type: "GET_POPUP_STATE" }
  | { type: "GET_SETTINGS" }
  | { type: "UPDATE_SETTINGS"; patch: SettingsPatch }
  | { type: "UPDATE_SITE_PREFERENCES"; patch: SitePreferencesPatch }
  | { type: "ACTIVATE_CURRENT_PAGE" }
  | { type: "START_ELEMENT_PICKER" }
  | { type: "STOP_ELEMENT_PICKER" }
  | { type: "UNDO_LAST_ACTION" }
  | { type: "GET_RULE_SUMMARY" }
  | { type: "APPLY_PAGE_CANDIDATE"; candidateId: string }
  | {
      type: "HIGHLIGHT_PAGE_CANDIDATE";
      candidateId: string | null;
      persistent?: boolean;
    }
  | { type: "GET_RULES_OVERVIEW" }
  | { type: "SET_RULE_ENABLED"; ruleId: string; enabled: boolean }
  | { type: "UPDATE_USER_RULE"; rule: unknown }
  | { type: "DELETE_USER_RULE"; ruleId: string }
  | { type: "RESET_BUILTIN_RULE_OVERRIDES" }
  | { type: "IMPORT_RULES"; rules: unknown[] }
  | { type: "EXPORT_RULES" }
  | { type: "GET_EXECUTION_LOGS" }
  | { type: "CLEAR_EXECUTION_LOGS" }
  | { type: "GET_APP_INFO" }
  | { type: "CLEAR_ALL_DATA" };

export type ExtensionResponse<T> =
  { ok: true; data: T } | { ok: false; error: { code: ExtensionErrorCode } };
