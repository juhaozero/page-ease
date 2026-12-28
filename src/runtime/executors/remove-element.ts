import { getProtectionReason } from "../dom/protection";
import { querySelectorAllSafe } from "../dom/selector-utils";
import {
  createActionResult,
  type ActionResult,
  type ExecutorContext,
} from "./types";
import type { SelectorRuleAction } from "../../rules/schema/rule-schema";

interface RemovedElement {
  element: Element;
  placeholder: Comment;
}

export function executeRemoveElement(
  context: ExecutorContext,
  action: SelectorRuleAction,
  ruleId?: string,
): ActionResult {
  if (action.type !== "remove-element") {
    return createActionResult(ruleId, action, "failed", "EXECUTION_ERROR");
  }
  if (!action.enabled) {
    return createActionResult(ruleId, action, "skipped", "ACTION_DISABLED");
  }
  if (context.allowRemoveElement !== true) {
    return createActionResult(
      ruleId,
      action,
      "skipped",
      "REMOVE_ELEMENT_NOT_ALLOWED",
    );
  }

  const matches = querySelectorAllSafe(context.document, action.selector);
  if (matches === null) {
    return createActionResult(ruleId, action, "failed", "INVALID_SELECTOR");
  }
  if (matches.length === 0) {
    return createActionResult(ruleId, action, "skipped", "NO_MATCHES", {
      matchedCount: 0,
    });
  }
  if (matches.length > action.maxMatches) {
    return createActionResult(
      ruleId,
      action,
      "skipped",
      "MAX_MATCHES_EXCEEDED",
      { matchedCount: matches.length },
    );
  }

  const allowed: Element[] = [];
  let protectedCount = 0;
  for (const element of matches) {
    if (getProtectionReason(element)) protectedCount += 1;
    else allowed.push(element);
  }

  if (allowed.length === 0) {
    return createActionResult(
      ruleId,
      action,
      "skipped",
      "ALL_TARGETS_PROTECTED",
      {
        matchedCount: matches.length,
        skippedProtectedCount: protectedCount,
      },
    );
  }

  const removed: RemovedElement[] = [];
  for (const element of allowed) {
    const parent = element.parentNode;
    if (!parent) continue;
    const placeholder = context.document.createComment("pageease-removed");
    parent.replaceChild(placeholder, element);
    removed.push({ element, placeholder });
  }

  if (removed.length === 0) {
    return createActionResult(ruleId, action, "skipped", "NO_MATCHES", {
      matchedCount: matches.length,
      skippedProtectedCount: protectedCount,
    });
  }

  context.undoManager.push({
    label: action.id,
    source: context.undoSource ?? "rules",
    undo() {
      for (const { element, placeholder } of removed) {
        const parent = placeholder.parentNode;
        if (!parent) return false;
        parent.replaceChild(element, placeholder);
      }
      return true;
    },
  });

  return createActionResult(ruleId, action, "applied", "APPLIED", {
    matchedCount: matches.length,
    modifiedCount: removed.length,
    skippedProtectedCount: protectedCount,
  });
}
