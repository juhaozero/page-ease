import type { RuleAction } from "../../rules/schema/rule-schema";
import { executeHideElement } from "./hide-element";
import { executeRemoveElement } from "./remove-element";
import { executeRestoreContextMenu } from "./restore-context-menu";
import { executeRestoreCopy } from "./restore-copy";
import { executeRestoreScroll } from "./restore-scroll";
import { executeRestoreSelection } from "./restore-selection";
import {
  createActionResult,
  type ActionResult,
  type ExecutorContext,
} from "./types";

export function executeAction(
  context: ExecutorContext,
  action: RuleAction,
  ruleId?: string,
): ActionResult {
  try {
    switch (action.type) {
      case "hide-element":
        return executeHideElement(context, action, ruleId);
      case "remove-element":
        return executeRemoveElement(context, action, ruleId);
      case "restore-selection":
        return executeRestoreSelection(context, action, ruleId);
      case "restore-copy":
        return executeRestoreCopy(context, action, ruleId);
      case "restore-context-menu":
        return executeRestoreContextMenu(context, action, ruleId);
      case "restore-scroll":
        return executeRestoreScroll(context, action, ruleId);
      default:
        return createActionResult(ruleId, action, "failed", "EXECUTION_ERROR");
    }
  } catch {
    return createActionResult(ruleId, action, "failed", "EXECUTION_ERROR");
  }
}
