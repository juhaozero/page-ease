<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";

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
  buildCandidateItems,
  countMoreCandidateItems,
  getVisibleCandidateItems,
  type CandidateListItem,
  type HiddenCandidateView,
} from "../../src/shared/popup/candidate-list";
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
  type SitePreferences,
} from "../../src/shared/settings/settings";

type Banner = {
  kind: "error" | "success";
  key?: MessageKey;
  text?: string;
};

type SitePreferenceKey = "enabled" | keyof SiteFeatures;

type PendingSiteChange = {
  id: number;
  key: SitePreferenceKey;
  value: boolean;
};

const state = ref<PopupState | null>(null);
const summary = ref<RuntimeSummary | null>(null);
const loading = ref(true);
const persistedSitePreferences = ref<SitePreferences | null>(null);
const connecting = ref(false);
const startingPicker = ref(false);
const undoing = ref(false);
const applyingCandidateId = ref<string | null>(null);
const highlightedCandidateId = ref<string | null>(null);
const pinnedHighlightedCandidateId = ref<string | null>(null);
const hiddenCandidate = ref<HiddenCandidateView | null>(null);
const listCollapsed = ref(false);
const showAllCandidates = ref(false);
const moreOpen = ref(false);
const autoModeBusy = ref(false);
const autoPermissionGranted = ref(false);
const banner = ref<Banner | null>(null);
const savedFlash = ref<"site" | "features" | null>(null);
let savedFlashTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
let pendingSiteChanges: PendingSiteChange[] = [];
let nextSiteChangeId = 1;
let siteUpdateChain: Promise<void> = Promise.resolve();

const language = () =>
  state.value?.settings.language ?? DEFAULT_SETTINGS.language;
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

watch(() => state.value?.settings.language, applyDocumentLanguage, {
  immediate: true,
});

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

const candidateItems = computed(() =>
  buildCandidateItems(summary.value?.candidates ?? [], hiddenCandidate.value),
);
const hasCandidateItems = computed(() => candidateItems.value.length > 0);
const visibleCandidateItems = computed(() =>
  getVisibleCandidateItems(candidateItems.value, showAllCandidates.value),
);
const moreCandidatesCount = computed(() =>
  countMoreCandidateItems(candidateItems.value.length),
);
const isCandidatesEmpty = computed(
  () => summary.value?.connected === true && candidateItems.value.length === 0,
);
const candidatesSectionTitle = computed(() => {
  const remaining = summary.value?.candidates.length ?? 0;
  if (hiddenCandidate.value) {
    return remaining > 0
      ? tf("candidatesRemainingTitle", { count: remaining })
      : t("candidatesHiddenTitle");
  }
  return tf("candidatesFoundTitle", { count: remaining });
});

onMounted(async () => {
  globalThis.addEventListener("pagehide", clearHighlightOnClose);
  await loadState();
  if (state.value?.tab.status === "available") {
    await activateRuntime({ silent: true });
  }
});

onBeforeUnmount(() => {
  globalThis.removeEventListener("pagehide", clearHighlightOnClose);
  clearSavedFlash();
  clearHighlightOnClose();
});

function flashSaved(target: "site" | "features") {
  savedFlash.value = target;
  if (savedFlashTimer !== null) globalThis.clearTimeout(savedFlashTimer);
  savedFlashTimer = globalThis.setTimeout(() => {
    savedFlashTimer = null;
    savedFlash.value = null;
  }, 1600);
}

function clearSavedFlash() {
  if (savedFlashTimer !== null) {
    globalThis.clearTimeout(savedFlashTimer);
    savedFlashTimer = null;
  }
  savedFlash.value = null;
}

