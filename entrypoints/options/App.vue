<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";

import { sendExtensionRequest } from "../../src/platform/browser/extension-client";
import type { ExecutionLogEntry } from "../../src/shared/diagnostics/execution-log";
import {
  translate,
  translateError,
  translateFormat,
  translateResultCode,
  type MessageKey,
} from "../../src/shared/i18n/messages";
import type {
  AppInfo,
  ExtensionErrorCode,
  ManagedRuleView,
  RuleOverview,
} from "../../src/shared/messages/extension-messages";
import { migrateRuleToCurrent } from "../../src/rules/schema/rule-migration";
import {
  validateSiteRule,
  type RuleDiagnostic,
  type RiskLevel,
} from "../../src/rules/schema/rule-schema";
import {
  parseRulesImportText,
  type ImportPreview,
} from "../../src/rules/transfer/rule-transfer";
import {
  DEFAULT_SETTINGS,
  type PageEaseSettings,
  type SettingsPatch,
} from "../../src/shared/settings/settings";

type SectionId = "general" | "rules" | "logs" | "about";

const navItems = [
  { id: "general", label: "navGeneral" },
  { id: "rules", label: "navRules" },
  { id: "logs", label: "navLogs" },
  { id: "about", label: "navAbout" },
] as const satisfies readonly { id: SectionId; label: MessageKey }[];

const settings = ref<PageEaseSettings | null>(null);
const persistedSettings = ref<PageEaseSettings | null>(null);
const overview = ref<RuleOverview | null>(null);
const logs = ref<ExecutionLogEntry[]>([]);
const appInfo = ref<AppInfo | null>(null);

const loading = ref(true);
const saving = ref(false);
const errorMessage = ref<string | null>(null);
const statusMessage = ref<string | null>(null);
const activeSection = ref<SectionId>("general");
const showTransfer = ref(false);

const searchQuery = ref("");
const siteFilter = ref("");
const sourceFilter = ref<"all" | "builtin" | "user">("all");

const editRuleId = ref<string | null>(null);
const editRuleText = ref("");
const deleteConfirmId = ref<string | null>(null);
const resetConfirm = ref(false);
const logsClearConfirm = ref(false);
const clearAllConfirm = ref(false);

const importText = ref("");
const importPreview = ref<ImportPreview | null>(null);
const importError = ref<string | null>(null);
const exportText = ref("");

// Editing the pasted text invalidates the previous check result, so the
// confirm button never imports an older snapshot than what is on screen.
watch(importText, () => {
  importPreview.value = null;
  importError.value = null;
});

const language = () => settings.value?.language ?? DEFAULT_SETTINGS.language;
const t = (key: MessageKey) => translate(language(), key);
const tf = (key: MessageKey, values: Record<string, string | number>) =>
  translateFormat(language(), key, values);

function applyDocumentLanguage() {
  const doc = globalThis.document;
  if (!doc) return;
  const current = language();
  const systemLocale = globalThis.navigator?.language ?? "en";
  const resolved =
    current === "system"
      ? systemLocale.toLowerCase().startsWith("zh")
        ? "zh-CN"
        : "en"
      : current;
  doc.documentElement.lang = resolved;
}

watch(() => settings.value?.language, applyDocumentLanguage, {
  immediate: true,
});

function isChinese(): boolean {
  const value = language();
  if (value === "zh-CN") return true;
  if (value === "en") return false;
  return (
    typeof globalThis.navigator !== "undefined" &&
    globalThis.navigator.language.toLowerCase().startsWith("zh")
  );
}

function joinList(items: string[]): string {
  return items.filter(Boolean).join(isChinese() ? "、" : ", ");
}

const filteredRules = computed(() => {
  const rules = overview.value?.rules ?? [];
  const query = searchQuery.value.trim().toLowerCase();
  const site = siteFilter.value.trim().toLowerCase();

  return rules.filter((rule) => {
    if (sourceFilter.value !== "all" && rule.source !== sourceFilter.value) {
      return false;
    }
    if (
      site &&
      !rule.matches.some((match) => match.host.toLowerCase().includes(site))
    ) {
      return false;
    }
    if (!query) return true;
    const actionText = rule.actions
      .map((action) => {
        const selector = "selector" in action ? action.selector : "";
        return `${action.id} ${action.type} ${selector}`;
      })
      .join(" ");
    const matchText = rule.matches
      .map((match) => `${match.host} ${(match.paths ?? []).join(" ")}`)
      .join(" ");
    return [
      rule.id,
      rule.name,
      rule.version,
      rule.riskLevel,
      rule.source,
      actionText,
      matchText,
    ]
      .join(" ")
      .toLowerCase()
      .includes(query);
  });
});

const reversedLogs = computed(() => [...logs.value].reverse());

onMounted(loadAll);

