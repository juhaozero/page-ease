import { builtinRules as defaultBuiltinRules } from "../../../rules/builtin";
import { parsePageUrl } from "../../core/matcher/page-location";
import { loadRuleRegistry } from "../../rules/registry/rule-registry";
import type { ExecutionLogEntry } from "../../shared/diagnostics/execution-log";
import type {
  RuntimeCandidateApplyResult,
  RuntimeHighlightStatus,
  RuntimePickerStatus,
  RuntimeStopPickerStatus,
  RuntimeSummary,
  RuntimeUndoStatus,
} from "../../shared/messages/runtime-messages";
import type { PageEaseSettings } from "../../shared/settings/settings";
import { isSiteEnabled } from "../../shared/settings/settings";
import type { StorageRepository } from "../../platform/storage/storage-repository";
import {
  detectPageInterference,
  type DetectedCandidate,
} from "../detector/detector";
import { getProtectionReason } from "../dom/protection";
import { querySelectorAllSafe } from "../dom/selector-utils";
import { runRules } from "../engine/run-rules";
import { executeHideElement } from "../executors/hide-element";
import type { ActionResult } from "../executors/types";
import { createCandidateHighlight } from "../highlight/candidate-highlight";
import {
  createElementPicker,
  type ElementPicker,
} from "../picker/element-picker";
import { UndoManager } from "../undo/undo-manager";

export interface PageRuntimeControllerOptions {
  document: Document;
  repository: StorageRepository;
  url?: string;
  builtinRules?: readonly unknown[];
  undoManager?: UndoManager;
  now?: () => number;
}

export interface PageRuntimeController {
  activate(): Promise<RuntimeSummary>;
  refresh(): Promise<RuntimeSummary>;
  startPicker(): Promise<RuntimePickerStatus>;
  stopPicker(): RuntimeStopPickerStatus;
  undoLast(): RuntimeUndoStatus;
  applyCandidate(candidateId: string): RuntimeCandidateApplyResult;
  highlightCandidate(
    candidateId: string | null,
    persistent?: boolean,
  ): RuntimeHighlightStatus;
  getSummary(): RuntimeSummary;
  destroy(): void;
}

