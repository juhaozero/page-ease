import { getProtectionReason } from "../dom/protection";
import {
  createActionResult,
  type ActionResult,
  type ExecutorContext,
} from "./types";
import type { InteractionRuleAction } from "../../rules/schema/rule-schema";

const MAX_SELECTION_TARGETS = 1000;

export function executeRestoreSelection(
  context: ExecutorContext,
  action: InteractionRuleAction,
  ruleId?: string,
): ActionResult {
  if (action.type !== "restore-selection") {
    return createActionResult(ruleId, action, "failed", "EXECUTION_ERROR");
  }
  if (!action.enabled) {
    return createActionResult(ruleId, action, "skipped", "ACTION_DISABLED");
  }

  const body = context.document.body;
  if (!body) {
    return createActionResult(
      ruleId,
      action,
      "skipped",
      "NO_RESTRICTED_SELECTION_TARGETS",
    );
  }

  const targets: Element[] = [];
  let matchedCount = 0;
  let skippedProtectedCount = 0;

  for (const element of Array.from(body.querySelectorAll("*"))) {
    if (targets.length >= MAX_SELECTION_TARGETS) break;
    if (!hasNoneUserSelect(element)) continue;
    matchedCount += 1;
    if (getProtectionReason(element)) {
      skippedProtectedCount += 1;
      continue;
    }
    targets.push(element);
  }

  if (targets.length === 0) {
    return createActionResult(
      ruleId,
      action,
      "skipped",
      "NO_RESTRICTED_SELECTION_TARGETS",
      { matchedCount, skippedProtectedCount },
    );
  }

  const originalStyles = new Map<Element, string | null>();
  for (const element of targets) {
    originalStyles.set(element, element.getAttribute("style"));
    applyTextSelection(element);
  }

  context.undoManager.push({
    label: action.id,
    source: context.undoSource ?? "rules",
    undo() {
      for (const [element, original] of originalStyles) {
        if (original === null) element.removeAttribute("style");
        else element.setAttribute("style", original);
      }
      return true;
    },
  });

  return createActionResult(ruleId, action, "applied", "APPLIED", {
    matchedCount,
    modifiedCount: targets.length,
    skippedProtectedCount,
  });
}

function hasNoneUserSelect(element: Element): boolean {
  const inline = (element as HTMLElement).style;
  if (
    inline?.getPropertyValue("user-select") === "none" ||
    inline?.getPropertyValue("-webkit-user-select") === "none"
  ) {
    return true;
  }

  const view = element.ownerDocument.defaultView;
  if (!view) return false;
  const computed = view.getComputedStyle(element);
  return (
    computed.getPropertyValue("user-select") === "none" ||
    computed.getPropertyValue("-webkit-user-select") === "none"
  );
}

function applyTextSelection(element: Element): void {
  const style = (element as HTMLElement).style;
  if (!style) return;
  style.setProperty("user-select", "text", "important");
  style.setProperty("-webkit-user-select", "text", "important");
}
