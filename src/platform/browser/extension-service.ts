import { builtinRules as defaultBuiltinRules } from "../../../rules/builtin";
import { loadRuleRegistry } from "../../rules/registry/rule-registry";
import {
  isValidRuleId,
  RULE_SCHEMA_VERSION,
  type RuleDiagnostic,
  type SiteRule,
} from "../../rules/schema/rule-schema";
import { isRuntimeResponse } from "../../shared/messages/runtime-messages";
import type {
  RuntimeCandidateApplyResult,
  RuntimeHighlightStatus,
  RuntimeRequest,
  RuntimeResponse,
  RuntimeSummary,
} from "../../shared/messages/runtime-messages";
import type {
  AppInfo,
  ExtensionErrorCode,
  ExtensionResponse,
  ManagedRuleView,
  PopupState,
  RuleOverview,
  RuntimeActivationResult,
} from "../../shared/messages/extension-messages";
import {
  isRecord,
  normalizeHostname,
  validateSettingsPatch,
  type SiteFeatures,
  type SitePreferencesPatch,
} from "../../shared/settings/settings";
import { STORAGE_SCHEMA_VERSION } from "../../shared/settings/settings";
import type { StorageRepository } from "../storage/storage-repository";
import {
  InvalidRuleError,
  UnsupportedStorageVersionError,
  UserRuleIdConflictError,
  UserRuleNotFoundError,
} from "../storage/storage-repository";
import { validateRulePayload } from "../storage/user-rules-storage";

export interface ActiveTab {
  id?: number;
  url?: string;
}

export interface ExtensionServiceDependencies {
  extensionId: string;
  extensionVersion?: string;
  builtinRules?: readonly unknown[];
  repository: StorageRepository;
  queryActiveTab(): Promise<ActiveTab | undefined>;
  injectRuntime(tabId: number): Promise<boolean>;
  sendToTab?(tabId: number, request: RuntimeRequest): Promise<unknown>;
  syncAutoModeTabs?(): Promise<void>;
}

class ActiveTabQueryError extends Error {}

