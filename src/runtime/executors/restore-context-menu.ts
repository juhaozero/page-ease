import {
  createActionResult,
  type ActionResult,
  type ExecutorContext,
} from "./types";
import { shouldPassInteractionThrough } from "./interaction-guard";
import type { InteractionRuleAction } from "../../rules/schema/rule-schema";

export function executeRestoreContextMenu(
  context: ExecutorContext,
  action: InteractionRuleAction,
  ruleId?: string,
): ActionResult {
  if (action.type !== "restore-context-menu") {
    return createActionResult(ruleId, action, "failed", "EXECUTION_ERROR");
  }
  if (!action.enabled) {
    return createActionResult(ruleId, action, "skipped", "ACTION_DISABLED");
  }

  const view = context.document.defaultView;
  if (!view) {
    return createActionResult(ruleId, action, "failed", "EXECUTION_ERROR");
  }

  const handler = (event: Event) => {
    if (shouldPassInteractionThrough(event)) return;
    event.stopImmediatePropagation();
  };

  view.addEventListener("contextmenu", handler, true);

  context.undoManager.push({
    label: action.id,
    source: context.undoSource ?? "rules",
    undo() {
      view.removeEventListener("contextmenu", handler, true);
      return true;
    },
  });

  return createActionResult(ruleId, action, "applied", "APPLIED", {
    matchedCount: 1,
    modifiedCount: 1,
  });
}
