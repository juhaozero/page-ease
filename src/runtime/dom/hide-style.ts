import { HIDE_ATTRIBUTE } from "./protection";

const HIDE_STYLE_ID = "pageease-hidden-style";

export function ensureHiddenStyle(document: Document): void {
  if (document.getElementById(HIDE_STYLE_ID)) return;

  const style = document.createElement("style");
  style.id = HIDE_STYLE_ID;
  style.textContent = `[${HIDE_ATTRIBUTE}="true"] { display: none !important; }`;

  const container = document.head ?? document.documentElement;
  container.appendChild(style);
}