function resetHiddenCandidate() {
  hiddenCandidate.value = null;
  showAllCandidates.value = false;
}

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
    // Resolve permission before revealing the body so the auto-mode card
    // does not flash and then disappear, including on unsupported tabs.
    await refreshAutoPermission();
    state.value = response.data;
    persistedSitePreferences.value = response.data.sitePreferences
      ? cloneSitePreferences(response.data.sitePreferences)
      : null;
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
  clearHighlightOnClose();
  connecting.value = true;
  if (!options?.silent) banner.value = null;
  const response = await sendExtensionRequest({
    type: "ACTIVATE_CURRENT_PAGE",
  });
  if (response.ok) {
    summary.value = response.data.summary;
    resetHiddenCandidate();
  } else if (!options?.silent) {
    setBannerErrorCode(response.error.code);
    summary.value = null;
    resetHiddenCandidate();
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

function cloneSitePreferences(preferences: SitePreferences): SitePreferences {
  return {
    hostname: preferences.hostname,
    enabled: preferences.enabled,
    configured: preferences.configured,
    features: { ...preferences.features },
  };
}

function applySitePreference(
  preferences: SitePreferences,
  key: SitePreferenceKey,
  value: boolean,
) {
  if (key === "enabled") {
    preferences.enabled = value;
    preferences.configured = true;
    return;
  }
  preferences.features[key] = value;
}

function mergePendingSitePreferences(base: SitePreferences): SitePreferences {
  const merged = cloneSitePreferences(base);
  for (const change of pendingSiteChanges) {
    applySitePreference(merged, change.key, change.value);
  }
  return merged;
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

  const checkbox = control as { checked: boolean };
  const key: SitePreferenceKey = feature ?? "enabled";
  const nextChecked = checkbox.checked;
  const change: PendingSiteChange = {
    id: nextSiteChangeId++,
    key,
    value: nextChecked,
  };
  const update = feature
    ? { features: { [feature]: nextChecked } }
    : { enabled: nextChecked };

  // Apply optimistically and queue saves so rapid toggles never race in
  // storage and unrelated switches stay visually stable.
  pendingSiteChanges = [...pendingSiteChanges, change];
  applySitePreference(state.value.sitePreferences, key, nextChecked);
  banner.value = null;

  const run = async () => {
    const response = await sendExtensionRequest({
      type: "UPDATE_SITE_PREFERENCES",
      patch: update,
    });
    pendingSiteChanges = pendingSiteChanges.filter(
      (entry) => entry.id !== change.id,
    );
    if (response.ok) {
      persistedSitePreferences.value = cloneSitePreferences(response.data);
      if (state.value) {
        state.value.sitePreferences = mergePendingSitePreferences(
          response.data,
        );
      }
      clearCandidateHighlight();
      resetHiddenCandidate();
      flashSaved(feature ? "features" : "site");
      if (pendingSiteChanges.length === 0) void refreshSummary();
    } else {
      const fallback =
        persistedSitePreferences.value ?? state.value?.sitePreferences ?? null;
      const base = fallback ? cloneSitePreferences(fallback) : null;
      if (base && state.value) {
        state.value.sitePreferences = mergePendingSitePreferences(base);
      }
      setBannerErrorCode(response.error.code);
    }
  };

  const next = siteUpdateChain.then(run, run);
  siteUpdateChain = next.catch(() => undefined);
  await next;
}

async function startPicker() {
  startingPicker.value = true;
  banner.value = null;
  clearCandidateHighlight();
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
    clearCandidateHighlight();
    if (response.data.status === "undone") {
      showBannerKey("success", "undoDone");
    } else if (response.data.status === "nothing-to-undo") {
      showBannerKey("success", "undoNothing");
    } else {
      showBannerKey("error", "undoFailed");
    }
    if (response.data.status !== "undo-failed") resetHiddenCandidate();
    await refreshSummary();
  } else {
    setBannerErrorCode(response.error.code);
  }
  undoing.value = false;
}

let highlightQueue: Promise<unknown> = Promise.resolve();

function queueCandidateHighlight(
  candidateId: string | null,
  persistent = false,
) {
  const run = () =>
    sendExtensionRequest({
      type: "HIGHLIGHT_PAGE_CANDIDATE",
      candidateId,
      ...(persistent ? { persistent: true } : {}),
    });
  const result = highlightQueue.then(run, run);
  highlightQueue = result.catch(() => undefined);
  return result;
}