export function createExtensionService(
  dependencies: ExtensionServiceDependencies,
) {
  return async function handleMessage(
    message: unknown,
    sender: { id?: string; url?: string },
  ): Promise<ExtensionResponse<unknown>> {
    if (!isExtensionPageSender(sender, dependencies.extensionId)) {
      return failure("UNAUTHORIZED_SENDER");
    }
    if (!isRecord(message) || typeof message.type !== "string") {
      return failure("INVALID_REQUEST");
    }

    try {
      switch (message.type) {
        case "GET_SETTINGS":
          return success(await dependencies.repository.getSettings());
        case "UPDATE_SETTINGS": {
          const patch = validateSettingsPatch(message.patch);
          if (!patch) return failure("INVALID_REQUEST");
          const updated = await dependencies.repository.updateSettings(patch);
          if (patch.autoModeEnabled === true) {
            await syncAutoModeTabs(dependencies);
          }
          await notifyActiveTabRefresh(dependencies);
          return success(updated);
        }
        case "GET_POPUP_STATE":
          return success(await getPopupState(dependencies));
        case "UPDATE_SITE_PREFERENCES": {
          const patch = parseSitePreferencesPatch(message.patch);
          if (!patch) return failure("INVALID_REQUEST");
          const tab = await getActiveTab(dependencies);
          if (!tab.ok) return tab;
          const updated = await dependencies.repository.updateSitePreferences(
            tab.hostname,
            patch,
          );
          await notifyActiveTabRefresh(dependencies);
          return success(updated);
        }
        case "ACTIVATE_CURRENT_PAGE":
          return activateCurrentPage(dependencies);
        case "START_ELEMENT_PICKER":
          return startElementPicker(dependencies);
        case "STOP_ELEMENT_PICKER":
          return stopElementPicker(dependencies);
        case "UNDO_LAST_ACTION":
          return undoLastAction(dependencies);
        case "GET_RULE_SUMMARY":
          return getRuleSummary(dependencies);
        case "APPLY_PAGE_CANDIDATE": {
          if (!isCandidateId(message.candidateId)) {
            return failure("INVALID_REQUEST");
          }
          const tab = await getActiveTab(dependencies);
          if (!tab.ok) return tab;
          const response = await sendRuntimeRequest(dependencies, tab.tabId, {
            type: "PAGE_RUNTIME_APPLY_CANDIDATE",
            candidateId: message.candidateId,
          });
          if (!response?.ok) return failure("PAGE_RUNTIME_UNAVAILABLE");
          return success(response.data as RuntimeCandidateApplyResult);
        }
        case "HIGHLIGHT_PAGE_CANDIDATE": {
          if (
            (message.candidateId !== null &&
              !isCandidateId(message.candidateId)) ||
            (message.persistent !== undefined &&
              typeof message.persistent !== "boolean")
          ) {
            return failure("INVALID_REQUEST");
          }
          const tab = await getActiveTab(dependencies);
          if (!tab.ok) return tab;
          const response = await sendRuntimeRequest(dependencies, tab.tabId, {
            type: "PAGE_RUNTIME_HIGHLIGHT_CANDIDATE",
            candidateId: message.candidateId,
            ...(message.persistent === true ? { persistent: true } : {}),
          });
          if (!response?.ok) return failure("PAGE_RUNTIME_UNAVAILABLE");
          return success(response.data as RuntimeHighlightStatus);
        }
        case "GET_RULES_OVERVIEW":
          return success(await buildRuleOverview(dependencies));
        case "SET_RULE_ENABLED": {
          if (
            typeof message.ruleId !== "string" ||
            typeof message.enabled !== "boolean"
          ) {
            return failure("INVALID_REQUEST");
          }
          return setRuleEnabled(dependencies, message.ruleId, message.enabled);
        }
        case "UPDATE_USER_RULE": {
          if (!("rule" in message)) return failure("INVALID_REQUEST");
          const record = await dependencies.repository.updateUserRule(
            message.rule,
          );
          await notifyActiveTabRefresh(dependencies);
          return success({ status: "updated", ruleId: record.id });
        }
        case "DELETE_USER_RULE": {
          if (typeof message.ruleId !== "string") {
            return failure("INVALID_REQUEST");
          }
          await dependencies.repository.deleteUserRule(message.ruleId);
          await notifyActiveTabRefresh(dependencies);
          return success({ status: "deleted", ruleId: message.ruleId });
        }
        case "RESET_BUILTIN_RULE_OVERRIDES":
          await dependencies.repository.resetRuleOverrides();
          await notifyActiveTabRefresh(dependencies);
          return success({ status: "reset" });
        case "IMPORT_RULES": {
          if (!Array.isArray(message.rules)) {
            return failure("INVALID_REQUEST");
          }
          const result = await importRules(dependencies, message.rules);
          if (result.importedRuleIds.length > 0) {
            await notifyActiveTabRefresh(dependencies);
          }
          return success(result);
        }
        case "EXPORT_RULES":
          return exportRules(dependencies);
        case "GET_EXECUTION_LOGS":
          return success(await dependencies.repository.getExecutionLogs());
        case "CLEAR_EXECUTION_LOGS":
          await dependencies.repository.clearExecutionLogs();
          return success({ status: "cleared" });
        case "GET_APP_INFO":
          return success(getAppInfo(dependencies));
        case "CLEAR_ALL_DATA":
          await dependencies.repository.clearAllData();
          await notifyActiveTabRefresh(dependencies);
          return success({ status: "cleared" });
        default:
          return failure("INVALID_REQUEST");
      }
    } catch (error) {
      if (error instanceof ActiveTabQueryError) {
        return failure("TAB_QUERY_FAILED");
      }
      return failure(mapErrorCode(error));
    }
  };
}

async function activateCurrentPage(
  dependencies: ExtensionServiceDependencies,
): Promise<ExtensionResponse<RuntimeActivationResult>> {
  const tab = await getActiveTab(dependencies);
  if (!tab.ok) return tab;

  try {
    const injected = await dependencies.injectRuntime(tab.tabId);
    if (!injected) return failure("INJECTION_FAILED");
  } catch {
    return failure("PAGE_ACCESS_DENIED");
  }

  const response = await sendRuntimeRequest(dependencies, tab.tabId, {
    type: "PAGE_RUNTIME_ACTIVATE",
  });
  if (!response?.ok) return failure("PAGE_RUNTIME_UNAVAILABLE");
  return success({
    status: "ready",
    summary: response.data as RuntimeSummary,
  });
}