async function loadAll() {
  loading.value = true;
  const [settingsResponse, overviewResponse, logsResponse, infoResponse] =
    await Promise.all([
      sendExtensionRequest({ type: "GET_SETTINGS" }),
      sendExtensionRequest({ type: "GET_RULES_OVERVIEW" }),
      sendExtensionRequest({ type: "GET_EXECUTION_LOGS" }),
      sendExtensionRequest({ type: "GET_APP_INFO" }),
    ]);

  if (!settingsResponse.ok) {
    showErrorCode(settingsResponse.error.code);
    loading.value = false;
    return;
  }
  settings.value = settingsResponse.data;
  persistedSettings.value = { ...settingsResponse.data };

  if (overviewResponse.ok) overview.value = overviewResponse.data;
  else showErrorCode(overviewResponse.error.code);
  if (logsResponse.ok) logs.value = logsResponse.data;
  else showErrorCode(logsResponse.error.code);
  if (infoResponse.ok) appInfo.value = infoResponse.data;
  else showErrorCode(infoResponse.error.code);
  loading.value = false;
}

function resetConfirmations() {
  resetConfirm.value = false;
  deleteConfirmId.value = null;
  logsClearConfirm.value = false;
  clearAllConfirm.value = false;
}

function selectSection(section: SectionId) {
  activeSection.value = section;
  resetConfirmations();
  if (section !== "rules") showTransfer.value = false;
}

function showRulesList() {
  showTransfer.value = false;
  resetConfirm.value = false;
}

function showTransferView() {
  showTransfer.value = true;
  resetConfirm.value = false;
}

async function reloadOverview() {
  const response = await sendExtensionRequest({ type: "GET_RULES_OVERVIEW" });
  if (response.ok) overview.value = response.data;
  else showErrorCode(response.error.code);
}

function clearFeedback() {
  errorMessage.value = null;
  statusMessage.value = null;
}

function showErrorCode(code: ExtensionErrorCode) {
  statusMessage.value = null;
  errorMessage.value = translateError(language(), code);
}

function showErrorText(text: string) {
  statusMessage.value = null;
  errorMessage.value = text;
}

function showStatus(text: string) {
  errorMessage.value = null;
  statusMessage.value = text;
}

function settingsPatchFromChanges(
  current: PageEaseSettings,
  persisted: PageEaseSettings,
): SettingsPatch {
  const patch: SettingsPatch = {};
  if (current.enabled !== persisted.enabled) patch.enabled = current.enabled;
  if (current.autoModeEnabled !== persisted.autoModeEnabled) {
    patch.autoModeEnabled = current.autoModeEnabled;
  }
  if (current.autoRepairEnabled !== persisted.autoRepairEnabled) {
    patch.autoRepairEnabled = current.autoRepairEnabled;
  }
  if (current.manualRulesEnabled !== persisted.manualRulesEnabled) {
    patch.manualRulesEnabled = current.manualRulesEnabled;
  }
  if (current.executionLogsEnabled !== persisted.executionLogsEnabled) {
    patch.executionLogsEnabled = current.executionLogsEnabled;
  }
  if (current.language !== persisted.language) {
    patch.language = current.language;
  }
  return patch;
}

async function saveSettings() {
  if (!settings.value || !persistedSettings.value || saving.value) return;
  // Send only fields changed in this page so values updated elsewhere (for
  // example enabling auto mode from the Popup) are not overwritten.
  const patch = settingsPatchFromChanges(
    settings.value,
    persistedSettings.value,
  );
  if (Object.keys(patch).length === 0) return;
  saving.value = true;
  clearFeedback();

  const response = await sendExtensionRequest({
    type: "UPDATE_SETTINGS",
    patch,
  });
  if (response.ok) {
    settings.value = response.data;
    persistedSettings.value = { ...response.data };
    showStatus(t("saved"));
  } else {
    settings.value = { ...persistedSettings.value };
    showErrorCode(response.error.code);
  }
  saving.value = false;
}

function riskLabel(risk: RiskLevel): string {
  if (risk === "low") return t("ruleRiskLow");
  if (risk === "medium") return t("ruleRiskMedium");
  return t("ruleRiskHigh");
}

function riskBadgeClass(risk: RiskLevel): string {
  if (risk === "high") return "pe-badge-danger";
  if (risk === "medium") return "pe-badge-warn";
  return "";
}

function formatMatches(rule: ManagedRuleView): string {
  return joinList(
    rule.matches.map((match) => {
      const paths =
        match.paths && match.paths.length > 0
          ? ` (${match.paths.join(" / ")})`
          : "";
      const subdomains = match.includeSubdomains
        ? ` +${t("matchIncludesSubdomains")}`
        : "";
      return `${match.host}${subdomains}${paths}`;
    }),
  );
}

const actionTypeKeys: Record<string, MessageKey> = {
  "hide-element": "actionHideElement",
  "remove-element": "actionRemoveElement",
  "restore-selection": "actionRestoreSelection",
  "restore-copy": "actionRestoreCopy",
  "restore-context-menu": "actionRestoreContextMenu",
  "restore-scroll": "actionRestoreScroll",
};

function formatActions(rule: ManagedRuleView): string {
  return joinList(
    rule.actions.map((action) => {
      const label = actionTypeKey(action.type);
      const disabled = action.enabled ? "" : t("actionDisabledSuffix");
      return `${label}${disabled}`;
    }),
  );
}

