export type ProtectionReason =
  | "extension-ui"
  | "root-element"
  | "main-navigation"
  | "payment-area"
  | "security-notice"
  | "editable-area"
  | "form-control";

export const EXTENSION_UI_ATTRIBUTE = "data-pageease-ui";
export const HIDE_ATTRIBUTE = "data-pageease-hidden";

const EDITABLE_SELECTORS = [
  "[contenteditable]:not([contenteditable='false'])",
  "[role='textbox']",
  "[data-lexical-editor='true']",
  ".ProseMirror",
  ".ql-editor",
  ".ck-editor__editable",
  ".tox-tinymce",
].join(", ");

const FORM_CONTROL_SELECTORS = [
  "input",
  "textarea",
  "select",
  "option",
  "button",
  "[role='button']",
  "[role='checkbox']",
  "[role='radio']",
  "[role='switch']",
  "[role='slider']",
  "[role='spinbutton']",
  "[role='combobox']",
].join(", ");

const NAVIGATION_SELECTORS = [
  "nav",
  "[role='navigation']",
  "[role='menubar']",
  "[role='menu']",
].join(", ");

const PAYMENT_CONTAINER_SELECTORS = [
  "[data-payment]",
  "[data-payment-form]",
  "[data-pageease-payment]",
].join(", ");

const SECURITY_NOTICE_SELECTORS = [
  "[data-pageease-protect]",
  "[data-security]",
  "[data-security-notice]",
  "[role='alert']",
  "[role='alertdialog']",
  "[aria-live='assertive']",
].join(", ");

const CREDIT_CARD_INPUT_SELECTORS = [
  "input[autocomplete^='cc-']",
  "input[name='cardnumber']",
  "input[name='cardNumber']",
  "input[inputmode='numeric'][autocomplete='cc-number']",
].join(", ");

export function getProtectionReason(element: Element): ProtectionReason | null {
  if (element.closest(`[${EXTENSION_UI_ATTRIBUTE}]`)) return "extension-ui";

  if (element.matches("html, body")) return "root-element";

  if (element.closest(NAVIGATION_SELECTORS)) return "main-navigation";

  if (element.closest(SECURITY_NOTICE_SELECTORS)) return "security-notice";

  if (element.closest(EDITABLE_SELECTORS)) return "editable-area";

  if (element.closest(FORM_CONTROL_SELECTORS)) return "form-control";

  if (element.closest(PAYMENT_CONTAINER_SELECTORS)) return "payment-area";

  const form = element.closest("form");
  if (form) {
    if (form.matches(PAYMENT_CONTAINER_SELECTORS)) return "payment-area";
    if (form.querySelector(CREDIT_CARD_INPUT_SELECTORS)) return "payment-area";
    if (element.matches("form, fieldset")) return "form-control";
  }

  if (element.matches("form, fieldset, label")) return "form-control";

  return null;
}

export function isProtectedTarget(element: Element): boolean {
  return getProtectionReason(element) !== null;
}