async function startElementPicker(
  dependencies: ExtensionServiceDependencies,
): Promise<ExtensionResponse<{ status: "started" }>> {
  const tab = await getActiveTab(dependencies);
  if (!tab.ok) return tab;

  try {
    const injected = await dependencies.injectRuntime(tab.tabId);
    if (!injected) return failure("INJECTION_FAILED");
  } catch {
    return failure("PAGE_ACCESS_DENIED");
  }

  const response = await sendRuntimeRequest(dependencies, tab.tabId, {
    type: "PAGE_RUNTIME_START_PICKER",
  });
  if (!response) return failure("PAGE_RUNTIME_UNAVAILABLE");
  if (!response.ok) return failure("INJECTION_FAILED");
  return success({ status: "started" });
}

async function stopElementPicker(
  dependencies: ExtensionServiceDependencies,
): Promise<ExtensionResponse<RuntimeStopResult>> {
  const tab = await getActiveTab(dependencies);
  if (!tab.ok) return tab;

  const response = await sendRuntimeRequest(dependencies, tab.tabId, {
    type: "PAGE_RUNTIME_STOP_PICKER",
  });
  if (!response) return success({ status: "not-active" });
  if (!response.ok) return failure("PAGE_RUNTIME_UNAVAILABLE");
  return success(response.data as RuntimeStopResult);
}

async function undoLastAction(
  dependencies: ExtensionServiceDependencies,
): Promise<ExtensionResponse<RuntimeUndoResult>> {
  const tab = await getActiveTab(dependencies);
  if (!tab.ok) return tab;

  const response = await sendRuntimeRequest(dependencies, tab.tabId, {
    type: "PAGE_RUNTIME_UNDO_LAST",
  });
  if (!response?.ok) return failure("PAGE_RUNTIME_UNAVAILABLE");
  return success(response.data as RuntimeUndoResult);
}

async function getRuleSummary(
  dependencies: ExtensionServiceDependencies,
): Promise<ExtensionResponse<RuntimeSummary>> {
  const tab = await getActiveTab(dependencies);
  if (!tab.ok) return tab;

  const response = await sendRuntimeRequest(dependencies, tab.tabId, {
    type: "PAGE_RUNTIME_GET_SUMMARY",
  });
  if (!response?.ok) return success(disconnectedSummary());
  return success(response.data as RuntimeSummary);
}

function disconnectedSummary(): RuntimeSummary {
  return {
    connected: false,
    runtimeEnabled: false,
    appliedRuleIds: [],
    results: [],
    candidates: [],
    pickerState: "idle",
    undoAvailable: false,
  };
}

async function setRuleEnabled(
  dependencies: ExtensionServiceDependencies,
  ruleId: string,
  enabled: boolean,
): Promise<ExtensionResponse<{ ruleId: string; enabled: boolean }>> {
  if (!isValidRuleId(ruleId)) return failure("INVALID_REQUEST");

  const overview = await buildRuleOverview(dependencies);
  const rule = overview.rules.find((entry) => entry.id === ruleId);
  if (!rule) return failure("RULE_NOT_FOUND");

  if (rule.source === "user") {
    await dependencies.repository.setUserRuleEnabled(ruleId, enabled);
  } else {
    await dependencies.repository.setRuleOverride(ruleId, enabled);
  }
  await notifyActiveTabRefresh(dependencies);
  return success({ ruleId, enabled });
}

