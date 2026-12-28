import { ensureHiddenStyle } from "../dom/hide-style";
import { getProtectionReason, HIDE_ATTRIBUTE } from "../dom/protection";
import { querySelectorAllSafe } from "../dom/selector-utils";
import {
  createActionResult,
  type ActionResult,
  type ExecutorContext,
} from "./types";
import type { SelectorRuleAction } from "../../rules/schema/rule-schema";

export function executeHideElement(
  context: ExecutorContext,
  action: SelectorRuleAction,
  ruleId?: string,
): ActionResult {
  if (action.type !== "hide-element") {
    return createActionResult(ruleId, action, "failed", "EXECUTION_ERROR");
  }
  if (!action.enabled) {
    return createActionResult(ruleId, action, "skipped", "ACTION_DISABLED");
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

  const originalValues = new Map<Element, string | null>();
  for (const element of allowed) {
    if (element.getAttribute(HIDE_ATTRIBUTE) === "true") continue;
    originalValues.set(element, element.getAttribute(HIDE_ATTRIBUTE));
  }

  if (originalValues.size === 0) {
    return createActionResult(ruleId, action, "skipped", "ALREADY_HIDDEN", {
      matchedCount: matches.length,
      skippedProtectedCount: protectedCount,
    });
  }

  ensureHiddenStyle(context.document);
  for (const element of originalValues.keys()) {
    element.setAttribute(HIDE_ATTRIBUTE, "true");
  }

  context.undoManager.push({
    label: action.id,
    source: context.undoSource ?? "rules",
    undo() {
      for (const [element, originalValue] of originalValues) {
        if (originalValue === null) element.removeAttribute(HIDE_ATTRIBUTE);
        else element.setAttribute(HIDE_ATTRIBUTE, originalValue);
      }
      return true;
    },
  });

  return createActionResult(ruleId, action, "applied", "APPLIED", {
    matchedCount: matches.length,
    modifiedCount: originalValues.size,
    skippedProtectedCount: protectedCount,
  });
}