export function createPageRuntimeController(
  options: PageRuntimeControllerOptions,
): PageRuntimeController {
  const document = options.document;
  const repository = options.repository;
  const builtinRules = options.builtinRules ?? defaultBuiltinRules;
  const undoManager = options.undoManager ?? new UndoManager();
  const now = options.now ?? (() => Date.now());
  const url = options.url ?? document.location.href;
  const candidateHighlight = createCandidateHighlight(document);

  let lastResults: ActionResult[] = [];
  let lastAppliedRuleIds: string[] = [];
  let lastCandidates: DetectedCandidate[] = [];
  let lastRuntimeEnabled = false;
  let picker: ElementPicker | null = null;

  async function loadAndApplyRules(): Promise<RuntimeSummary> {
    candidateHighlight.clear();
    const settings = await repository.getSettings();
    const location = parsePageUrl(url);
    if (!location) {
      undoRuleEntryChanges();
      lastResults = [];
      lastAppliedRuleIds = [];
      lastCandidates = [];
      lastRuntimeEnabled = false;
      return getSummary();
    }

    const sitePreferences = await repository.getSitePreferences(location.host);
    const runtimeEnabled =
      settings.enabled && isSiteEnabled(settings, sitePreferences);
    lastRuntimeEnabled = runtimeEnabled;

    undoRuleEntryChanges();

    let results: ActionResult[] = [];
    if (runtimeEnabled) {
      const [userRules, overrides] = await Promise.all([
        repository.getUserRules(),
        repository.getRuleOverrides(),
      ]);
      const registry = loadRuleRegistry({
        builtin: builtinRules,
        userRules: userRules.records,
        builtinOverrides: overrides,
      });
      const outcome = runRules(document, url, registry.rules, undoManager, {
        settings,
        sitePreferences,
      });
      results = outcome.results;
    }

    let detection = detectPageInterference(document);
    const autoHideEnabled =
      runtimeEnabled && settings.autoModeEnabled && settings.autoRepairEnabled;
    if (autoHideEnabled) {
      const autoResults: ActionResult[] = [];
      for (const candidate of detection.candidates) {
        if (
          !candidate.autoEligible ||
          candidate.confidence !== "high" ||
          candidate.kind !== "blocking-overlay"
        ) {
          continue;
        }
        autoResults.push(
          executeHideElement(
            { document, undoManager, undoSource: "rules" },
            {
              id: `detector-${candidate.id}`,
              type: "hide-element",
              selector: candidate.selector,
              enabled: true,
              maxMatches: 1,
            },
          ),
        );
      }
      if (autoResults.length > 0) {
        results = [...results, ...autoResults];
        detection = detectPageInterference(document);
      }
    }

    lastResults = results;
    lastAppliedRuleIds = [
      ...new Set(
        results
          .filter((result) => result.status === "applied" && result.ruleId)
          .map((result) => result.ruleId as string),
      ),
    ];
    lastCandidates = detection.candidates;

    await appendExecutionLogsIfEnabled(settings, location.host, results);
    return getSummary();
  }

  function undoRuleEntryChanges(): void {
    undoManager.undoMatching((entry) => entry.source === "rules");
  }

  async function appendExecutionLogsIfEnabled(
    settings: PageEaseSettings,
    host: string,
    results: ActionResult[],
  ): Promise<void> {
    if (!settings.executionLogsEnabled || results.length === 0) return;
    const timestamp = now();
    const entries: ExecutionLogEntry[] = results.map((result) => ({
      timestamp,
      host,
      ...(result.ruleId ? { ruleId: result.ruleId } : {}),
      actionId: result.actionId,
      status: result.status,
      code: result.code,
    }));
    try {
      await repository.appendExecutionLogs(entries);
    } catch {
      // Logging failures must never break page rules.
    }
  }

  async function startPicker(): Promise<RuntimePickerStatus> {
    if (
      picker &&
      (picker.getState() === "selecting" || picker.getState() === "preview")
    ) {
      return { status: "started" };
    }

    candidateHighlight.clear();
    const location = parsePageUrl(url);
    if (!location) throw new Error("Unsupported page URL.");

    const settings = await repository.getSettings();
    picker = createElementPicker({
      document,
      undoManager,
      repository,
      language: settings.language,
      hostname: location.host,
      onRuleSaved: () => {
        // The picker already hid the selected element and saved the record.
      },
    });
    picker.start();
    return { status: "started" };
  }

  function stopPicker(): RuntimeStopPickerStatus {
    if (!picker) return { status: "not-active" };
    const state = picker.getState();
    if (state === "selecting" || state === "preview") {
      picker.stop();
      return { status: "stopped" };
    }
    return { status: "not-active" };
  }

  function undoLast(): RuntimeUndoStatus {
    return { status: undoManager.undoLast().status };
  }

  function applyCandidate(candidateId: string): RuntimeCandidateApplyResult {
    candidateHighlight.clear();
    const index = lastCandidates.findIndex(
      (candidate) => candidate.id === candidateId,
    );
    if (index === -1) {
      return {
        status: "skipped",
        code: "CANDIDATE_NOT_FOUND",
        summary: getSummary(),
      };
    }

    const candidate = lastCandidates[index];
    if (!candidate) {
      return {
        status: "skipped",
        code: "CANDIDATE_NOT_FOUND",
        summary: getSummary(),
      };
    }

    const staleResult = (): RuntimeCandidateApplyResult => {
      lastCandidates.splice(index, 1);
      return {
        status: "skipped",
        code: "CANDIDATE_STALE",
        summary: getSummary(),
      };
    };

    const element = candidate.element;
    if (!element.isConnected) return staleResult();

    const matches = querySelectorAllSafe(document, candidate.selector);
    if (!matches || matches.length !== 1 || matches[0] !== element) {
      return staleResult();
    }

    if (getProtectionReason(element)) {
      lastCandidates.splice(index, 1);
      return {
        status: "skipped",
        code: "ALL_TARGETS_PROTECTED",
        summary: getSummary(),
      };
    }

    const result = executeHideElement(
      { document, undoManager, undoSource: "manual" },
      {
        id: `detector-${candidate.id}`,
        type: "hide-element",
        selector: candidate.selector,
        enabled: true,
        maxMatches: 1,
      },
    );
    lastCandidates = detectPageInterference(document).candidates;
    return {
      status: result.status,
      code: result.code,
      summary: getSummary(),
    };
  }

  function highlightCandidate(
    candidateId: string | null,
    persistent = false,
  ): RuntimeHighlightStatus {
    if (candidateId === null) {
      candidateHighlight.clear();
      return { status: "cleared" };
    }

    const candidate = lastCandidates.find((entry) => entry.id === candidateId);
    if (!candidate || !candidate.element.isConnected) {
      if (candidate) {
        lastCandidates = lastCandidates.filter(
          (entry) => entry.id !== candidateId,
        );
      }
      return { status: "not-found" };
    }

    const matches = querySelectorAllSafe(document, candidate.selector);
    if (!matches || matches.length !== 1 || matches[0] !== candidate.element) {
      lastCandidates = lastCandidates.filter(
        (entry) => entry.id !== candidateId,
      );
      return { status: "not-found" };
    }

    candidateHighlight.show(candidate.element, { persistent });
    return { status: "highlighted" };
  }

  function getSummary(): RuntimeSummary {
    return {
      connected: true,
      runtimeEnabled: lastRuntimeEnabled,
      appliedRuleIds: [...lastAppliedRuleIds],
      results: lastResults.map((result) => ({
        ...(result.ruleId ? { ruleId: result.ruleId } : {}),
        actionId: result.actionId,
        actionType: result.actionType,
        status: result.status,
        code: result.code,
      })),
      candidates: lastCandidates.map((candidate) => ({
        id: candidate.id,
        kind: candidate.kind,
        confidence: candidate.confidence,
        areaRatio: candidate.areaRatio,
        autoEligible: candidate.autoEligible,
      })),
      pickerState: picker?.getState() ?? "idle",
      undoAvailable: undoManager.size() > 0,
    };
  }

  return {
    async activate() {
      return loadAndApplyRules();
    },
    async refresh() {
      const state = picker?.getState();
      if (state === "selecting" || state === "preview") picker?.stop();
      return loadAndApplyRules();
    },
    startPicker,
    stopPicker,
    undoLast,
    applyCandidate,
    highlightCandidate,
    getSummary,
    destroy() {
      candidateHighlight.clear();
      picker?.stop();
      picker = null;
    },
  };
}

// Re-exported for tests that want to construct a controller with explicit tools.
export type { UndoManager };