function clearCandidateHighlight() {
  const hadHighlight =
    pinnedHighlightedCandidateId.value !== null ||
    highlightedCandidateId.value !== null;
  pinnedHighlightedCandidateId.value = null;
  if (!hadHighlight) return;
  highlightedCandidateId.value = null;
  void queueCandidateHighlight(null);
}

function clearHighlightOnClose() {
  clearCandidateHighlight();
}

async function showCandidateOnPage(
  candidate: RuntimeCandidateSummary,
  options?: { persist?: boolean },
) {
  const persist = options?.persist === true;
  if (persist) pinnedHighlightedCandidateId.value = candidate.id;
  if (highlightedCandidateId.value === candidate.id && !persist) return;

  highlightedCandidateId.value = candidate.id;
  const response = await queueCandidateHighlight(candidate.id, persist);
  if (highlightedCandidateId.value !== candidate.id) return;

  if (!response.ok || response.data.status === "not-found") {
    highlightedCandidateId.value = null;
    if (pinnedHighlightedCandidateId.value === candidate.id) {
      pinnedHighlightedCandidateId.value = null;
    }
  }
}

async function restorePinnedCandidate(pinnedId: string) {
  const response = await queueCandidateHighlight(pinnedId, true);
  if (highlightedCandidateId.value !== pinnedId) return;

  if (!response.ok || response.data.status === "not-found") {
    highlightedCandidateId.value = null;
    if (pinnedHighlightedCandidateId.value === pinnedId) {
      pinnedHighlightedCandidateId.value = null;
    }
  }
}

function previewCandidate(candidate: RuntimeCandidateSummary) {
  if (pinnedHighlightedCandidateId.value === candidate.id) return;
  void showCandidateOnPage(candidate);
}

function viewCandidateOnPage(candidate: RuntimeCandidateSummary) {
  if (pinnedHighlightedCandidateId.value === candidate.id) {
    clearCandidateHighlight();
    return;
  }
  void showCandidateOnPage(candidate, { persist: true });
}

function leaveCandidate(candidate: RuntimeCandidateSummary) {
  if (highlightedCandidateId.value !== candidate.id) return;
  if (pinnedHighlightedCandidateId.value === candidate.id) return;

  const pinned = pinnedHighlightedCandidateId.value;
  if (pinned && pinned !== candidate.id) {
    highlightedCandidateId.value = pinned;
    void restorePinnedCandidate(pinned);
    return;
  }

  highlightedCandidateId.value = null;
  void queueCandidateHighlight(null);
}

function onCandidateFocusOut(
  event: { currentTarget: unknown; relatedTarget: unknown },
  candidate: RuntimeCandidateSummary,
) {
  const current = event.currentTarget;
  const next = event.relatedTarget;
  if (
    isContainingNode(current) &&
    isContainingNode(next) &&
    current.contains(next)
  ) {
    return;
  }
  leaveCandidate(candidate);
}

function previewItem(item: CandidateListItem) {
  if (item.type === "candidate") previewCandidate(item.candidate);
}

function leaveItem(item: CandidateListItem) {
  if (item.type === "candidate") leaveCandidate(item.candidate);
}

function onItemFocusOut(
  event: { currentTarget: unknown; relatedTarget: unknown },
  item: CandidateListItem,
) {
  if (item.type === "candidate") onCandidateFocusOut(event, item.candidate);
}

function toggleCandidateList() {
  listCollapsed.value = !listCollapsed.value;
  if (listCollapsed.value) clearCandidateHighlight();
}

function toggleShowAllCandidates() {
  showAllCandidates.value = !showAllCandidates.value;
  clearCandidateHighlight();
}

function isContainingNode(
  value: unknown,
): value is { contains(other: unknown): boolean } {
  return (
    typeof value === "object" &&
    value !== null &&
    "contains" in value &&
    typeof value.contains === "function"
  );
}

