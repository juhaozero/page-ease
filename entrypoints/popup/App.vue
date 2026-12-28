<script setup lang="ts">
import { computed, onMounted, ref } from "vue";

import {
  containsAutoRunPermission,
  hasDeclaredAutoRunOrigins,
  removeAutoRunPermission,
  requestAutoRunPermission,
} from "../../src/platform/browser/auto-run-permissions";
import {
  openExtensionOptions,
  sendExtensionRequest,
} from "../../src/platform/browser/extension-client";
import {
  translate,
  translateError,
  translateFormat,
  translateResultCode,
  type MessageKey,
} from "../../src/shared/i18n/messages";
import type {
  ExtensionErrorCode,
  PopupState,
} from "../../src/shared/messages/extension-messages";
import type {
  RuntimeCandidateSummary,
  RuntimeSummary,
} from "../../src/shared/messages/runtime-messages";
import {
  DEFAULT_SETTINGS,
  isSiteEnabled,
  type SiteFeatures,
} from "../../src/shared/settings/settings";

type Banner = {
  kind: "error" | "success";
  key?: MessageKey;
  text?: string;
};

const state = ref<PopupState | null>(null);
const summary = ref<RuntimeSummary | null>(null);
const loading = ref(true);
const siteSaving = ref(false);
const connecting = ref(false);
const startingPicker = ref(false);
const undoing = ref(false);
const applyingCandidateId = ref<string | null>(null);
const autoModeBusy = ref(false);
const autoPermissionGranted = ref(false);
const banner = ref<Banner | null>(null);

const language = () =>
  state.value?.settings.language ?? DEFAULT_SETTINGS.language;
const t = (key: MessageKey) => translate(language(), key);
const tf = (key: MessageKey, values: Record<string, string | number>) =>
  translateFormat(language(), key, values);

const featureControls = [
  { key: "restoreSelection", label: "restoreSelection" },
  { key: "restoreCopy", label: "restoreCopy" },
  { key: "restoreContextMenu", label: "restoreContextMenu" },
  { key: "cleanupOverlays", label: "cleanupOverlays" },
] as const satisfies readonly {
  key: keyof SiteFeatures;
  label: MessageKey;
}[];

const enabledFeatureCount = computed(() => {
  const features = state.value?.sitePreferences?.features;
  if (!features) return 0;
  return featureControls.filter((feature) => features[feature.key]).length;
});

const signalLabelKeys: Record<string, MessageKey> = {
  FIXED_POSITION: "signalFixedPosition",
  STICKY_POSITION: "signalStickyPosition",
  DIALOG_ROLE: "signalDialogRole",
  TOP_LAYER: "signalTopLayer",
  HIGH_Z_INDEX: "signalHighZIndex",
  SCROLL_LOCKED: "signalScrollLocked",
  LARGE_VIEWPORT_COVERAGE: "signalLargeCoverage",
  MEDIUM_VIEWPORT_COVERAGE: "signalMediumCoverage",
  SENSITIVE_DESCENDANTS: "signalSensitiveDescendants",
  KEYWORD_HINT: "signalKeywordHint",
};

onMounted(async () => {
  await loadState();
  if (state.value?.tab.status === "available") {
    await refreshAutoPermission();
    await activateRuntime({ silent: true });
  }
});

function setBannerErrorCode(code: ExtensionErrorCode) {
  banner.value = {
    kind: "error",
    text: translateError(language(), code),
  };
}

function showBannerKey(kind: Banner["kind"], key: MessageKey) {
  banner.value = { kind, key };
}

function showBannerText(kind: Banner["kind"], text: string) {
  banner.value = { kind, text };
}

function siteEnabledChecked(): boolean {
  const value = state.value;
  if (!value?.sitePreferences) return false;
  return isSiteEnabled(value.settings, value.sitePreferences);
}

function autoModeActive(): boolean {
  return (
    state.value?.settings.autoModeEnabled === true &&
    autoPermissionGranted.value
  );
}

function autoModeNeedsPermission(): boolean {
  return (
    state.value?.settings.autoModeEnabled === true &&
    !autoPermissionGranted.value
  );
}

async function refreshAutoPermission() {
  autoPermissionGranted.value = await containsAutoRunPermission();
}

async function loadState() {
  loading.value = true;
  const response = await sendExtensionRequest({ type: "GET_POPUP_STATE" });
  if (response.ok) {
    state.value = response.data;
  } else {
    setBannerErrorCode(response.error.code);
  }
  loading.value = false;
}