function actionTypeKey(type: string): string {
  const key = actionTypeKeys[type];
  return key ? t(key) : type;
}

function formatTimestamp(timestamp?: number): string {
  if (typeof timestamp !== "number") return "-";
  return new Date(timestamp).toLocaleString();
}

function lastResultFor(ruleId: string): ExecutionLogEntry | null {
  for (let index = logs.value.length - 1; index >= 0; index -= 1) {
    const entry = logs.value[index];
    if (entry?.ruleId === ruleId) return entry;
  }
  return null;
}

function lastResultText(ruleId: string): string | null {
  const entry = lastResultFor(ruleId);
  if (!entry) return null;
  const resultText = translateResultCode(language(), entry.code);
  if (entry.status === "applied") return resultText;
  return `${logStatusLabel(entry)} · ${resultText}`;
}

function logRuleLabel(entry: ExecutionLogEntry): string {
  if (entry.ruleId) {
    const rule = overview.value?.rules.find((item) => item.id === entry.ruleId);
    if (rule) return rule.name;
  }
  if (entry.actionId?.startsWith("detector-")) {
    return t("resultSourceDetector");
  }
  if (entry.ruleId) return t("resultSourceRule");
  return t("resultSourceManual");
}

function logStatusClass(entry: ExecutionLogEntry): string {
  if (entry.status === "applied") return "pe-badge-success";
  if (entry.status === "skipped") return "pe-badge-warn";
  return "pe-badge-danger";
}

function logTechnicalDetails(entry: ExecutionLogEntry): string {
  return (
    [entry.ruleId, entry.actionId, entry.code].filter(Boolean).join(" / ") ||
    "-"
  );
}

function diagnosticLabel(diagnostic: RuleDiagnostic): string {
  const parts: string[] = [diagnostic.code];
  if (diagnostic.ruleId) parts.push(`rule=${diagnostic.ruleId}`);
  if (diagnostic.actionId) parts.push(`action=${diagnostic.actionId}`);
  if (diagnostic.field) parts.push(`field=${diagnostic.field}`);
  return parts.join(" ");
}

async function toggleRule(
  rule: ManagedRuleView,
  event: { currentTarget: unknown },
) {
  const control = event.currentTarget;
  if (
    !control ||
    typeof control !== "object" ||
    !("checked" in control) ||
    typeof control.checked !== "boolean"
  ) {
    return;
  }
  const checkbox = control as { checked: boolean };
  const enabled = checkbox.checked;
  clearFeedback();
  const response = await sendExtensionRequest({
    type: "SET_RULE_ENABLED",
    ruleId: rule.id,
    enabled,
  });
  if (response.ok) {
    rule.enabled = response.data.enabled;
    showStatus(t("ruleEnabledSaved"));
  } else {
    checkbox.checked = !enabled;
    showErrorCode(response.error.code);
  }
}

function startEdit(rule: ManagedRuleView) {
  editRuleId.value = rule.id;
  editRuleText.value = JSON.stringify(rule.rule, null, 2);
  clearFeedback();
}

function cancelEdit() {
  editRuleId.value = null;
  editRuleText.value = "";
}

async function saveEdit(rule: ManagedRuleView) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(editRuleText.value);
  } catch {
    showErrorText(t("importInvalidJson"));
    return;
  }

  const migrated = migrateRuleToCurrent(parsed);
  const validated =
    migrated.rule === null
      ? { rule: null, diagnostics: [] }
      : validateSiteRule(migrated.rule);
  const diagnostics = [...migrated.diagnostics, ...validated.diagnostics];
  if (!validated.rule || diagnostics.length > 0) {
    showErrorText(
      diagnostics.length > 0
        ? diagnostics.map(diagnosticLabel).join("; ")
        : t("invalidRule"),
    );
    return;
  }
  if (validated.rule.id !== rule.id) {
    showErrorText(t("invalidRule"));
    return;
  }

  const response = await sendExtensionRequest({
    type: "UPDATE_USER_RULE",
    rule: validated.rule,
  });
  if (response.ok) {
    cancelEdit();
    await reloadOverview();
    showStatus(t("ruleUpdated"));
  } else {
    showErrorCode(response.error.code);
  }
}

async function deleteRule(rule: ManagedRuleView) {
  if (deleteConfirmId.value !== rule.id) {
    deleteConfirmId.value = rule.id;
    return;
  }
  clearFeedback();
  const response = await sendExtensionRequest({
    type: "DELETE_USER_RULE",
    ruleId: rule.id,
  });
  deleteConfirmId.value = null;
  if (response.ok) {
    await reloadOverview();
    showStatus(t("ruleDeleted"));
  } else {
    showErrorCode(response.error.code);
  }
}

async function resetBuiltinRules() {
  if (!resetConfirm.value) {
    resetConfirm.value = true;
    return;
  }
  clearFeedback();
  const response = await sendExtensionRequest({
    type: "RESET_BUILTIN_RULE_OVERRIDES",
  });
  resetConfirm.value = false;
  if (response.ok) {
    await reloadOverview();
    showStatus(t("ruleResetDone"));
  } else {
    showErrorCode(response.error.code);
  }
}

