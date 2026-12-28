import { EXTENSION_UI_ATTRIBUTE } from "../dom/protection";
import {
  createActionResult,
  type ActionResult,
  type ExecutorContext,
} from "./types";
import type { InteractionRuleAction } from "../../rules/schema/rule-schema";

const DIALOG_SELECTOR =
  "[aria-modal='true'], dialog[open], [role='dialog'], [role='alertdialog']";

export function executeRestoreScroll(
  context: ExecutorContext,
  action: InteractionRuleAction,
  ruleId?: string,
): ActionResult {
  if (action.type !== "restore-scroll") {
    return createActionResult(ruleId, action, "failed", "EXECUTION_ERROR");
  }
  if (!action.enabled) {
    return createActionResult(ruleId, action, "skipped", "ACTION_DISABLED");
  }

  const document = context.document;
  const lockedElements: Element[] = [];
  for (const element of [
    document.documentElement,
    document.body,
  ] as (HTMLElement | null)[]) {
    if (element && hasScrollLock(element)) lockedElements.push(element);
  }

  if (lockedElements.length === 0) {
    return createActionResult(ruleId, action, "skipped", "NO_SCROLL_LOCK");
  }

  if (hasVisibleDialog(document)) {
    return createActionResult(
      ruleId,
      action,
      "skipped",
      "SCROLL_BLOCKED_BY_VISIBLE_DIALOG",
      { matchedCount: lockedElements.length },
    );
  }

  const originalStyles = new Map<Element, string | null>();
  for (const element of lockedElements) {
    originalStyles.set(element, element.getAttribute("style"));
    (element as HTMLElement).style.setProperty("overflow", "auto", "important");
    (element as HTMLElement).style.setProperty(
      "overflow-y",
      "auto",
      "important",
    );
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
    matchedCount: lockedElements.length,
    modifiedCount: lockedElements.length,
  });
}

function hasScrollLock(element: HTMLElement): boolean {
  const inline = element.style;
  if (
    inline.getPropertyValue("overflow") === "hidden" ||
    inline.getPropertyValue("overflow-y") === "hidden" ||
    inline.getPropertyValue("overflow-x") === "hidden"
  ) {
    return true;
  }

  const view = element.ownerDocument.defaultView;
  if (!view) return false;
  const computed = view.getComputedStyle(element);
  const overflow = computed.getPropertyValue("overflow");
  const overflowY = computed.getPropertyValue("overflow-y");
  const overflowX = computed.getPropertyValue("overflow-x");
  return [overflow, overflowY, overflowX].some(
    (value) => value === "hidden" || value === "clip",
  );
}

function hasVisibleDialog(document: Document): boolean {
  for (const dialog of Array.from(document.querySelectorAll(DIALOG_SELECTOR))) {
    if (dialog.closest(`[${EXTENSION_UI_ATTRIBUTE}]`)) continue;
    if (isVisible(dialog)) return true;
  }
  return false;
}

function isVisible(element: Element): boolean {
  if (element.hasAttribute("hidden")) return false;
  const view = element.ownerDocument.defaultView;
  if (view) {
    const computed = view.getComputedStyle(element);
    if (
      computed.getPropertyValue("display") === "none" ||
      computed.getPropertyValue("visibility") === "hidden"
    ) {
      return false;
    }
  }
  const rect = element.getBoundingClientRect();
  return rect.width > 0 || rect.height > 0;
}