async function refreshSummary() {
  const response = await sendExtensionRequest({ type: "GET_RULE_SUMMARY" });
  if (response.ok) summary.value = response.data;
}

async function activateRuntime(options?: { silent?: boolean }) {
  connecting.value = true;
  if (!options?.silent) banner.value = null;
  const response = await sendExtensionRequest({
    type: "ACTIVATE_CURRENT_PAGE",
  });
  if (response.ok) {
    summary.value = response.data.summary;
  } else if (!options?.silent) {
    setBannerErrorCode(response.error.code);
    summary.value = null;
  }
  connecting.value = false;
}

async function toggleAutoMode() {
  if (autoModeBusy.value) return;
  const wanted = !autoModeActive();
  autoModeBusy.value = true;
  banner.value = null;

  if (wanted) {
    if (!hasDeclaredAutoRunOrigins()) {
      showBannerText("error", t("autoModePermissionManifestMissing"));
      autoModeBusy.value = false;
      return;
    }

    const requestResult = await requestAutoRunPermission();
    await refreshAutoPermission();
    if (!autoPermissionGranted.value) {
      showBannerText(
        "error",
        requestResult.error
          ? tf("autoModePermissionError", { detail: requestResult.error })
          : t("autoModePermissionDenied"),
      );
      autoModeBusy.value = false;
      return;
    }

    const response = await sendExtensionRequest({
      type: "UPDATE_SETTINGS",
      patch: {
        autoModeEnabled: true,
        enabled: true,
        autoRepairEnabled: true,
      },
    });
    if (response.ok && state.value) {
      state.value.settings = response.data;
      showBannerKey("success", "autoModeEnabled");
      await activateRuntime({ silent: true });
    } else if (!response.ok) {
      setBannerErrorCode(response.error.code);
    }
  } else {
    const removed = await removeAutoRunPermission();
    await refreshAutoPermission();
    const response = await sendExtensionRequest({
      type: "UPDATE_SETTINGS",
      patch: { autoModeEnabled: false },
    });
    if (response.ok && state.value) {
      state.value.settings = response.data;
      if (removed || !autoPermissionGranted.value) {
        showBannerKey("success", "autoModeDisabled");
      } else {
        showBannerText("error", t("autoModePermissionRemoveFailed"));
      }
      await activateRuntime({ silent: true });
    } else if (!response.ok) {
      setBannerErrorCode(response.error.code);
    }
  }

  autoModeBusy.value = false;
}

async function updateSite(
  event: { currentTarget: unknown },
  feature?: keyof SiteFeatures,
) {
  const control = event.currentTarget;
  if (
    !control ||
    typeof control !== "object" ||
    !("checked" in control) ||
    typeof control.checked !== "boolean" ||
    !state.value?.sitePreferences
  ) {
    return;
  }

  const update = feature
    ? { features: { [feature]: control.checked } }
    : { enabled: control.checked };
  siteSaving.value = true;
  banner.value = null;
  const response = await sendExtensionRequest({
    type: "UPDATE_SITE_PREFERENCES",
    patch: update,
  });
  if (response.ok) {
    state.value.sitePreferences = response.data;
    showBannerKey("success", "saved");
    await refreshSummary();
  } else {
    setBannerErrorCode(response.error.code);
  }
  siteSaving.value = false;
}

async function startPicker() {
  startingPicker.value = true;
  banner.value = null;
  const response = await sendExtensionRequest({
    type: "START_ELEMENT_PICKER",
  });
  if (response.ok) showBannerKey("success", "pickerStarted");
  else setBannerErrorCode(response.error.code);
  startingPicker.value = false;
}

async function undoLast() {
  undoing.value = true;
  banner.value = null;
  const response = await sendExtensionRequest({ type: "UNDO_LAST_ACTION" });
  if (response.ok) {
    if (response.data.status === "undone") {
      showBannerKey("success", "undoDone");
    } else if (response.data.status === "nothing-to-undo") {
      showBannerKey("success", "undoNothing");
    } else {
      showBannerKey("error", "undoFailed");
    }
    await refreshSummary();
  } else {
    setBannerErrorCode(response.error.code);
  }
  undoing.value = false;
}