function validateImport() {
  clearFeedback();
  importError.value = null;
  importPreview.value = null;
  const result = parseRulesImportText(importText.value);
  if (!result.ok) {
    importError.value =
      result.error === "invalid-json"
        ? t("importInvalidJson")
        : result.error === "unsupported-version"
          ? t("importUnsupportedVersion")
          : t("importFormatError");
    return;
  }
  importPreview.value = result.preview;
}

async function confirmImport() {
  const preview = importPreview.value;
  if (!preview || preview.rules.length === 0) return;
  clearFeedback();
  const response = await sendExtensionRequest({
    type: "IMPORT_RULES",
    rules: preview.rules,
  });
  if (!response.ok) {
    showErrorCode(response.error.code);
    return;
  }
  const imported = response.data.importedRuleIds.length;
  const rejected = preview.rejectedCount + response.data.diagnostics.length;
  if (imported === 0) {
    showStatus(t("importNoValid"));
  } else if (rejected > 0) {
    showStatus(
      tf("importDoneWithRejected", {
        count: imported,
        rejected,
      }),
    );
  } else {
    showStatus(tf("importDone", { count: imported }));
  }
  await reloadOverview();
  importPreview.value = null;
  importText.value = "";
}

async function exportRules() {
  clearFeedback();
  const response = await sendExtensionRequest({ type: "EXPORT_RULES" });
  if (!response.ok) {
    showErrorCode(response.error.code);
    return;
  }
  exportText.value = response.data.json;
  let count = 0;
  try {
    const parsed: unknown = JSON.parse(response.data.json);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "rules" in parsed &&
      Array.isArray(parsed.rules)
    ) {
      count = parsed.rules.length;
    }
  } catch {
    count = 0;
  }
  if (count === 0) showStatus(t("exportEmpty"));
  else showStatus(tf("exportDone", { count }));
}

async function clearLogs() {
  if (!logsClearConfirm.value) {
    logsClearConfirm.value = true;
    return;
  }
  clearFeedback();
  const response = await sendExtensionRequest({
    type: "CLEAR_EXECUTION_LOGS",
  });
  logsClearConfirm.value = false;
  if (response.ok) {
    logs.value = [];
    showStatus(t("logsCleared"));
  } else {
    showErrorCode(response.error.code);
  }
}

async function clearAllData() {
  if (!clearAllConfirm.value) {
    clearAllConfirm.value = true;
    return;
  }
  clearFeedback();
  const response = await sendExtensionRequest({ type: "CLEAR_ALL_DATA" });
  clearAllConfirm.value = false;
  if (response.ok) {
    importText.value = "";
    importPreview.value = null;
    exportText.value = "";
    await loadAll();
    showStatus(t("clearAllDone"));
  } else {
    showErrorCode(response.error.code);
  }
}

function logStatusLabel(entry: ExecutionLogEntry): string {
  if (entry.status === "applied") return t("statusApplied");
  if (entry.status === "skipped") return t("statusSkipped");
  return t("statusFailed");
}
</script>