async function applyCandidate(candidate: RuntimeCandidateSummary) {
  if (applyingCandidateId.value) return;
  const index =
    summary.value?.candidates.findIndex((entry) => entry.id === candidate.id) ??
    -1;
  clearCandidateHighlight();
  applyingCandidateId.value = candidate.id;
  banner.value = null;
  const response = await sendExtensionRequest({
    type: "APPLY_PAGE_CANDIDATE",
    candidateId: candidate.id,
  });
  if (response.ok) {
    summary.value = response.data.summary;
    if (response.data.status === "applied") {
      hiddenCandidate.value = {
        id: candidate.id,
        kind: candidate.kind,
        areaRatio: candidate.areaRatio,
        index: index >= 0 ? index : 0,
      };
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

function candidateCanAutoHandle(
  confidence: RuntimeCandidateSummary["confidence"],
): boolean {
  return confidence === "high" && autoModeActive();
}

function candidateConfidenceLabel(
  confidence: RuntimeCandidateSummary["confidence"],
): string {
  return candidateCanAutoHandle(confidence)
    ? t("candidateConfidenceHigh")
    : t("candidateConfidenceMedium");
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
  <main class="pe-popup">
    <header class="pe-top">
      <div class="pe-bar">
        <h1 class="pe-wordmark">
          Page<span class="pe-wordmark-accent">Ease</span>
        </h1>
        <button class="pe-quiet" type="button" @click="openExtensionOptions">
          {{ t("options") }}
        </button>
      </div>

      <template v-if="state">
        <div v-if="!autoModeActive()" class="pe-callout">
          <div class="pe-callout-text">
            <div class="pe-callout-title">{{ t("autoModeStatusOff") }}</div>
            <p class="pe-callout-desc">
              {{
                autoModeNeedsPermission()
                  ? t("autoModePermissionMissing")
                  : t("autoModeCardOffCopy")
              }}
            </p>
          </div>
          <button
            class="pe-callout-btn"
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
        </div>

        <div v-if="state.tab.status === 'available'" class="pe-site">
          <div class="pe-site-caption">
            <span class="pe-caption">{{ t("currentSite") }}</span>
            <span
              v-if="savedFlash === 'site'"
              class="pe-saved-flash"
              role="status"
            >
              {{ t("saved") }}
            </span>
          </div>
          <div class="pe-site-row">
            <div class="pe-domain">{{ state.tab.hostname }}</div>
            <input
              id="site-enabled-toggle"
              class="pe-switch"
              type="checkbox"
              :aria-label="t('siteEnabled')"
              :checked="siteEnabledChecked()"
              @change="updateSite($event)"
            />
          </div>

          <div v-if="autoModeActive()" class="pe-auto-row">
            <span class="pe-auto-state">
              <span class="pe-dot pe-dot-brand" aria-hidden="true"></span>
              {{ t("autoModeActiveTitle") }}
            </span>
            <button
              class="pe-quiet pe-auto-off"
              type="button"
              :disabled="autoModeBusy"
              @click="toggleAutoMode"
            >
              {{ autoModeBusy ? t("autoModeDisabling") : t("autoModeDisable") }}
            </button>
          </div>
        </div>
      </template>
    </header>

    <div class="pe-canvas">
      <div
        v-if="banner"
        class="pe-banner"
        :class="
          banner.kind === 'error' ? 'pe-banner-error' : 'pe-banner-success'
        "
        :role="banner.kind === 'error' ? 'alert' : 'status'"
      >
        {{ bannerText(banner) }}
      </div>

      <p v-if="loading" class="pe-loading" role="status">{{ t("loading") }}</p>

      <template v-else-if="state">
        <p
          v-if="state.tab.status === 'unavailable'"
          class="pe-warn"
          role="status"
        >
          {{
            state.tab.reason === "no-active-tab"
              ? t("noActiveTab")
              : t("unsupportedPage")
          }}
        </p>

        <template v-else>
          <section v-if="isCandidatesEmpty" class="pe-empty">
            <h2 class="pe-empty-title">{{ t("candidatesEmptyTitle") }}</h2>
            <p class="pe-empty-desc">{{ t("candidatesNone") }}</p>
            <button
              class="pe-picker pe-picker-primary"
              type="button"
              :disabled="startingPicker"
              @click="startPicker"
            >
              {{ startingPicker ? t("startingPicker") : t("pickElement") }}
            </button>
            <p class="pe-picker-hint">{{ t("candidatesEmptyHint") }}</p>
          </section>

          <section
            v-else
            class="pe-candidates"
            :class="{ 'is-collapsed': listCollapsed }"
            aria-labelledby="candidates-title"
          >
            <div
              v-if="summary?.connected && hasCandidateItems"
              class="pe-section-head"
            >
              <h2 id="candidates-title" class="pe-section-heading">
                <button
                  class="pe-fold"
                  type="button"
                  :aria-expanded="!listCollapsed"
                  aria-controls="pe-candidate-list"
                  @click="toggleCandidateList"
                >
                  <span class="pe-section-title">
                    {{ candidatesSectionTitle }}
                  </span>
                  <span class="pe-caret" aria-hidden="true"></span>
                </button>
              </h2>
              <span class="pe-section-note">
                {{ t("candidatesPreviewHint") }}
              </span>
            </div>

            <div v-show="!listCollapsed" id="pe-candidate-list">
              <ul class="pe-list">
                <li
                  v-for="item in visibleCandidateItems"
                  :key="item.key"
                  class="pe-cand"
                  :class="{ 'is-hidden-row': item.type === 'hidden' }"
                  @mouseenter="previewItem(item)"
                  @mouseleave="leaveItem(item)"
                  @focusin="previewItem(item)"
                  @focusout="onItemFocusOut($event, item)"
                >
                  <template v-if="item.type === 'candidate'">
                    <div class="pe-cand-main">
                      <span class="pe-cand-title">
                        {{ candidateKindLabel(item.candidate.kind) }}
                      </span>
                      <span class="pe-cand-meta">
                        <span
                          class="pe-conf"
                          :class="
                            candidateCanAutoHandle(item.candidate.confidence)
                              ? 'pe-conf-auto'
                              : 'pe-conf-warn'
                          "
                        >
                          <span
                            class="pe-dot"
                            :class="
                              candidateCanAutoHandle(item.candidate.confidence)
                                ? 'pe-dot-brand'
                                : 'pe-dot-warn'
                            "
                            aria-hidden="true"
                          ></span>
                          {{
                            candidateConfidenceLabel(item.candidate.confidence)
                          }}
                        </span>
                        <span class="pe-coverage">
                          {{ t("candidateCoverage") }}
                          {{ Math.round(item.candidate.areaRatio * 100) }}%
                        </span>
                      </span>
                    </div>
                    <div class="pe-cand-actions">
                      <button
                        class="pe-hide"
                        type="button"
                        :disabled="applyingCandidateId !== null || undoing"
                        @click="applyCandidate(item.candidate)"
                      >
                        {{
                          applyingCandidateId === item.candidate.id
                            ? t("candidateApplying")
                            : t("candidateHide")
                        }}
                      </button>
                      <button
                        class="pe-link pe-view"
                        :class="{
                          'is-active':
                            pinnedHighlightedCandidateId === item.candidate.id,
                        }"
                        type="button"
                        :aria-pressed="
                          pinnedHighlightedCandidateId === item.candidate.id
                        "
                        @click="viewCandidateOnPage(item.candidate)"
                      >
                        {{
                          pinnedHighlightedCandidateId === item.candidate.id
                            ? t("candidateViewPinned")
                            : t("candidateViewOnPage")
                        }}
                      </button>
                    </div>
                  </template>

                  <template v-else>
                    <div class="pe-cand-main">
                      <span class="pe-cand-title">
                        {{ candidateKindLabel(item.kind) }}
                      </span>
                      <span class="pe-cand-meta">
                        <span class="pe-conf pe-conf-auto">
                          <span
                            class="pe-dot pe-dot-brand"
                            aria-hidden="true"
                          ></span>
                          {{ t("candidateHidden") }}
                        </span>
                        <span class="pe-coverage">
                          {{ t("candidateCoverage") }}
                          {{ Math.round(item.areaRatio * 100) }}%
                        </span>
                      </span>
                    </div>
                    <div class="pe-cand-actions">
                      <button
                        class="pe-undo"
                        type="button"
                        :disabled="undoing"
                        @click="undoLast"
                      >
                        {{ undoing ? t("undoingAction") : t("candidateUndo") }}
                      </button>
                    </div>
                  </template>
                </li>
              </ul>

              <button
                v-if="moreCandidatesCount > 0"
                class="pe-more-rows"
                type="button"
                :aria-expanded="showAllCandidates"
                aria-controls="pe-candidate-list"
                @click="toggleShowAllCandidates"
              >
                <span>
                  {{
                    showAllCandidates
                      ? tf("candidatesShowLess", {
                          count: moreCandidatesCount,
                        })
                      : tf("candidatesShowMore", {
                          count: moreCandidatesCount,
                        })
                  }}
                </span>
                <span class="pe-caret" aria-hidden="true"></span>
              </button>
            </div>

            <div class="pe-picker-block">
              <button
                class="pe-picker"
                type="button"
                :disabled="startingPicker"
                @click="startPicker"
              >
                {{ startingPicker ? t("startingPicker") : t("pickElement") }}
              </button>
              <p class="pe-picker-hint">{{ t("pickElementHint") }}</p>
            </div>
          </section>

          <section
            v-if="moreOpen && state.sitePreferences"
            id="pe-more-panel"
            class="pe-more-panel"
            :aria-label="t('siteFeatures')"
          >
            <p class="pe-more-hint">{{ t("moreSiteSettingsHint") }}</p>
            <div class="pe-feature-list">
              <label
                v-for="feature in featureControls"
                :key="feature.key"
                class="pe-feature-row"
              >
                <span>{{ t(feature.label) }}</span>
                <input
                  class="pe-switch"
                  type="checkbox"
                  :checked="
                    state.sitePreferences.features[feature.key] ?? false
                  "
                  @change="updateSite($event, feature.key)"
                />
              </label>
            </div>

            <section
              v-if="summary?.connected && summary.results.length > 0"
              class="pe-recent"
              aria-labelledby="recent-title"
            >
              <h3 id="recent-title" class="pe-recent-title">
                {{ t("ruleResultsTitle") }}
              </h3>
              <ul class="pe-result-list">
                <li
                  v-for="(result, index) in summary.results.slice(-5).reverse()"
                  :key="`${result.ruleId ?? 'manual'}-${result.actionId ?? index}-${index}`"
                  class="pe-result-row"
                >
                  <span class="pe-result-source">
                    {{ resultSourceLabel(result) }}
                  </span>
                  <span class="pe-result-status">
                    {{ statusLabel(result.status) }}
                  </span>
                  <span>{{
                    translateResultCode(language(), result.code)
                  }}</span>
                </li>
              </ul>
            </section>
          </section>
        </template>
      </template>
    </div>

    <footer v-if="state" class="pe-footer">
      <div class="pe-footer-left">
        <button
          v-if="state.tab.status === 'available'"
          class="pe-quiet"
          type="button"
          :disabled="connecting"
          @click="activateRuntime()"
        >
          {{ connecting ? t("activatingRuntime") : t("activateRuntime") }}
        </button>
        <button
          class="pe-quiet"
          type="button"
          :disabled="!summary?.undoAvailable || undoing"
          @click="undoLast"
        >
          {{ undoing ? t("undoingAction") : t("undoLastAction") }}
        </button>
      </div>
      <button
        v-if="state.sitePreferences"
        class="pe-quiet pe-footer-more"
        type="button"
        :aria-expanded="moreOpen"
        aria-controls="pe-more-panel"
        @click="moreOpen = !moreOpen"
      >
        <span
          v-if="savedFlash === 'features'"
          class="pe-saved-flash"
          role="status"
        >
          {{ t("saved") }}
        </span>
        <span v-else class="pe-footer-more-meta">
          {{
            tf("moreSiteSettingsCount", {
              enabled: enabledFeatureCount,
              total: featureControls.length,
            })
          }}
        </span>
        <span class="pe-footer-more-title">{{ t("siteFeatures") }}</span>
        <span class="pe-chevron" aria-hidden="true"></span>
      </button>
    </footer>
  </main>
</template>
