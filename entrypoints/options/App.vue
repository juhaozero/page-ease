<script setup lang="ts">
import { computed, onMounted, ref } from "vue";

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

type SectionId = "general" | "rules" | "transfer" | "logs" | "about";

const navItems = [
  { id: "general", label: "navGeneral" },
  { id: "rules", label: "navRules" },
  { id: "transfer", label: "navTransfer" },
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

const language = () => settings.value?.language ?? DEFAULT_SETTINGS.language;
const t = (key: MessageKey) => translate(language(), key);
const tf = (key: MessageKey, values: Record<string, string | number>) =>
  translateFormat(language(), key, values);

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

async function saveSettings() {
  if (!settings.value || !persistedSettings.value || saving.value) return;
  const patch: SettingsPatch = { ...settings.value };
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

function formatMatches(rule: ManagedRuleView): string {
  return rule.matches
    .map((match) => {
      const paths =
        match.paths && match.paths.length > 0
          ? ` ${match.paths.join(", ")}`
          : "";
      return `${match.host}${match.includeSubdomains ? " (+subdomains)" : ""}${paths}`;
    })
    .join(" | ");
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
  return rule.actions
    .map((action) => {
      const label = actionTypeKey(action.type);
      const selectorInAction =
        "selector" in action ? `：${action.selector}` : "";
      const disabled = action.enabled ? "" : t("actionDisabledSuffix");
      return `${label}${selectorInAction}${disabled}`;
    })
    .join("；");
}

function actionTypeKey(type: string): string {
  const key = actionTypeKeys[type];
  return key ? t(key) : type;
}

function formatTimestamp(timestamp?: number): string {
  if (typeof timestamp !== "number") return "—";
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
  return `${logStatusLabel(entry)} · ${translateResultCode(language(), entry.code)}`;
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
  <main class="min-h-screen bg-paper text-ink">
    <div class="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <header class="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 class="text-xl font-semibold tracking-tight">PageEase</h1>
          <p class="mt-1 max-w-2xl text-sm leading-relaxed text-muted">
            {{ t("optionsSubtitle") }}
          </p>
        </div>
        <span
          v-if="appInfo"
          class="rounded-full border border-line bg-surface px-3 py-1 text-xs text-muted"
        >
          {{ t("appVersionLabel") }} {{ appInfo.appVersion }}
        </span>
      </header>

      <p
        v-if="loading"
        class="rounded-2xl border border-line bg-surface p-5 text-sm text-muted"
        role="status"
      >
        {{ t("loading") }}
      </p>

      <template v-else-if="settings">
        <div
          v-if="errorMessage"
          class="mb-5 rounded-2xl border border-danger/40 bg-danger-soft px-4 py-3 text-sm text-danger"
          role="alert"
        >
          {{ errorMessage }}
        </div>
        <div
          v-else-if="statusMessage"
          class="mb-5 rounded-2xl border border-brand/40 bg-success-soft px-4 py-3 text-sm text-success"
          role="status"
        >
          {{ statusMessage }}
        </div>

        <div class="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
          <nav
            class="lg:sticky lg:top-6 lg:self-start"
            :aria-label="t('settingsTitle')"
          >
            <div
              class="flex gap-1 overflow-x-auto rounded-2xl border border-line bg-surface p-1.5 lg:flex-col"
            >
              <button
                v-for="item in navItems"
                :key="item.id"
                :class="[
                  'flex shrink-0 items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
                  activeSection === item.id
                    ? 'bg-brand-soft text-brand-strong'
                    : 'text-muted hover:bg-paper hover:text-ink',
                ]"
                type="button"
                :aria-current="activeSection === item.id ? 'page' : undefined"
                @click="activeSection = item.id"
              >
                <span>{{ t(item.label) }}</span>
                <span
                  v-if="item.id === 'rules' && overview"
                  class="rounded-full bg-paper px-2 py-0.5 text-[11px] font-normal text-muted"
                >
                  {{ overview.rules.length }}
                </span>
                <span
                  v-else-if="item.id === 'logs' && logs.length > 0"
                  class="rounded-full bg-paper px-2 py-0.5 text-[11px] font-normal text-muted"
                >
                  {{ logs.length }}
                </span>
              </button>
            </div>
          </nav>

          <div class="min-w-0 space-y-5">
            <!-- General -->
            <section
              v-if="activeSection === 'general'"
              class="space-y-5"
              aria-labelledby="general-heading"
            >
              <div>
                <h2 id="general-heading" class="text-lg font-semibold">
                  {{ t("sectionGeneralTitle") }}
                </h2>
                <p class="mt-1 text-sm leading-relaxed text-muted">
                  {{ t("sectionGeneralDesc") }}
                </p>
              </div>

              <div class="rounded-2xl border border-line bg-brand-soft p-4">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <h3 class="text-sm font-semibold">{{ t("autoMode") }}</h3>
                  <span
                    :class="[
                      'rounded-full px-2.5 py-1 text-xs font-medium',
                      settings.autoModeEnabled
                        ? 'bg-success-soft text-success'
                        : 'bg-warn-soft text-warn',
                    ]"
                  >
                    {{
                      settings.autoModeEnabled
                        ? t("autoModeOptionsStateOn")
                        : t("autoModeOptionsStateOff")
                    }}
                  </span>
                </div>
                <p class="mt-2 text-xs leading-relaxed text-muted">
                  {{ t("autoModeOptionsNote") }}
                </p>
              </div>

              <div class="rounded-2xl border border-line bg-surface">
                <div class="border-b border-line px-5 py-3">
                  <h3 class="text-sm font-semibold">{{ t("runModeTitle") }}</h3>
                </div>
                <div class="divide-y divide-line">
                  <label
                    class="flex cursor-pointer items-start justify-between gap-5 p-5"
                  >
                    <span class="min-w-0">
                      <span class="block text-sm font-medium">
                        {{ t("globalEnabled") }}
                      </span>
                      <span
                        class="mt-1 block text-xs leading-relaxed text-muted"
                      >
                        {{ t("settingGlobalDesc") }}
                      </span>
                    </span>
                    <input
                      v-model="settings.enabled"
                      class="pe-switch mt-0.5"
                      type="checkbox"
                      :disabled="saving"
                      @change="saveSettings"
                    />
                  </label>
                  <label
                    class="flex cursor-pointer items-start justify-between gap-5 p-5"
                  >
                    <span class="min-w-0">
                      <span class="block text-sm font-medium">
                        {{ t("autoRepair") }}
                      </span>
                      <span
                        class="mt-1 block text-xs leading-relaxed text-muted"
                      >
                        {{ t("settingAutoRepairDesc") }}
                      </span>
                    </span>
                    <input
                      v-model="settings.autoRepairEnabled"
                      class="pe-switch mt-0.5"
                      type="checkbox"
                      :disabled="saving"
                      @change="saveSettings"
                    />
                  </label>
                  <label
                    class="flex cursor-pointer items-start justify-between gap-5 p-5"
                  >
                    <span class="min-w-0">
                      <span class="block text-sm font-medium">
                        {{ t("manualRules") }}
                      </span>
                      <span
                        class="mt-1 block text-xs leading-relaxed text-muted"
                      >
                        {{ t("settingManualDesc") }}
                      </span>
                    </span>
                    <input
                      v-model="settings.manualRulesEnabled"
                      class="pe-switch mt-0.5"
                      type="checkbox"
                      :disabled="saving"
                      @change="saveSettings"
                    />
                  </label>
                  <div
                    class="flex flex-wrap items-center justify-between gap-4 p-5"
                  >
                    <div class="min-w-0">
                      <label
                        class="block text-sm font-medium"
                        for="language-select"
                      >
                        {{ t("language") }}
                      </label>
                      <p class="mt-1 text-xs leading-relaxed text-muted">
                        {{ t("settingLanguageDesc") }}
                      </p>
                    </div>
                    <div class="w-44 shrink-0">
                      <select
                        id="language-select"
                        v-model="settings.language"
                        class="pe-input"
                        :disabled="saving"
                        @change="saveSettings"
                      >
                        <option value="system">
                          {{ t("languageSystem") }}
                        </option>
                        <option value="en">{{ t("languageEnglish") }}</option>
                        <option value="zh-CN">
                          {{ t("languageChinese") }}
                        </option>
                      </select>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            <!-- Rules -->
            <section
              v-else-if="activeSection === 'rules'"
              class="space-y-4"
              aria-labelledby="rules-heading"
            >
              <div class="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 id="rules-heading" class="text-lg font-semibold">
                    {{ t("rulesTitle") }}
                  </h2>
                  <p class="mt-1 max-w-2xl text-sm leading-relaxed text-muted">
                    {{ t("rulesNote") }}
                  </p>
                </div>
                <button
                  class="rounded-xl border border-line-strong bg-surface px-3 py-2 text-sm font-medium transition-colors hover:bg-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                  type="button"
                  @click="resetBuiltinRules"
                >
                  {{
                    resetConfirm ? t("ruleResetConfirm") : t("ruleResetBuiltin")
                  }}
                </button>
              </div>

              <div
                v-if="overview"
                class="rounded-2xl border border-line bg-surface p-4 sm:p-5"
              >
                <div
                  class="grid gap-3 md:grid-cols-[minmax(0,1fr)_180px_180px]"
                >
                  <label class="block">
                    <span class="text-xs font-medium text-muted">
                      {{ t("filterSearchLabel") }}
                    </span>
                    <input
                      v-model="searchQuery"
                      class="pe-input mt-1"
                      type="search"
                      :placeholder="t('searchRulesPlaceholder')"
                    />
                  </label>
                  <label class="block">
                    <span class="text-xs font-medium text-muted">
                      {{ t("filterSiteLabel") }}
                    </span>
                    <input
                      v-model="siteFilter"
                      class="pe-input mt-1"
                      type="text"
                      :placeholder="t('filterBySitePlaceholder')"
                    />
                  </label>
                  <label class="block">
                    <span class="text-xs font-medium text-muted">
                      {{ t("sourceFilterLabel") }}
                    </span>
                    <select v-model="sourceFilter" class="pe-input mt-1">
                      <option value="all">{{ t("sourceAll") }}</option>
                      <option value="builtin">{{ t("sourceBuiltin") }}</option>
                      <option value="user">{{ t("sourceUser") }}</option>
                    </select>
                  </label>
                </div>
                <p class="mt-3 text-xs text-muted">
                  {{
                    tf("rulesCount", {
                      shown: filteredRules.length,
                      total: overview.rules.length,
                    })
                  }}
                </p>
              </div>

              <div
                v-if="overview && overview.diagnostics.length === 0"
                class="rounded-xl border border-line bg-success-soft px-4 py-3 text-xs text-success"
              >
                {{ t("ruleDiagnosticsOk") }}
              </div>
              <div
                v-else-if="overview"
                class="rounded-2xl border border-line bg-warn-soft p-4 text-sm"
              >
                <h3 class="font-medium text-warn">
                  {{ t("ruleDiagnosticsTitle") }}
                </h3>
                <p class="mt-1 text-xs leading-relaxed text-warn">
                  {{ t("ruleDiagnosticsProblem") }}
                </p>
                <details class="mt-2">
                  <summary
                    class="cursor-pointer text-xs font-medium text-warn focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                  >
                    {{ t("ruleDiagnosticsDetails") }}
                  </summary>
                  <ul
                    class="mt-2 space-y-1 break-all font-mono text-xs text-warn"
                  >
                    <li
                      v-for="(diagnostic, index) in overview.diagnostics"
                      :key="`${diagnostic.code}-${index}`"
                    >
                      {{ diagnosticLabel(diagnostic) }}
                    </li>
                  </ul>
                </details>
              </div>

              <p
                v-if="filteredRules.length === 0"
                class="rounded-2xl border border-dashed border-line-strong bg-surface p-6 text-center text-sm text-muted"
              >
                {{ t("noRules") }}
              </p>
              <ul v-else class="space-y-3">
                <li
                  v-for="rule in filteredRules"
                  :key="rule.id"
                  class="rounded-2xl border border-line bg-surface p-4 sm:p-5"
                >
                  <div class="flex flex-wrap items-start justify-between gap-3">
                    <div class="min-w-0">
                      <div class="flex flex-wrap items-center gap-2">
                        <h3 class="text-sm font-semibold">{{ rule.name }}</h3>
                        <span
                          class="rounded-full bg-paper px-2.5 py-0.5 text-[11px] font-medium text-muted"
                        >
                          {{
                            rule.source === "builtin"
                              ? t("sourceBuiltin")
                              : t("sourceUser")
                          }}
                        </span>
                        <span
                          class="rounded-full bg-paper px-2.5 py-0.5 text-[11px] text-muted"
                        >
                          {{ t("ruleRiskLabel") }}
                          {{ riskLabel(rule.riskLevel) }}
                        </span>
                      </div>
                      <p class="mt-1 break-all text-xs text-muted">
                        {{ rule.id }} · {{ t("ruleVersionLabel") }}
                        {{ rule.version }}
                      </p>
                    </div>
                    <label
                      class="flex cursor-pointer items-center gap-2 text-xs text-muted"
                    >
                      <span>{{ t("ruleEnabledLabel") }}</span>
                      <input
                        class="pe-switch"
                        type="checkbox"
                        :checked="rule.enabled"
                        @change="toggleRule(rule, $event)"
                      />
                    </label>
                  </div>

                  <dl
                    class="mt-4 grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[88px_minmax(0,1fr)]"
                  >
                    <dt class="text-xs text-muted sm:pt-0.5">
                      {{ t("ruleMatchesLabel") }}
                    </dt>
                    <dd class="break-all font-mono text-xs">
                      {{ formatMatches(rule) }}
                    </dd>
                    <dt class="text-xs text-muted sm:pt-0.5">
                      {{ t("ruleActionsLabel") }}
                    </dt>
                    <dd class="break-all font-mono text-xs">
                      {{ formatActions(rule) }}
                    </dd>
                    <template v-if="rule.source === 'user'">
                      <dt class="text-xs text-muted sm:pt-0.5">
                        {{ t("ruleUpdatedLabel") }}
                      </dt>
                      <dd class="text-xs">
                        {{ formatTimestamp(rule.updatedAt) }}
                      </dd>
                    </template>
                    <template v-if="lastResultText(rule.id)">
                      <dt class="text-xs text-muted sm:pt-0.5">
                        {{ t("ruleResultsTitle") }}
                      </dt>
                      <dd class="text-xs">{{ lastResultText(rule.id) }}</dd>
                    </template>
                  </dl>

                  <div
                    v-if="rule.source === 'user'"
                    class="mt-4 flex flex-wrap gap-2"
                  >
                    <button
                      class="rounded-xl border border-line-strong px-3 py-1.5 text-xs font-medium transition-colors hover:bg-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                      type="button"
                      @click="startEdit(rule)"
                    >
                      {{ t("ruleEdit") }}
                    </button>
                    <button
                      class="rounded-xl border border-danger/40 px-3 py-1.5 text-xs font-medium text-danger transition-colors hover:bg-danger-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                      type="button"
                      @click="deleteRule(rule)"
                    >
                      {{
                        deleteConfirmId === rule.id
                          ? t("ruleDeleteConfirm")
                          : t("ruleDelete")
                      }}
                    </button>
                  </div>

                  <div
                    v-if="editRuleId === rule.id"
                    class="mt-4 space-y-2 rounded-xl border border-line bg-paper p-3"
                  >
                    <label
                      class="block text-xs font-medium"
                      :for="`edit-${rule.id}`"
                    >
                      {{ t("ruleJsonLabel") }}
                    </label>
                    <textarea
                      :id="`edit-${rule.id}`"
                      v-model="editRuleText"
                      class="pe-input h-56 font-mono text-xs"
                      spellcheck="false"
                    />
                    <p class="text-xs text-muted">{{ t("ruleEditHint") }}</p>
                    <div class="flex gap-2">
                      <button
                        class="rounded-xl bg-brand px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                        type="button"
                        @click="saveEdit(rule)"
                      >
                        {{ t("ruleSave") }}
                      </button>
                      <button
                        class="rounded-xl border border-line-strong px-3 py-1.5 text-xs font-medium transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                        type="button"
                        @click="cancelEdit"
                      >
                        {{ t("ruleCancel") }}
                      </button>
                    </div>
                  </div>
                </li>
              </ul>
            </section>

            <!-- Transfer -->
            <section
              v-else-if="activeSection === 'transfer'"
              class="space-y-4"
              aria-labelledby="transfer-heading"
            >
              <div>
                <h2 id="transfer-heading" class="text-lg font-semibold">
                  {{ t("transferTitle") }}
                </h2>
                <p class="mt-1 max-w-2xl text-sm leading-relaxed text-muted">
                  {{ t("transferIntro") }}
                </p>
              </div>

              <div class="grid gap-4 xl:grid-cols-2">
                <div
                  class="space-y-3 rounded-2xl border border-line bg-surface p-5"
                >
                  <h3 class="text-sm font-semibold">{{ t("importTitle") }}</h3>
                  <p class="text-xs leading-relaxed text-muted">
                    {{ t("importHint") }}
                  </p>
                  <label
                    class="block text-xs font-medium"
                    for="import-rules-json"
                  >
                    {{ t("importJsonLabel") }}
                  </label>
                  <textarea
                    id="import-rules-json"
                    v-model="importText"
                    class="pe-input h-40 font-mono text-xs"
                    spellcheck="false"
                  />
                  <div class="flex flex-wrap gap-2">
                    <button
                      class="rounded-xl border border-line-strong px-3 py-2 text-sm font-medium transition-colors hover:bg-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                      type="button"
                      @click="validateImport"
                    >
                      {{ t("importValidate") }}
                    </button>
                    <button
                      class="rounded-xl bg-brand px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                      type="button"
                      :disabled="
                        !importPreview || importPreview.rules.length === 0
                      "
                      @click="confirmImport"
                    >
                      {{ t("importConfirm") }}
                    </button>
                  </div>
                  <p
                    v-if="importError"
                    class="text-sm text-danger"
                    role="alert"
                  >
                    {{ importError }}
                  </p>
                  <div
                    v-if="importPreview"
                    class="space-y-1.5 rounded-xl border border-line bg-paper p-3 text-sm"
                  >
                    <p>
                      {{
                        tf("importPreviewValid", {
                          count: importPreview.rules.length,
                        })
                      }}
                    </p>
                    <p v-if="importPreview.rejectedCount > 0" class="text-warn">
                      {{
                        tf("importPreviewInvalid", {
                          count: importPreview.rejectedCount,
                        })
                      }}
                    </p>
                    <p
                      v-if="importPreview.riskWarningCount > 0"
                      class="text-warn"
                    >
                      {{
                        tf("importPreviewRisk", {
                          count: importPreview.riskWarningCount,
                        })
                      }}
                    </p>
                    <details
                      v-if="importPreview.diagnostics.length > 0"
                      class="pt-1"
                    >
                      <summary
                        class="cursor-pointer text-xs font-medium text-danger focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                      >
                        {{ t("ruleDiagnosticsDetails") }}
                      </summary>
                      <ul
                        class="mt-2 space-y-1 break-all font-mono text-xs text-danger"
                      >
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

                <div
                  class="space-y-3 rounded-2xl border border-line bg-surface p-5"
                >
                  <h3 class="text-sm font-semibold">{{ t("exportTitle") }}</h3>
                  <p class="text-xs leading-relaxed text-muted">
                    {{ t("exportHint") }}
                  </p>
                  <button
                    class="rounded-xl border border-line-strong px-3 py-2 text-sm font-medium transition-colors hover:bg-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                    type="button"
                    @click="exportRules"
                  >
                    {{ t("exportAction") }}
                  </button>
                  <label
                    class="block text-xs font-medium"
                    for="export-rules-json"
                  >
                    {{ t("ruleJsonLabel") }}
                  </label>
                  <textarea
                    id="export-rules-json"
                    v-model="exportText"
                    class="pe-input h-40 font-mono text-xs"
                    readonly
                    spellcheck="false"
                  />
                </div>
              </div>
            </section>

            <!-- Logs -->
            <section
              v-else-if="activeSection === 'logs'"
              class="space-y-4"
              aria-labelledby="logs-heading"
            >
              <div>
                <h2 id="logs-heading" class="text-lg font-semibold">
                  {{ t("logsTitle") }}
                </h2>
                <p class="mt-1 max-w-2xl text-sm leading-relaxed text-muted">
                  {{ t("logsHint") }}
                </p>
              </div>

              <label
                class="flex cursor-pointer items-start justify-between gap-5 rounded-2xl border border-line bg-surface p-5"
              >
                <span class="min-w-0">
                  <span class="block text-sm font-medium">
                    {{ t("logsEnabled") }}
                  </span>
                  <span class="mt-1 block text-xs leading-relaxed text-muted">
                    {{ t("logsHint") }}
                  </span>
                </span>
                <input
                  v-model="settings.executionLogsEnabled"
                  class="pe-switch mt-0.5"
                  type="checkbox"
                  :disabled="saving"
                  @change="saveSettings"
                />
              </label>

              <div class="rounded-2xl border border-line bg-surface p-4 sm:p-5">
                <p v-if="logs.length === 0" class="text-sm text-muted">
                  {{ t("logsEmpty") }}
                </p>
                <ul
                  v-else
                  class="max-h-96 space-y-1 overflow-auto rounded-xl border border-line bg-paper p-3 font-mono text-xs"
                >
                  <li
                    v-for="(entry, index) in reversedLogs"
                    :key="`${entry.timestamp}-${index}`"
                    class="break-all py-1"
                  >
                    {{ new Date(entry.timestamp).toLocaleString() }} ·
                    {{ entry.host }} · {{ entry.ruleId ?? "—" }}/{{
                      entry.actionId ?? "—"
                    }}
                    · {{ logStatusLabel(entry) }} ·
                    {{ translateResultCode(language(), entry.code) }}
                  </li>
                </ul>
                <button
                  class="mt-4 rounded-xl border border-line-strong px-3 py-2 text-sm font-medium transition-colors hover:bg-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                  type="button"
                  @click="clearLogs"
                >
                  {{
                    logsClearConfirm ? t("logsClearConfirm") : t("logsClear")
                  }}
                </button>
              </div>
            </section>

            <!-- About & data -->
            <section v-else class="space-y-4" aria-labelledby="about-heading">
              <div>
                <h2 id="about-heading" class="text-lg font-semibold">
                  {{ t("rulesVersionTitle") }}
                </h2>
              </div>

              <div
                v-if="appInfo"
                class="rounded-2xl border border-line bg-surface p-5"
              >
                <dl
                  class="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[200px_minmax(0,1fr)]"
                >
                  <dt class="text-muted">{{ t("appVersionLabel") }}</dt>
                  <dd>{{ appInfo.appVersion }}</dd>
                  <dt class="text-muted">{{ t("storageSchemaLabel") }}</dt>
                  <dd>{{ appInfo.storageSchemaVersion }}</dd>
                  <dt class="text-muted">{{ t("ruleSchemaLabel") }}</dt>
                  <dd>{{ appInfo.ruleSchemaVersion }}</dd>
                  <dt class="text-muted">{{ t("builtinRuleCountLabel") }}</dt>
                  <dd>{{ appInfo.builtinRuleCount }}</dd>
                  <dt class="text-muted">{{ t("updateCheckLabel") }}</dt>
                  <dd class="text-warn">{{ t("updateStatusDisabled") }}</dd>
                </dl>
              </div>

              <div class="rounded-2xl border border-line bg-surface p-5">
                <h3 class="text-sm font-semibold">{{ t("privacyTitle") }}</h3>
                <p class="mt-2 text-sm leading-relaxed text-muted">
                  {{ t("privacyNote") }}
                </p>
                <div
                  class="mt-4 rounded-xl border border-danger/40 bg-danger-soft p-4"
                >
                  <p class="text-sm font-medium text-danger">
                    {{ t("clearAllData") }}
                  </p>
                  <p class="mt-1 text-xs leading-relaxed text-muted">
                    {{ t("clearAllHint") }}
                  </p>
                  <button
                    class="mt-3 rounded-xl border border-danger/50 bg-surface px-3 py-2 text-sm font-medium text-danger transition-colors hover:bg-danger-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                    type="button"
                    @click="clearAllData"
                  >
                    {{
                      clearAllConfirm ? t("clearAllConfirm") : t("clearAllData")
                    }}
                  </button>
                </div>
              </div>
            </section>
          </div>
        </div>
      </template>
    </div>
  </main>
</template>