async function applyCandidate(candidate: RuntimeCandidateSummary) {
  if (applyingCandidateId.value) return;
  applyingCandidateId.value = candidate.id;
  banner.value = null;
  const response = await sendExtensionRequest({
    type: "APPLY_PAGE_CANDIDATE",
    candidateId: candidate.id,
  });
  if (response.ok) {
    summary.value = response.data.summary;
    if (response.data.status === "applied") {
      showBannerKey("success", "candidateHideDone");
    } else if (
      response.data.code === "CANDIDATE_NOT_FOUND" ||
      response.data.code === "CANDIDATE_STALE"
    ) {
      showBannerKey("error", "candidateAlreadyGone");
    } else if (response.data.status === "failed") {
      showBannerKey("error", "candidateHideFailed");
    } else {
      showBannerKey("error", "candidateSkipped");
    }
  } else {
    setBannerErrorCode(response.error.code);
  }
  applyingCandidateId.value = null;
}

function statusLabel(status: string): string {
  if (status === "applied") return t("statusApplied");
  if (status === "skipped") return t("statusSkipped");
  return t("statusFailed");
}

function candidateKindLabel(kind: RuntimeCandidateSummary["kind"]): string {
  if (kind === "blocking-overlay") return t("candidateKindBlockingOverlay");
  if (kind === "floating-component") {
    return t("candidateKindFloatingComponent");
  }
  return t("candidateKindDialogPrompt");
}

function candidateConfidenceLabel(
  confidence: RuntimeCandidateSummary["confidence"],
): string {
  return confidence === "high"
    ? t("candidateConfidenceHigh")
    : t("candidateConfidenceMedium");
}

function signalLabel(signal: string): string {
  const key = signalLabelKeys[signal];
  return key ? t(key) : signal;
}

function resultSourceLabel(result: {
  ruleId?: string;
  actionId?: string;
}): string {
  if (result.actionId?.startsWith("detector-")) {
    return t("resultSourceDetector");
  }
  if (result.ruleId) return t("resultSourceRule");
  return t("resultSourceManual");
}

function bannerText(current: Banner): string {
  if (current.text) return current.text;
  if (current.key) return t(current.key);
  return "";
}
</script>

