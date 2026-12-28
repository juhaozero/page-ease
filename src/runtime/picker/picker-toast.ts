import { translate } from "../../shared/i18n/messages";
import type { UiLanguage } from "../../shared/i18n/messages";
import type { UndoManager } from "../undo/undo-manager";

export interface PickerToastOptions {
  document: Document;
  language: UiLanguage;
  message: string;
  undoManager: UndoManager;
  canUndo: boolean;
  onClose?: () => void;
}

export function showPickerToast(options: PickerToastOptions): HTMLElement {
  const { document, language } = options;
  const existing = document.querySelector('[data-pageease-ui="toast"]');
  existing?.remove();

  const host = document.createElement("div");
  host.setAttribute("data-pageease-ui", "toast");
  host.style.position = "fixed";
  host.style.left = "50%";
  host.style.bottom = "20px";
  host.style.transform = "translateX(-50%)";
  host.style.zIndex = "2147483647";
  host.style.pointerEvents = "auto";

  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = `
    .toast {
      display: flex;
      align-items: center;
      gap: 12px;
      max-width: min(420px, calc(100vw - 32px));
      padding: 12px 16px;
      border-radius: 10px;
      background: #0f172a;
      color: #f8fafc;
      font: 14px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif;
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.3);
    }
    .message { flex: 1; }
    button {
      border: 1px solid rgba(255, 255, 255, 0.35);
      border-radius: 6px;
      padding: 4px 10px;
      background: transparent;
      color: inherit;
      font: inherit;
      cursor: pointer;
    }
    button:disabled { opacity: 0.5; cursor: default; }
  `;

  const container = document.createElement("div");
  container.className = "toast";
  container.setAttribute("role", "status");

  const message = document.createElement("span");
  message.className = "message";
  message.textContent = options.message;
  container.appendChild(message);

  if (options.canUndo) {
    const undoButton = document.createElement("button");
    undoButton.type = "button";
    undoButton.dataset.action = "undo";
    undoButton.textContent = translate(language, "pickerUndo");
    undoButton.addEventListener("click", () => {
      const result = options.undoManager.undoLast();
      if (result.status === "undone") {
        message.textContent = translate(language, "pickerUndone");
      } else if (result.status === "nothing-to-undo") {
        message.textContent = translate(language, "pickerNothingToUndo");
      } else {
        message.textContent = translate(language, "pickerUndoFailed");
      }
      undoButton.disabled = true;
    });
    container.appendChild(undoButton);
  }

  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.dataset.action = "close";
  closeButton.textContent = translate(language, "pickerClose");
  closeButton.addEventListener("click", () => {
    host.remove();
    options.onClose?.();
  });
  container.appendChild(closeButton);

  shadow.append(style, container);
  document.documentElement.appendChild(host);
  return host;
}
