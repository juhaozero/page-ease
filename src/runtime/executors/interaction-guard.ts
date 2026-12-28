import { getProtectionReason } from "../dom/protection";
import { isElement } from "../dom/selector-utils";

const PASS_THROUGH_INTERACTION_REASONS = new Set([
  "form-control",
  "editable-area",
  "payment-area",
]);

const NATIVE_CONTROL_SELECTOR =
  "audio, video, details, summary, iframe, object, embed, [controls]";

export function shouldPassInteractionThrough(event: Event): boolean {
  const target = event.target;
  if (!isElement(target)) return false;
  const reason = getProtectionReason(target);
  if (reason && PASS_THROUGH_INTERACTION_REASONS.has(reason)) return true;
  return target.closest(NATIVE_CONTROL_SELECTOR) !== null;
}
