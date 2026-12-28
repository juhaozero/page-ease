import type { PickerStateName } from "../../core/picker/picker-state";
import type { ExecutionStatus } from "../diagnostics/execution-log";

export type RuntimeRequest =
  | { type: "PAGE_RUNTIME_ACTIVATE" }
  | { type: "PAGE_RUNTIME_REFRESH" }
  | { type: "PAGE_RUNTIME_START_PICKER" }
  | { type: "PAGE_RUNTIME_STOP_PICKER" }
  | { type: "PAGE_RUNTIME_UNDO_LAST" }
  | { type: "PAGE_RUNTIME_GET_SUMMARY" }
  | { type: "PAGE_RUNTIME_APPLY_CANDIDATE"; candidateId: string };

export type DetectionCandidateKind =
  "blocking-overlay" | "floating-component" | "dialog-prompt";
export type DetectionConfidence = "high" | "medium";

export interface RuntimeCandidateSummary {
  id: string;
  kind: DetectionCandidateKind;
  confidence: DetectionConfidence;
  selector: string;
  matchCount: number;
  areaRatio: number;
  signals: string[];
  autoEligible: boolean;
}

export type RuntimeErrorCode =
  "INVALID_RUNTIME_REQUEST" | "RUNTIME_ERROR" | "PICKER_START_FAILED";

export interface RuntimeResultSummary {
  ruleId?: string;
  actionId?: string;
  actionType?: string;
  status: ExecutionStatus;
  code: string;
}

export interface RuntimeSummary {
  connected: boolean;
  runtimeEnabled: boolean;
  appliedRuleIds: string[];
  results: RuntimeResultSummary[];
  candidates: RuntimeCandidateSummary[];
  pickerState: PickerStateName;
  undoAvailable: boolean;
}

export interface RuntimeCandidateApplyResult {
  status: "applied" | "skipped" | "failed";
  code: string;
  summary: RuntimeSummary;
}

export interface RuntimePickerStatus {
  status: "started";
}

export interface RuntimeStopPickerStatus {
  status: "stopped" | "not-active";
}

export interface RuntimeUndoStatus {
  status: "undone" | "nothing-to-undo" | "undo-failed";
}

export type RuntimeResponseDataMap = {
  PAGE_RUNTIME_ACTIVATE: RuntimeSummary;
  PAGE_RUNTIME_REFRESH: RuntimeSummary;
  PAGE_RUNTIME_START_PICKER: RuntimePickerStatus;
  PAGE_RUNTIME_STOP_PICKER: RuntimeStopPickerStatus;
  PAGE_RUNTIME_UNDO_LAST: RuntimeUndoStatus;
  PAGE_RUNTIME_GET_SUMMARY: RuntimeSummary;
  PAGE_RUNTIME_APPLY_CANDIDATE: RuntimeCandidateApplyResult;
};

export type RuntimeResponse<T> =
  { ok: true; data: T } | { ok: false; error: { code: RuntimeErrorCode } };

export function isRuntimeRequest(value: unknown): value is RuntimeRequest {
  if (!isRecord(value) || typeof value.type !== "string") return false;
  if (value.type === "PAGE_RUNTIME_APPLY_CANDIDATE") {
    return (
      typeof value.candidateId === "string" &&
      /^candidate-\d{1,3}$/.test(value.candidateId)
    );
  }
  return (
    value.type === "PAGE_RUNTIME_ACTIVATE" ||
    value.type === "PAGE_RUNTIME_REFRESH" ||
    value.type === "PAGE_RUNTIME_START_PICKER" ||
    value.type === "PAGE_RUNTIME_STOP_PICKER" ||
    value.type === "PAGE_RUNTIME_UNDO_LAST" ||
    value.type === "PAGE_RUNTIME_GET_SUMMARY"
  );
}

export function isRuntimeResponse(
  value: unknown,
): value is RuntimeResponse<unknown> {
  if (!isRecord(value) || typeof value.ok !== "boolean") return false;
  if (value.ok) return "data" in value;
  return (
    isRecord(value.error) &&
    (value.error.code === "INVALID_RUNTIME_REQUEST" ||
      value.error.code === "RUNTIME_ERROR" ||
      value.error.code === "PICKER_START_FAILED")
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