<template>
  <main class="pe-options-page">
    <div class="pe-options-layout">
      <aside class="pe-sidebar">
        <div class="pe-sidebar-brand">
          <div class="pe-brand-name">
            Page<span class="pe-brand-accent">Ease</span>
          </div>
          <div class="pe-brand-tag">{{ t("brandTagline") }}</div>
        </div>
        <nav class="pe-nav" :aria-label="t('settingsTitle')">
          <button
            v-for="item in navItems"
            :key="item.id"
            class="pe-nav-item"
            :class="{ active: activeSection === item.id }"
            type="button"
            :aria-current="activeSection === item.id ? 'page' : undefined"
            @click="selectSection(item.id)"
          >
            <span>{{ t(item.label) }}</span>
            <span v-if="item.id === 'rules' && overview" class="pe-nav-count">
              {{ overview.rules.length }}
            </span>
            <span
              v-else-if="item.id === 'logs' && logs.length > 0"
              class="pe-nav-count"
            >
              {{ logs.length }}
            </span>
          </button>
        </nav>
        <div v-if="appInfo" class="pe-sidebar-foot">
          <div>v{{ appInfo.appVersion }}</div>
          <div>{{ t("localOnlyShort") }}</div>
        </div>
      </aside>

      <div class="pe-options-content">
        <div v-if="errorMessage" class="pe-toast pe-toast-error" role="alert">
          {{ errorMessage }}
        </div>
        <div
          v-else-if="statusMessage"
          class="pe-toast pe-toast-success"
          role="status"
        >
          {{ statusMessage }}
        </div>

        <p v-if="loading" class="pe-card pe-loading" role="status">
          {{ t("loading") }}
        </p>

        <template v-else-if="settings">
          <!-- General -->
          <section
            v-if="activeSection === 'general'"
            aria-labelledby="general-heading"
          >
            <header class="pe-page-head">
              <div>
                <h1 id="general-heading" class="pe-page-title">
                  {{ t("sectionGeneralTitle") }}
                </h1>
                <p class="pe-page-desc">{{ t("sectionGeneralDesc") }}</p>
              </div>
            </header>

            <section
              class="pe-status-card"
              :class="{ 'is-on': settings.autoModeEnabled }"
            >
              <div class="pe-status-card-head">
                <span
                  class="pe-status-dot"
                  :class="{ off: !settings.autoModeEnabled }"
                  aria-hidden="true"
                ></span>
                <h2 class="pe-status-card-title">{{ t("autoMode") }}</h2>
                <span
                  class="pe-badge"
                  :class="
                    settings.autoModeEnabled
                      ? 'pe-badge-brand'
                      : 'pe-badge-warn'
                  "
                >
                  {{
                    settings.autoModeEnabled
                      ? t("autoModeOptionsStateOn")
                      : t("autoModeOptionsStateOff")
                  }}
                </span>
              </div>
              <p class="pe-status-card-desc">
                {{ t("autoModeOptionsDesc") }}
              </p>
            </section>

            <div class="pe-group">
              <h2 class="pe-group-label">{{ t("runModeTitle") }}</h2>
              <label class="pe-row pe-row-master pe-row-clickable">
                <span class="pe-row-copy">
                  <span class="pe-row-title">{{ t("globalEnabled") }}</span>
                  <span class="pe-row-desc">{{ t("settingGlobalDesc") }}</span>
                </span>
                <input
                  v-model="settings.enabled"
                  class="pe-switch"
                  type="checkbox"
                  :disabled="saving"
                  @change="saveSettings"
                />
              </label>
              <div class="pe-dependency-list">
                <label class="pe-row pe-row-clickable">
                  <span class="pe-row-copy">
                    <span class="pe-row-title">{{ t("autoRepair") }}</span>
                    <span class="pe-row-desc">
                      {{ t("settingAutoRepairDesc") }}
                    </span>
                  </span>
                  <input
                    v-model="settings.autoRepairEnabled"
                    class="pe-switch"
                    type="checkbox"
                    :disabled="saving"
                    @change="saveSettings"
                  />
                </label>
                <label class="pe-row pe-row-clickable">
                  <span class="pe-row-copy">
                    <span class="pe-row-title">{{ t("manualRules") }}</span>
                    <span class="pe-row-desc">
                      {{ t("settingManualDesc") }}
                    </span>
                  </span>
                  <input
                    v-model="settings.manualRulesEnabled"
                    class="pe-switch"
                    type="checkbox"
                    :disabled="saving"
                    @change="saveSettings"
                  />
                </label>
              </div>
            </div>

            <div class="pe-group">
              <div class="pe-row">
                <div class="pe-row-copy">
                  <label class="pe-row-title" for="language-select">
                    {{ t("language") }}
                  </label>
                  <p class="pe-row-desc">{{ t("settingLanguageDesc") }}</p>
                </div>
                <select
                  id="language-select"
                  v-model="settings.language"
                  class="pe-input pe-select"
                  :disabled="saving"
                  @change="saveSettings"
                >
                  <option value="system">{{ t("languageSystem") }}</option>
                  <option value="en">{{ t("languageEnglish") }}</option>
                  <option value="zh-CN">{{ t("languageChinese") }}</option>
                </select>
              </div>
            </div>
          </section>

          <!-- Rules -->
          <section
            v-else-if="activeSection === 'rules'"
            aria-labelledby="rules-heading"
          >
            <header class="pe-page-head pe-page-head-row">
              <div>
                <h1 id="rules-heading" class="pe-page-title">
                  {{ t("rulesTitle") }}
                </h1>
                <p class="pe-page-desc pe-rules-note">
                  {{ t("rulesNote") }}
                </p>
              </div>
              <div class="pe-head-actions">
                <div class="pe-view-tabs">
                  <button
                    class="pe-tab"
                    :class="{ active: !showTransfer }"
                    type="button"
                    :aria-pressed="!showTransfer"
                    @click="showRulesList"
                  >
                    {{ t("navRules") }}
                  </button>
                  <button
                    class="pe-tab"
                    :class="{ active: showTransfer }"
                    type="button"
                    :aria-pressed="showTransfer"
                    @click="showTransferView"
                  >
                    {{ t("navTransfer") }}
                  </button>
                </div>
                <template v-if="!showTransfer">
                  <div v-if="resetConfirm" class="pe-confirm-actions">
                    <button
                      class="pe-btn pe-btn-danger"
                      type="button"
                      @click="resetBuiltinRules"
                    >
                      {{ t("ruleResetConfirm") }}
                    </button>
                    <button
                      class="pe-btn pe-btn-secondary"
                      type="button"
                      @click="resetConfirm = false"
                    >
                      {{ t("ruleCancel") }}
                    </button>
                  </div>
                  <button
                    v-else
                    class="pe-btn pe-btn-secondary"
                    type="button"
                    @click="resetBuiltinRules"
                  >
                    {{ t("ruleResetBuiltin") }}
                  </button>
                </template>
              </div>
            </header>

            <section
              v-if="showTransfer"
              class="pe-group pe-transfer-panel"
              :aria-label="t('transferTitle')"
            >
              <p class="pe-transfer-intro">{{ t("transferIntro") }}</p>
              <div class="pe-transfer-grid">
                <div class="pe-transfer-col">
                  <h3 class="pe-transfer-title">{{ t("importTitle") }}</h3>
                  <p class="pe-hint">{{ t("importHint") }}</p>
                  <label class="pe-field-label" for="import-rules-json">
                    {{ t("importJsonLabel") }}
                  </label>
                  <textarea
                    id="import-rules-json"
                    v-model="importText"
                    class="pe-input pe-textarea"
                    rows="7"
                    spellcheck="false"
                  ></textarea>
                  <div class="pe-btn-row">
                    <button
                      class="pe-btn pe-btn-secondary"
                      type="button"
                      @click="validateImport"
                    >
                      {{ t("importValidate") }}
                    </button>
                    <button
                      class="pe-btn pe-btn-primary"
                      type="button"
                      :disabled="
                        !importPreview || importPreview.rules.length === 0
                      "
                      @click="confirmImport"
                    >
                      {{ t("importConfirm") }}
                    </button>
                  </div>
                  <p v-if="importError" class="pe-error-text" role="alert">
                    {{ importError }}
                  </p>
                  <div v-if="importPreview" class="pe-preview-box">
                    <p>
                      {{
                        tf("importPreviewValid", {
                          count: importPreview.rules.length,
                        })
                      }}
                    </p>
                    <p v-if="importPreview.rejectedCount > 0" class="warn">
                      {{
                        tf("importPreviewInvalid", {
                          count: importPreview.rejectedCount,
                        })
                      }}
                    </p>
                    <p v-if="importPreview.riskWarningCount > 0" class="warn">
                      {{
                        tf("importPreviewRisk", {
                          count: importPreview.riskWarningCount,
                        })
                      }}
                    </p>
                    <details
                      v-if="importPreview.diagnostics.length > 0"
                      class="pe-preview-diagnostics pe-details"
                    >
                      <summary>{{ t("ruleDiagnosticsDetails") }}</summary>
                      <ul class="pe-diagnostics-list">
                        <li
                          v-for="(
                            diagnostic, index
                          ) in importPreview.diagnostics"
                          :key="`${diagnostic.code}-${index}`"
                        >
                          {{ diagnosticLabel(diagnostic) }}
                        </li>
                      </ul>
                    </details>
                  </div>
                </div>

                <div class="pe-transfer-col">
                  <h3 class="pe-transfer-title">{{ t("exportTitle") }}</h3>
                  <p class="pe-hint">{{ t("exportHint") }}</p>
                  <div class="pe-btn-row">
                    <button
                      class="pe-btn pe-btn-secondary"
                      type="button"
                      @click="exportRules"
                    >
                      {{ t("exportAction") }}
                    </button>
                  </div>
                  <label class="pe-field-label" for="export-rules-json">
                    {{ t("ruleJsonLabel") }}
                  </label>
                  <textarea
                    id="export-rules-json"
                    v-model="exportText"
                    class="pe-input pe-textarea"
                    rows="7"
                    readonly
                    spellcheck="false"
                  ></textarea>
                </div>
              </div>
            </section>

            <template v-else>
              <div v-if="overview" class="pe-card pe-toolbar">
                <div class="pe-toolbar-grid">
                  <label>
                    <span class="pe-field-label">
                      {{ t("filterSearchLabel") }}
                    </span>
                    <input
                      v-model="searchQuery"
                      class="pe-input"
                      type="search"
                      :placeholder="t('searchRulesPlaceholder')"
                    />
                  </label>
                  <label>
                    <span class="pe-field-label">
                      {{ t("filterSiteLabel") }}
                    </span>
                    <input
                      v-model="siteFilter"
                      class="pe-input"
                      type="text"
                      :placeholder="t('filterBySitePlaceholder')"
                    />
                  </label>
                  <label>
                    <span class="pe-field-label">
                      {{ t("sourceFilterLabel") }}
                    </span>
                    <select v-model="sourceFilter" class="pe-input">
                      <option value="all">{{ t("sourceAll") }}</option>
                      <option value="builtin">{{ t("sourceBuiltin") }}</option>
                      <option value="user">{{ t("sourceUser") }}</option>
                    </select>
                  </label>
                </div>
                <p class="pe-toolbar-count">
                  {{
                    tf("rulesCount", {
                      shown: filteredRules.length,
                      total: overview.rules.length,
                    })
                  }}
                </p>
              </div>

              <div
                v-if="overview && overview.diagnostics.length > 0"
                class="pe-alert-warn"
              >
                <h2 class="pe-alert-title">{{ t("ruleDiagnosticsTitle") }}</h2>
                <p class="pe-alert-copy">{{ t("ruleDiagnosticsProblem") }}</p>
                <details class="pe-diagnostics-details pe-details">
                  <summary>{{ t("ruleDiagnosticsDetails") }}</summary>
                  <ul class="pe-diagnostics-list">
                    <li
                      v-for="(diagnostic, index) in overview.diagnostics"
                      :key="`${diagnostic.code}-${index}`"
                    >
                      {{ diagnosticLabel(diagnostic) }}
                    </li>
                  </ul>
                </details>
              </div>

              <p v-if="filteredRules.length === 0" class="pe-empty">
                {{ t("noRules") }}
              </p>
              <ul v-else class="pe-rules-list">
                <li
                  v-for="rule in filteredRules"
                  :key="rule.id"
                  class="pe-card pe-rule-card"
                >
                  <div class="pe-rule-top">
                    <div class="pe-rule-heading">
                      <h2 class="pe-rule-name">{{ rule.name }}</h2>
                      <span class="pe-badge pe-badge-brand">
                        {{
                          rule.source === "builtin"
                            ? t("sourceBuiltin")
                            : t("sourceUser")
                        }}
                      </span>
                      <span
                        class="pe-badge"
                        :class="riskBadgeClass(rule.riskLevel)"
                      >
                        {{ t("ruleRiskLabel") }} {{ riskLabel(rule.riskLevel) }}
                      </span>
                    </div>
                    <label class="pe-rule-toggle">
                      <span>{{ t("ruleEnabledLabel") }}</span>
                      <input
                        class="pe-switch"
                        type="checkbox"
                        :checked="rule.enabled"
                        @change="toggleRule(rule, $event)"
                      />
                    </label>
                  </div>

                  <dl class="pe-rule-meta">
                    <dt>{{ t("ruleMatchesLabel") }}</dt>
                    <dd>{{ formatMatches(rule) }}</dd>
                    <dt>{{ t("ruleActionsLabel") }}</dt>
                    <dd>{{ formatActions(rule) }}</dd>
                    <template v-if="rule.source === 'user'">
                      <dt>{{ t("ruleUpdatedLabel") }}</dt>
                      <dd>{{ formatTimestamp(rule.updatedAt) }}</dd>
                    </template>
                    <template v-if="lastResultText(rule.id)">
                      <dt>{{ t("ruleResultsTitle") }}</dt>
                      <dd>{{ lastResultText(rule.id) }}</dd>
                    </template>
                  </dl>

                  <div v-if="rule.source === 'user'" class="pe-rule-actions">
                    <button
                      class="pe-btn pe-btn-secondary pe-btn-sm"
                      type="button"
                      @click="startEdit(rule)"
                    >
                      {{ t("ruleEdit") }}
                    </button>
                    <div
                      v-if="deleteConfirmId === rule.id"
                      class="pe-confirm-actions"
                    >
                      <button
                        class="pe-btn pe-btn-danger pe-btn-sm"
                        type="button"
                        @click="deleteRule(rule)"
                      >
                        {{ t("ruleDeleteConfirm") }}
                      </button>
                      <button
                        class="pe-btn pe-btn-secondary pe-btn-sm"
                        type="button"
                        @click="deleteConfirmId = null"
                      >
                        {{ t("ruleCancel") }}
                      </button>
                    </div>
                    <button
                      v-else
                      class="pe-btn pe-btn-danger-ghost pe-btn-sm"
                      type="button"
                      @click="deleteRule(rule)"
                    >
                      {{ t("ruleDelete") }}
                    </button>
                  </div>

                  <div v-if="editRuleId === rule.id" class="pe-edit-panel">
                    <div class="pe-edit-head">
                      <h3 class="pe-edit-title">{{ t("ruleEdit") }}</h3>
                      <span class="pe-edit-rule-name">{{ rule.name }}</span>
                    </div>
                    <label class="pe-field-label" :for="`edit-${rule.id}`">
                      {{ t("ruleJsonLabel") }}
                    </label>
                    <textarea
                      :id="`edit-${rule.id}`"
                      v-model="editRuleText"
                      class="pe-input pe-textarea"
                      rows="8"
                      spellcheck="false"
                    ></textarea>
                    <p class="pe-edit-hint">{{ t("ruleEditHint") }}</p>
                    <div class="pe-edit-actions">
                      <button
                        class="pe-btn pe-btn-primary pe-btn-sm"
                        type="button"
                        @click="saveEdit(rule)"
                      >
                        {{ t("ruleSave") }}
                      </button>
                      <button
                        class="pe-btn pe-btn-secondary pe-btn-sm"
                        type="button"
                        @click="cancelEdit"
                      >
                        {{ t("ruleCancel") }}
                      </button>
                    </div>
                  </div>
                </li>
              </ul>
            </template>
          </section>

          <!-- Logs -->
          <section
            v-else-if="activeSection === 'logs'"
            aria-labelledby="logs-heading"
          >
            <header class="pe-page-head">
              <div>
                <h1 id="logs-heading" class="pe-page-title">
                  {{ t("logsTitle") }}
                </h1>
                <p class="pe-page-desc">{{ t("logsHint") }}</p>
              </div>
            </header>

            <div class="pe-group">
              <label class="pe-row pe-row-clickable">
                <span class="pe-row-copy">
                  <span class="pe-row-title">{{ t("logsEnabled") }}</span>
                </span>
                <input
                  v-model="settings.executionLogsEnabled"
                  class="pe-switch"
                  type="checkbox"
                  :disabled="saving"
                  @change="saveSettings"
                />
              </label>
            </div>

            <div class="pe-card pe-logs-card">
              <div class="pe-logs-head">
                <span class="pe-logs-count">
                  {{ tf("quickLogsMeta", { count: logs.length }) }}
                </span>
                <div v-if="logsClearConfirm" class="pe-confirm-actions">
                  <button
                    class="pe-btn pe-btn-danger pe-btn-sm"
                    type="button"
                    @click="clearLogs"
                  >
                    {{ t("logsClearConfirm") }}
                  </button>
                  <button
                    class="pe-btn pe-btn-secondary pe-btn-sm"
                    type="button"
                    @click="logsClearConfirm = false"
                  >
                    {{ t("ruleCancel") }}
                  </button>
                </div>
                <button
                  v-else
                  class="pe-btn pe-btn-secondary pe-btn-sm"
                  type="button"
                  @click="clearLogs"
                >
                  {{ t("logsClear") }}
                </button>
              </div>
              <p v-if="logs.length === 0" class="pe-logs-empty">
                {{ t("logsEmpty") }}
              </p>
              <ul v-else class="pe-log-list">
                <li
                  v-for="(entry, index) in reversedLogs"
                  :key="`${entry.timestamp}-${index}`"
                  class="pe-log-row"
                >
                  <time class="pe-log-time">
                    {{ formatTimestamp(entry.timestamp) }}
                  </time>
                  <div class="pe-log-main">
                    <div class="pe-log-title">
                      <strong>{{ logRuleLabel(entry) }}</strong>
                      <span class="pe-badge" :class="logStatusClass(entry)">
                        {{ logStatusLabel(entry) }}
                      </span>
                    </div>
                    <div class="pe-log-meta">
                      <span class="pe-log-host">{{ entry.host }}</span>
                      <span class="pe-log-result">
                        {{ translateResultCode(language(), entry.code) }}
                      </span>
                    </div>
                  </div>
                  <details class="pe-log-tech pe-details">
                    <summary>{{ t("ruleDiagnosticsDetails") }}</summary>
                    <code>{{ logTechnicalDetails(entry) }}</code>
                  </details>
                </li>
              </ul>
            </div>
          </section>

          <!-- About -->
          <section v-else aria-labelledby="about-heading">
            <header class="pe-page-head">
              <div>
                <h1 id="about-heading" class="pe-page-title">
                  {{ t("navAbout") }}
                </h1>
              </div>
            </header>

            <div class="pe-group">
              <h2 class="pe-group-label">{{ t("rulesVersionTitle") }}</h2>
              <div class="pe-row">
                <div class="pe-row-copy">
                  <h3 class="pe-row-title">{{ t("updateCheckLabel") }}</h3>
                  <p class="pe-row-desc">{{ t("updateStatusDisabled") }}</p>
                </div>
              </div>
              <details v-if="appInfo" class="pe-advanced pe-details">
                <summary>{{ t("advancedInfo") }}</summary>
                <div class="pe-advanced-body">
                  <dl class="pe-kv">
                    <dt>{{ t("appVersionLabel") }}</dt>
                    <dd>{{ appInfo.appVersion }}</dd>
                    <dt>{{ t("storageSchemaLabel") }}</dt>
                    <dd>{{ appInfo.storageSchemaVersion }}</dd>
                    <dt>{{ t("ruleSchemaLabel") }}</dt>
                    <dd>{{ appInfo.ruleSchemaVersion }}</dd>
                    <dt>{{ t("builtinRuleCountLabel") }}</dt>
                    <dd>{{ appInfo.builtinRuleCount }}</dd>
                  </dl>
                </div>
              </details>
            </div>

            <section class="pe-group pe-privacy-card">
              <h2 class="pe-group-label">{{ t("privacyTitle") }}</h2>
              <div class="pe-privacy-body">
                <p class="pe-row-desc">{{ t("privacyNote") }}</p>
              </div>
            </section>

            <div class="pe-danger-card">
              <div class="pe-danger-copy">
                <h2 class="pe-danger-title">{{ t("clearAllData") }}</h2>
                <p class="pe-danger-desc">{{ t("clearAllHint") }}</p>
              </div>
              <div v-if="clearAllConfirm" class="pe-confirm-actions">
                <button
                  class="pe-btn pe-btn-danger"
                  type="button"
                  @click="clearAllData"
                >
                  {{ t("clearAllConfirm") }}
                </button>
                <button
                  class="pe-btn pe-btn-secondary"
                  type="button"
                  @click="clearAllConfirm = false"
                >
                  {{ t("ruleCancel") }}
                </button>
              </div>
              <button
                v-else
                class="pe-btn pe-btn-danger"
                type="button"
                @click="clearAllData"
              >
                {{ t("clearAllData") }}
              </button>
            </div>
          </section>
        </template>
      </div>
    </div>
  </main>
</template>