async function buildRuleOverview(
  dependencies: ExtensionServiceDependencies,
): Promise<RuleOverview> {
  const [userRules, overrides] = await Promise.all([
    dependencies.repository.getUserRules(),
    dependencies.repository.getRuleOverrides(),
  ]);
  const registry = loadRuleRegistry({
    builtin: dependencies.builtinRules ?? defaultBuiltinRules,
    userRules: userRules.records,
    builtinOverrides: overrides,
  });

  const updatedAtById = new Map(
    userRules.records.map((record) => [record.id, record.updatedAt]),
  );
  const rules: ManagedRuleView[] = registry.rules.map((entry) => ({
    id: entry.rule.id,
    name: entry.rule.name,
    source: entry.source,
    enabled: entry.enabled,
    enabledByDefault: entry.rule.enabledByDefault,
    riskLevel: entry.rule.riskLevel,
    version: entry.rule.version,
    priority: entry.rule.priority,
    matches: entry.rule.matches,
    actions: entry.rule.actions,
    rule: entry.rule,
    ...(entry.source === "user" && updatedAtById.has(entry.rule.id)
      ? { updatedAt: updatedAtById.get(entry.rule.id) }
      : {}),
  }));

  return {
    rules,
    diagnostics: [...userRules.diagnostics, ...registry.diagnostics],
  };
}

async function importRules(
  dependencies: ExtensionServiceDependencies,
  rawRules: readonly unknown[],
): Promise<{ importedRuleIds: string[]; diagnostics: RuleDiagnostic[] }> {
  const diagnostics: RuleDiagnostic[] = [];
  const builtinIds = new Set<string>();
  for (const rawBuiltin of dependencies.builtinRules ?? defaultBuiltinRules) {
    const validated = validateRulePayload(rawBuiltin);
    if (validated.rule) builtinIds.add(validated.rule.id);
  }

  const validRules: SiteRule[] = [];
  const seenIds = new Set<string>();

  for (const rawRule of rawRules) {
    const validated = validateRulePayload(rawRule);
    diagnostics.push(...validated.diagnostics);
    if (!validated.rule) continue;

    if (builtinIds.has(validated.rule.id)) {
      diagnostics.push({
        code: "DUPLICATE_RULE_ID",
        ruleId: validated.rule.id,
        field: "id",
        message: "A built-in rule already uses this id.",
      });
      continue;
    }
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
    validRules.push(validated.rule);
  }

  const importedRuleIds: string[] = [];
  if (validRules.length > 0) {
    const records = await dependencies.repository.upsertUserRules(validRules);
    importedRuleIds.push(...records.map((record) => record.id));
  }

  return { importedRuleIds, diagnostics };
}

async function exportRules(
  dependencies: ExtensionServiceDependencies,
): Promise<ExtensionResponse<{ json: string }>> {
  const { records } = await dependencies.repository.getUserRules();
  const payload = {
    schemaVersion: RULE_SCHEMA_VERSION,
    rules: records.map((record) => record.rule),
  };
  return success({ json: JSON.stringify(payload, null, 2) });
}

function getAppInfo(dependencies: ExtensionServiceDependencies): AppInfo {
  return {
    appVersion: dependencies.extensionVersion ?? "0.0.1",
    storageSchemaVersion: STORAGE_SCHEMA_VERSION,
    ruleSchemaVersion: RULE_SCHEMA_VERSION,
    builtinRuleCount: (dependencies.builtinRules ?? defaultBuiltinRules).length,
    updateCheckStatus: "disabled-pending-source-policy",
  };
}

async function sendRuntimeRequest(
  dependencies: ExtensionServiceDependencies,
  tabId: number,
  request: RuntimeRequest,
): Promise<RuntimeResponse<unknown> | null> {
  if (!dependencies.sendToTab) return null;
  try {
    const response = await dependencies.sendToTab(tabId, request);
    return isRuntimeResponse(response) ? response : null;
  } catch {
    return null;
  }
}

async function syncAutoModeTabs(
  dependencies: ExtensionServiceDependencies,
): Promise<void> {
  if (!dependencies.syncAutoModeTabs) return;
  try {
    await dependencies.syncAutoModeTabs();
  } catch {
    // Best-effort sync; future navigations still auto-run.
  }
}

async function notifyActiveTabRefresh(
  dependencies: ExtensionServiceDependencies,
): Promise<void> {
  if (!dependencies.sendToTab) return;
  try {
    const tab = await getActiveTab(dependencies);
    if (!tab.ok) return;
    await sendRuntimeRequest(dependencies, tab.tabId, {
      type: "PAGE_RUNTIME_REFRESH",
    });
  } catch {
    // Best-effort notification; the page runtime refreshes on next activation.
  }
}