<template>
  <main class="w-[380px] space-y-3 bg-paper p-4 text-ink">
    <header class="flex items-center justify-between gap-3">
      <h1 class="text-[17px] font-semibold tracking-tight">PageEase</h1>
      <button
        class="rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        type="button"
        @click="openExtensionOptions"
      >
        {{ t("options") }}
      </button>
    </header>

    <p
      v-if="loading"
      class="rounded-2xl border border-line bg-surface p-4 text-sm text-muted"
      role="status"
    >
      {{ t("loading") }}
    </p>

    <template v-else-if="state">
      <div
        v-if="banner"
        :class="[
          'rounded-xl border px-3 py-2.5 text-xs leading-relaxed',
          banner.kind === 'error'
            ? 'border-danger/40 bg-danger-soft text-danger'
            : 'border-brand/40 bg-success-soft text-success',
        ]"
        :role="banner.kind === 'error' ? 'alert' : 'status'"
      >
        {{ bannerText(banner) }}
      </div>

      <section
        v-if="autoModeActive()"
        class="rounded-2xl border border-line bg-surface p-4"
        aria-labelledby="auto-mode-title"
      >
        <div class="flex items-center justify-between gap-3">
          <h2
            id="auto-mode-title"
            class="flex items-center gap-2 text-sm font-semibold"
          >
            <span
              class="size-2 rounded-full bg-brand"
              aria-hidden="true"
            ></span>
            {{ t("autoModeActiveTitle") }}
          </h2>
          <button
            class="shrink-0 rounded-full border border-line px-3 py-1 text-xs font-medium text-muted transition-colors hover:border-line-strong hover:text-ink disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            type="button"
            :disabled="autoModeBusy"
            @click="toggleAutoMode"
          >
            {{ autoModeBusy ? t("autoModeDisabling") : t("autoModeDisable") }}
          </button>
        </div>
        <p class="mt-2 text-xs leading-relaxed text-muted">
          {{ t("autoModeActiveCopy") }}
        </p>
      </section>

      <section
        v-else
        class="rounded-2xl border border-line bg-brand-soft p-4"
        aria-labelledby="auto-mode-title"
      >
        <h2 id="auto-mode-title" class="text-sm font-semibold text-ink">
          {{ t("autoMode") }}
        </h2>
        <p class="mt-1.5 text-xs leading-relaxed text-muted">
          {{
            autoModeNeedsPermission()
              ? t("autoModePermissionMissing")
              : t("autoModeCardOffCopy")
          }}
        </p>
        <button
          class="mt-3 w-full rounded-xl bg-brand px-3 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          type="button"
          :disabled="autoModeBusy"
          @click="toggleAutoMode"
        >
          {{
            autoModeBusy
              ? t("autoModeEnabling")
              : autoModeNeedsPermission()
                ? t("autoModeReauthorize")
                : t("autoModeEnable")
          }}
        </button>
        <p class="mt-2 text-[11px] leading-relaxed text-muted">
          {{ t("autoModeOffHint") }}
        </p>
      </section>

      <section class="rounded-2xl border border-line bg-surface p-4">
        <h2 class="text-xs font-medium text-muted">{{ t("currentSite") }}</h2>

        <p
          v-if="state.tab.status === 'unavailable'"
          class="mt-2 rounded-xl bg-warn-soft px-3 py-2.5 text-sm text-warn"
          role="status"
        >
          {{
            state.tab.reason === "no-active-tab"
              ? t("noActiveTab")
              : t("unsupportedPage")
          }}
        </p>

        <template v-else>
          <div class="mt-1 flex items-start justify-between gap-3">
            <p class="break-all text-base font-semibold">
              {{ state.tab.hostname }}
            </p>
            <span
              :class="[
                'shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium',
                siteEnabledChecked()
                  ? 'bg-success-soft text-success'
                  : 'bg-warn-soft text-warn',
              ]"
            >
              {{
                siteEnabledChecked()
                  ? t("siteStatusEnabled")
                  : t("siteStatusPaused")
              }}
            </span>
          </div>

          <div
            class="mt-4 flex items-start justify-between gap-4 rounded-xl bg-paper p-3"
          >
            <div>
              <label class="text-sm font-medium" for="site-enabled-toggle">
                {{ t("siteEnabled") }}
              </label>
              <p class="mt-1 text-xs leading-relaxed text-muted">
                {{
                  state.settings.autoModeEnabled
                    ? t("siteAutoModeNote")
                    : t("siteManualHint")
                }}
              </p>
            </div>
            <input
              id="site-enabled-toggle"
              class="pe-switch"
              type="checkbox"
              :checked="siteEnabledChecked()"
              :disabled="siteSaving"
              @change="updateSite($event)"
            />
          </div>

          <button
            class="mt-4 w-full rounded-xl bg-brand px-3 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            type="button"
            :disabled="startingPicker"
            @click="startPicker"
          >
            {{ startingPicker ? t("startingPicker") : t("pickElement") }}
          </button>
          <p class="mt-2 text-xs leading-relaxed text-muted">
            {{ t("pickElementHint") }}
          </p>

          <div class="mt-3 grid grid-cols-2 gap-2">
            <button
              class="rounded-xl border border-line-strong bg-surface px-3 py-2 text-sm font-medium transition-colors hover:bg-paper disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              type="button"
              :disabled="connecting"
              @click="activateRuntime()"
            >
              {{ connecting ? t("activatingRuntime") : t("activateRuntime") }}
            </button>
            <button
              class="rounded-xl border border-line-strong bg-surface px-3 py-2 text-sm font-medium transition-colors hover:bg-paper disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              type="button"
              :disabled="undoing || !summary?.undoAvailable"
              @click="undoLast"
            >
              {{ undoing ? t("undoingAction") : t("undoLastAction") }}
            </button>
          </div>

          <details class="group mt-4 rounded-xl border border-line bg-paper">
            <summary
              class="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              <span>{{ t("moreSiteSettings") }}</span>
              <span class="text-xs font-normal text-muted">
                {{
                  tf("moreSiteSettingsCount", {
                    enabled: enabledFeatureCount,
                    total: featureControls.length,
                  })
                }}
              </span>
            </summary>
            <div class="space-y-3 border-t border-line px-3 pb-3 pt-3">
              <p class="text-xs leading-relaxed text-muted">
                {{ t("moreSiteSettingsHint") }}
              </p>
              <label
                v-for="feature in featureControls"
                :key="feature.key"
                class="flex items-center justify-between gap-3 text-sm"
              >
                <span>{{ t(feature.label) }}</span>
                <input
                  class="pe-switch"
                  type="checkbox"
                  :checked="
                    state.sitePreferences?.features[feature.key] ?? false
                  "
                  :disabled="siteSaving"
                  @change="updateSite($event, feature.key)"
                />
              </label>
            </div>
          </details>
        </template>
      </section>

      <section
        v-if="state.tab.status === 'available' && summary?.connected"
        class="rounded-2xl border border-line bg-surface p-4"
      >
        <div class="flex items-center justify-between gap-3">
          <h2 class="text-sm font-semibold">{{ t("candidatesTitle") }}</h2>
          <span
            v-if="summary.candidates.length > 0"
            class="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand"
          >
            {{ summary.candidates.length }}
          </span>
        </div>

        <p
          v-if="summary.candidates.length === 0"
          class="mt-2 text-xs leading-relaxed text-muted"
        >
          {{ t("candidatesNone") }}
        </p>
        <ul v-else class="mt-3 space-y-2">
          <li
            v-for="candidate in summary.candidates"
            :key="candidate.id"
            class="rounded-xl border border-line bg-paper p-3"
          >
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0 space-y-1">
                <p class="text-sm font-medium text-ink">
                  {{ candidateKindLabel(candidate.kind) }}
                </p>
                <p
                  class="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted"
                >
                  <span
                    :class="[
                      'rounded-full px-2 py-0.5 font-medium',
                      candidate.confidence === 'high'
                        ? 'bg-success-soft text-success'
                        : 'bg-warn-soft text-warn',
                    ]"
                  >
                    {{ candidateConfidenceLabel(candidate.confidence) }}
                  </span>
                  <span>
                    {{ t("candidateCoverage") }}
                    {{ Math.round(candidate.areaRatio * 100) }}%
                  </span>
                </p>
              </div>
              <button
                class="shrink-0 rounded-lg border border-line-strong bg-surface px-2.5 py-1.5 text-xs font-medium transition-colors hover:bg-brand-soft disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                type="button"
                :disabled="applyingCandidateId !== null"
                @click="applyCandidate(candidate)"
              >
                {{
                  applyingCandidateId === candidate.id
                    ? t("candidateApplying")
                    : t("candidateHide")
                }}
              </button>
            </div>
            <details class="mt-2">
              <summary
                class="cursor-pointer text-[11px] font-medium text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                {{ t("candidateDetails") }}
              </summary>
              <p class="mt-1 break-all font-mono text-[11px] text-muted">
                {{ candidate.selector }}
              </p>
              <div class="mt-2 flex flex-wrap gap-1">
                <span
                  v-for="signal in candidate.signals"
                  :key="signal"
                  class="rounded-md border border-line bg-surface px-1.5 py-0.5 text-[10px] text-muted"
                >
                  {{ signalLabel(signal) }}
                </span>
              </div>
            </details>
          </li>
        </ul>
        <p class="mt-3 text-[11px] leading-relaxed text-muted">
          {{ t("candidatesHint") }}
        </p>
      </section>

      <section
        v-if="state.tab.status === 'available' && summary?.connected"
        class="rounded-2xl border border-line bg-surface p-4"
      >
        <div class="flex items-center justify-between gap-3">
          <h2 class="text-sm font-semibold">{{ t("appliedRules") }}</h2>
          <span class="text-xs text-muted">
            {{ summary.appliedRuleIds.length }}
          </span>
        </div>
        <p
          v-if="summary.appliedRuleIds.length === 0"
          class="mt-2 text-xs leading-relaxed text-muted"
        >
          {{ t("noAppliedRules") }}
        </p>
        <template v-if="summary.results.length > 0">
          <h3 class="mt-3 text-xs font-medium text-muted">
            {{ t("ruleResultsTitle") }}
          </h3>
          <ul class="mt-1.5 space-y-1 text-xs text-ink">
            <li
              v-for="(result, index) in summary.results.slice(-5).reverse()"
              :key="`${result.ruleId ?? 'manual'}-${result.actionId ?? index}-${index}`"
            >
              <span class="font-medium">{{ resultSourceLabel(result) }}</span>
              · {{ statusLabel(result.status) }} ·
              {{ translateResultCode(language(), result.code) }}
            </li>
          </ul>
        </template>
      </section>

      <p
        v-else-if="state.tab.status === 'available' && connecting"
        class="rounded-2xl border border-line bg-surface p-4 text-xs text-muted"
        role="status"
      >
        {{ t("activatingRuntime") }}
      </p>
    </template>
  </main>
</template>
