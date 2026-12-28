import type {
  RuleAction,
  RuleActionType,
} from "../../rules/schema/rule-schema";
import type { ExecutionStatus } from "../../shared/diagnostics/execution-log";
import type { UndoManager, UndoEntrySource } from "../undo/undo-manager";

export type ActionStatus = ExecutionStatus;

export type ActionResultCode =
  | "APPLIED"
  | "ACTION_DISABLED"
  | "INVALID_SELECTOR"
  | "NO_MATCHES"
  | "MAX_MATCHES_EXCEEDED"
  | "ALL_TARGETS_PROTECTED"
  | "ALREADY_HIDDEN"
  | "REMOVE_ELEMENT_NOT_ALLOWED"
  | "NO_RESTRICTED_SELECTION_TARGETS"
  | "NO_SCROLL_LOCK"
  | "SCROLL_BLOCKED_BY_VISIBLE_DIALOG"
  | "ACTION_CONFLICT"
  | "EXECUTION_ERROR";

export interface ActionResult {
  ruleId?: string;
  actionId: string;
  actionType: RuleActionType;
  status: ActionStatus;
  code: ActionResultCode;
  matchedCount?: number;
  modifiedCount?: number;
  skippedProtectedCount?: number;
}

export interface ExecutorContext {
  document: Document;
  undoManager: UndoManager;
  allowRemoveElement?: boolean;
  undoSource?: UndoEntrySource;
}

export function createActionResult(
  ruleId: string | undefined,
  action: Pick<RuleAction, "id" | "type">,
  status: ActionStatus,
  code: ActionResultCode,
  extra: Partial<
    Pick<
      ActionResult,
      "matchedCount" | "modifiedCount" | "skippedProtectedCount"
    >
  > = {},
): ActionResult {
  return {
    ...(ruleId === undefined ? {} : { ruleId }),
    actionId: action.id,
    actionType: action.type,
    status,
    code,
    ...extra,
  };
}