async function getPopupState(
  dependencies: ExtensionServiceDependencies,
): Promise<PopupState> {
  const settings = await dependencies.repository.getSettings();
  const tab = await getActiveTab(dependencies);
  if (!tab.ok) {
    if (tab.error.code === "TAB_QUERY_FAILED") throw new ActiveTabQueryError();
    const reason =
      tab.error.code === "NO_ACTIVE_TAB" ? "no-active-tab" : "unsupported-page";
    return {
      settings,
      tab: { status: "unavailable", reason },
      sitePreferences: null,
    };
  }

  return {
    settings,
    tab: { status: "available", hostname: tab.hostname },
    sitePreferences: await dependencies.repository.getSitePreferences(
      tab.hostname,
    ),
  };
}

async function getActiveTab(
  dependencies: ExtensionServiceDependencies,
): Promise<
  | { ok: true; tabId: number; hostname: string }
  | {
      ok: false;
      error: {
        code: "NO_ACTIVE_TAB" | "TAB_QUERY_FAILED" | "UNSUPPORTED_PAGE";
      };
    }
> {
  let tab: ActiveTab | undefined;
  try {
    tab = await dependencies.queryActiveTab();
  } catch {
    return { ok: false, error: { code: "TAB_QUERY_FAILED" } };
  }
  if (!tab || typeof tab.id !== "number") {
    return { ok: false, error: { code: "NO_ACTIVE_TAB" } };
  }
  if (!tab.url) {
    return { ok: false, error: { code: "UNSUPPORTED_PAGE" } };
  }

  try {
    const url = new URL(tab.url);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return { ok: false, error: { code: "UNSUPPORTED_PAGE" } };
    }
    const hostname = normalizeHostname(url.hostname);
    if (!hostname) return { ok: false, error: { code: "UNSUPPORTED_PAGE" } };
    return { ok: true, tabId: tab.id, hostname };
  } catch {
    return { ok: false, error: { code: "UNSUPPORTED_PAGE" } };
  }
}

function isExtensionPageSender(
  sender: { id?: string; url?: string },
  extensionId: string,
): boolean {
  return (
    sender.id === extensionId &&
    sender.url?.startsWith(`chrome-extension://${extensionId}/`) === true
  );
}

function parseSitePreferencesPatch(
  value: unknown,
): SitePreferencesPatch | null {
  if (!isRecord(value)) return null;

  const patch: SitePreferencesPatch = {};
  for (const [key, field] of Object.entries(value)) {
    if (key === "enabled" && typeof field === "boolean") {
      patch.enabled = field;
      continue;
    }
    if (key === "features" && isRecord(field)) {
      const features: Partial<SiteFeatures> = {};
      for (const [feature, enabled] of Object.entries(field)) {
        if (!isFeatureKey(feature) || typeof enabled !== "boolean") return null;
        features[feature] = enabled;
      }
      if (Object.keys(features).length === 0) return null;
      patch.features = features;
      continue;
    }
    return null;
  }

  return Object.keys(patch).length > 0 ? patch : null;
}

function isFeatureKey(value: string): value is keyof SiteFeatures {
  return (
    value === "restoreSelection" ||
    value === "restoreCopy" ||
    value === "restoreContextMenu" ||
    value === "cleanupOverlays"
  );
}

function mapErrorCode(error: unknown): ExtensionErrorCode {
  if (error instanceof UnsupportedStorageVersionError) {
    return "UNSUPPORTED_STORAGE_VERSION";
  }
  if (error instanceof InvalidRuleError) return "INVALID_RULE";
  if (error instanceof UserRuleNotFoundError) return "RULE_NOT_FOUND";
  if (error instanceof UserRuleIdConflictError) return "RULE_ID_CONFLICT";
  return "STORAGE_ERROR";
}

function isCandidateId(value: unknown): value is string {
  return typeof value === "string" && /^candidate-\d{1,3}$/.test(value);
}

type RuntimeStopResult = { status: "stopped" | "not-active" };
type RuntimeUndoResult = {
  status: "undone" | "nothing-to-undo" | "undo-failed";
};

function success<T>(data: T): ExtensionResponse<T> {
  return { ok: true, data };
}

function failure<T = never>(code: ExtensionErrorCode): ExtensionResponse<T> {
  return { ok: false, error: { code } };
}
