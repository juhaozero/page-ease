import { executeHideElement } from "../executors/hide-element";
import { getProtectionReason, type ProtectionReason } from "../dom/protection";
import { querySelectorAllSafe, isElement } from "../dom/selector-utils";
import {
  transitionPickerState,
  type PickerEventName,
  type PickerStateName,
} from "../../core/picker/picker-state";
import {
  DEFAULT_MAX_MATCHES,
  validateSiteRule,
} from "../../rules/schema/rule-schema";
import type { UiLanguage } from "../../shared/i18n/messages";
import { translate } from "../../shared/i18n/messages";
import type {
  SitePreferences,
  SitePreferencesPatch,
} from "../../shared/settings/settings";
import type { UndoManager } from "../undo/undo-manager";
import { showPickerToast } from "./picker-toast";
import { generateSelector } from "./selector-generator";

export type PickerBlockedReason =
  | "protected-target"
  | "no-selector"
  | "selector-too-broad"
  | "protected-matches";

export interface PickerPreview {
  tagName: string;
  id: string | null;
  className: string;
  width: number;
  height: number;
  selector: string | null;
  matchCount: number;
  protectedMatchCount: number;
  protectionReason: ProtectionReason | null;
  blockedReason: PickerBlockedReason | null;
  canHideOnce: boolean;
  canSaveRule: boolean;
}

export interface PickerRepository {
  createUserRule(rule: unknown): Promise<unknown>;
  updateSitePreferences(
    hostname: string,
    patch: SitePreferencesPatch,
  ): Promise<SitePreferences>;
}

export interface ElementPickerOptions {
  document: Document;
  undoManager: UndoManager;
  repository: PickerRepository;
  language: UiLanguage;
  hostname: string;
  createRuleId?: () => string;
  generateSelector?: typeof generateSelector;
  onStateChange?: (state: PickerStateName) => void;
  onRuleSaved?: (ruleId: string) => void;
}

export interface ElementPicker {
  start(): void;
  stop(): void;
  getState(): PickerStateName;
  getPreview(): PickerPreview | null;
}

const HOST_TAG = "picker";
const HIGHLIGHT_ROLE = "highlight";
const PANEL_ROLE = "panel";

export function createElementPicker(
  options: ElementPickerOptions,
): ElementPicker {
  const { document } = options;
  const view = document.defaultView;

  let state: PickerStateName = "idle";
  let host: HTMLElement | null = null;
  let shadow: ShadowRoot | null = null;
  let highlight: HTMLElement | null = null;
  let panel: HTMLElement | null = null;
  let hoveredElement: Element | null = null;
  let selectedElement: Element | null = null;
  let preview: PickerPreview | null = null;
  let previewError: string | null = null;
  let busy = false;

  const t = (key: Parameters<typeof translate>[1]) =>
    translate(options.language, key);

  function setState(next: PickerStateName): void {
    state = next;
    options.onStateChange?.(state);
  }

  function transition(event: PickerEventName): boolean {
    const next = transitionPickerState(state, event);
    if (!next) return false;
    setState(next);
    return true;
  }

  function start(): void {
    if (state === "selecting" || state === "preview") return;
    if (state === "applied" || state === "saved") {
      const closed = transitionPickerState(state, "close");
      if (closed === "idle") setState("idle");
    }
    if (!transition("start")) return;

    previewError = null;
    hoveredElement = null;
    selectedElement = null;
    preview = null;
    buildUi();
    attachListeners();
    render();
  }

  function stop(): void {
    cleanupUi();
    if (state === "selecting" || state === "preview") {
      setState("idle");
    }
  }

  function buildUi(): void {
    host = document.createElement("div");
    host.setAttribute("data-pageease-ui", HOST_TAG);
    host.style.position = "fixed";
    host.style.inset = "0";
    host.style.zIndex = "2147483646";
    host.style.pointerEvents = "none";

    shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = `
      .highlight {
        position: fixed;
        display: none;
        box-sizing: border-box;
        border: 2px solid #2563eb;
        background: rgba(37, 99, 235, 0.12);
        pointer-events: none;
        z-index: 1;
      }
      .panel {
        position: fixed;
        left: 50%;
        bottom: 16px;
        width: min(380px, calc(100vw - 32px));
        box-sizing: border-box;
        padding: 14px 16px 16px;
        border-radius: 12px;
        border: 1px solid #94a3b8;
        border-top: 4px solid #2563eb;
        background: #ffffff;
        color: #0f172a;
        font: 13px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif;
        box-shadow:
          0 16px 44px rgba(15, 23, 42, 0.3),
          0 2px 8px rgba(15, 23, 42, 0.12);
        pointer-events: auto;
        transform: translateX(-50%);
      }
      .panel-title {
        margin: 0 0 6px;
        font-size: 15px;
        font-weight: 700;
        line-height: 1.35;
      }
      .hint { margin: 0 0 12px; color: #334155; }
      .info { display: grid; grid-template-columns: auto 1fr; gap: 4px 10px; margin: 0 0 10px; }
      .info dt { color: #64748b; }
      .info dd { margin: 0; overflow-wrap: anywhere; }
      .warning { margin: 0 0 10px; color: #b45309; }
      .error { margin: 0 0 10px; color: #b91c1c; }
      .actions { display: flex; flex-wrap: wrap; gap: 8px; }
      button {
        min-height: 34px;
        border: 1px solid #94a3b8;
        border-radius: 8px;
        padding: 7px 12px;
        background: #f8fafc;
        color: #0f172a;
        font: inherit;
        font-weight: 500;
        cursor: pointer;
        transition:
          background-color 140ms ease,
          border-color 140ms ease;
      }
      button:hover:not(:disabled) { background: #eef2f7; border-color: #64748b; }
      button:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }
      button.primary { border-color: #1d4ed8; background: #1d4ed8; color: #ffffff; }
      button.primary:hover:not(:disabled) { background: #1e40af; border-color: #1e40af; }
      button:disabled { opacity: 0.5; cursor: not-allowed; }
      button[data-action="cancel"] {
        border-color: #64748b;
        background: #f1f5f9;
        font-weight: 600;
      }
      .panel[data-state="selecting"] .actions { display: block; }
      .panel[data-state="selecting"] button[data-action="cancel"] {
        width: 100%;
        min-height: 38px;
        border-color: #0f172a;
        background: #0f172a;
        color: #ffffff;
        font-weight: 600;
      }
      .panel[data-state="selecting"] button[data-action="cancel"]:hover:not(:disabled) {
        border-color: #1e293b;
        background: #1e293b;
      }
      @media (prefers-reduced-motion: reduce) {
        button { transition: none; }
      }
    `;

    highlight = document.createElement("div");
    highlight.className = "highlight";
    highlight.dataset.role = HIGHLIGHT_ROLE;

    panel = document.createElement("div");
    panel.className = "panel";
    panel.dataset.role = PANEL_ROLE;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", t("pickerTitle"));

    shadow.append(style, highlight, panel);
    shadow.addEventListener("click", onShadowClick);
    document.documentElement.appendChild(host);
  }

  function render(): void {
    if (!panel) return;
    panel.dataset.state = state;
    panel.replaceChildren();

    const title = createNode("p", "panel-title", t("pickerTitle"));
    panel.appendChild(title);

    if (state === "selecting") {
      panel.appendChild(createNode("p", "hint", t("pickerHint")));
      const actions = createNode("div", "actions");
      actions.appendChild(createButton(t("pickerStop"), "cancel", false));
      panel.appendChild(actions);
      return;
    }

    if (state !== "preview" || !preview) return;

    panel.appendChild(createNode("p", "hint", t("pickerSelectionSummary")));
    const info = document.createElement("dl");
    info.className = "info";
    appendInfoRow(
      info,
      t("pickerSize"),
      `${preview.width} × ${preview.height}`,
    );
    appendInfoRow(info, t("pickerMatches"), String(preview.matchCount));
    panel.appendChild(info);

    if (preview.blockedReason) {
      panel.appendChild(
        createNode("p", "warning", t(blockedReasonKey(preview.blockedReason))),
      );
    }
    if (previewError) {
      const errorNode = createNode("p", "error", previewError);
      errorNode.setAttribute("role", "alert");
      panel.appendChild(errorNode);
    }

    const actions = createNode("div", "actions");
    const blocked = preview.blockedReason !== null;
    actions.appendChild(
      createButton(t("pickerHideOnce"), "hide-once", "true", blocked || busy),
    );
    actions.appendChild(
      createButton(
        t("pickerSaveRule"),
        "save-rule",
        "primary",
        blocked || busy,
      ),
    );
    actions.appendChild(createButton(t("pickerBack"), "back", false, busy));
    actions.appendChild(createButton(t("pickerCancel"), "cancel", false, busy));
    panel.appendChild(actions);
  }

  function selectElement(element: Element): void {
    selectedElement = element;
    preview = buildPreview(element);
    previewError = null;
    updateHighlight(element);
    if (!transition("select")) return;
    render();
  }

  function buildPreview(element: Element): PickerPreview {
    const rect = element.getBoundingClientRect();
    const protectionReason = getProtectionReason(element);
    const selector = (options.generateSelector ?? generateSelector)(
      document,
      element,
    );
    let matchCount = 0;
    let protectedMatchCount = 0;

    if (selector) {
      const matches = querySelectorAllSafe(document, selector);
      if (matches) {
        matchCount = matches.length;
        protectedMatchCount = matches.filter(
          (match) => getProtectionReason(match) !== null,
        ).length;
      }
    }

    let blockedReason: PickerBlockedReason | null = null;
    if (protectionReason) blockedReason = "protected-target";
    else if (!selector || matchCount === 0) blockedReason = "no-selector";
    else if (matchCount > DEFAULT_MAX_MATCHES)
      blockedReason = "selector-too-broad";
    else if (protectedMatchCount > 0) blockedReason = "protected-matches";

    return {
      tagName: element.tagName,
      id: element.getAttribute("id"),
      className: element.getAttribute("class") ?? "",
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      selector,
      matchCount,
      protectedMatchCount,
      protectionReason,
      blockedReason,
      canHideOnce: blockedReason === null,
      canSaveRule: blockedReason === null,
    };
  }

  function backToSelecting(): void {
    if (state !== "preview") return;
    if (!transition("back")) return;
    selectedElement = null;
    preview = null;
    previewError = null;
    if (hoveredElement) updateHighlight(hoveredElement);
    else hideHighlight();
    render();
  }

  function confirmHideOnce(): void {
    if (state !== "preview" || !preview || preview.blockedReason) return;
    const result = applyHide(preview.selector);
    if (result !== "applied") {
      previewError = t("pickerHideFailed");
      render();
      return;
    }

    cleanupUi();
    if (!transition("hide-once")) return;
    showPickerToast({
      document,
      language: options.language,
      message: t("pickerHiddenToast"),
      undoManager: options.undoManager,
      canUndo: true,
    });
  }

  async function confirmSaveRule(): Promise<void> {
    if (state !== "preview" || !preview || preview.blockedReason || busy) {
      return;
    }
    const selector = preview.selector;
    if (!selector) return;

    busy = true;
    previewError = null;
    render();

    const ruleId = (
      options.createRuleId ?? (() => createDefaultRuleId(options.hostname))
    )();
    const rawRule = {
      schemaVersion: 1,
      id: ruleId,
      name: `${t("pickerRuleName")} (${options.hostname})`,
      version: "1.0.0",
      matches: [{ host: options.hostname }],
      enabledByDefault: false,
      riskLevel: "low",
      actions: [
        {
          id: "hide-selected",
          type: "hide-element",
          selector,
          enabled: true,
        },
      ],
    };

    const validated = validateSiteRule(rawRule);
    if (!validated.rule || validated.diagnostics.length > 0) {
      busy = false;
      previewError = t("pickerSaveFailed");
      render();
      return;
    }

    try {
      // Saved hide rules only run when the matching site feature is on, so
      // turn it on for this site before persisting the rule.
      await options.repository.updateSitePreferences(options.hostname, {
        features: { cleanupOverlays: true },
      });
      await options.repository.createUserRule(validated.rule);
    } catch {
      busy = false;
      previewError = t("pickerSaveFailed");
      render();
      return;
    }

    const hideResult = applyHide(selector);
    busy = false;
    cleanupUi();
    if (!transition("save-rule")) return;
    options.onRuleSaved?.(ruleId);
    showPickerToast({
      document,
      language: options.language,
      message: t(
        hideResult === "applied"
          ? "pickerSavedToast"
          : "pickerSavedNotHiddenToast",
      ),
      undoManager: options.undoManager,
      canUndo: hideResult === "applied",
    });
  }

  function applyHide(selector: string | null): "applied" | "failed" {
    if (!selector) return "failed";
    const result = executeHideElement(
      {
        document,
        undoManager: options.undoManager,
        undoSource: "manual",
      },
      {
        id: "picker-hide",
        type: "hide-element",
        selector,
        enabled: true,
        maxMatches: DEFAULT_MAX_MATCHES,
      },
    );
    return result.status === "applied" ? "applied" : "failed";
  }

  function onShadowClick(event: Event): void {
    const target = findActionElement(event);
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    const action = target.dataset.action;
    if (action === "cancel") stop();
    else if (action === "back") backToSelecting();
    else if (action === "hide-once") confirmHideOnce();
    else if (action === "save-rule") void confirmSaveRule();
  }

  function onPointerMove(event: Event): void {
    if (state !== "selecting") return;
    const element = getPageElement(event);
    if (!element) return;
    hoveredElement = element;
    updateHighlight(element);
  }

  function onClick(event: MouseEvent): void {
    if (isOwnUiEvent(event)) return;
    if (state === "selecting") {
      const element = getPageElement(event);
      if (!element) return;
      event.preventDefault();
      event.stopPropagation();
      selectElement(element);
      return;
    }
    if (state === "preview") {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  function onMouseDown(event: MouseEvent): void {
    if (isOwnUiEvent(event)) return;
    if (state === "selecting" || state === "preview") {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key !== "Escape") return;
    if (state !== "selecting" && state !== "preview") return;
    event.preventDefault();
    event.stopPropagation();
    stop();
  }

  function onViewportChange(): void {
    if (state === "selecting" && hoveredElement?.isConnected) {
      updateHighlight(hoveredElement);
    } else if (state === "preview" && selectedElement?.isConnected) {
      updateHighlight(selectedElement);
    } else if (state === "preview") {
      hideHighlight();
    }
  }

  function getPageElement(event: Event): Element | null {
    const target = event.target;
    if (!isElement(target)) return null;
    if (target.closest("[data-pageease-ui]")) return null;
    return target;
  }

  function isOwnUiEvent(event: Event): boolean {
    return event
      .composedPath()
      .some(
        (node) =>
          isElement(node) &&
          (node.hasAttribute("data-pageease-ui") || node === host),
      );
  }

  function attachListeners(): void {
    document.addEventListener("pointermove", onPointerMove, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("mousedown", onMouseDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    view?.addEventListener("scroll", onViewportChange, true);
    view?.addEventListener("resize", onViewportChange, true);
  }

  function cleanupUi(): void {
    document.removeEventListener("pointermove", onPointerMove, true);
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("mousedown", onMouseDown, true);
    document.removeEventListener("keydown", onKeyDown, true);
    view?.removeEventListener("scroll", onViewportChange, true);
    view?.removeEventListener("resize", onViewportChange, true);
    host?.remove();
    host = null;
    shadow = null;
    highlight = null;
    panel = null;
    hoveredElement = null;
    selectedElement = null;
  }

  function updateHighlight(element: Element): void {
    if (!highlight) return;
    const rect = element.getBoundingClientRect();
    highlight.style.display = "block";
    highlight.style.left = `${rect.left}px`;
    highlight.style.top = `${rect.top}px`;
    highlight.style.width = `${rect.width}px`;
    highlight.style.height = `${rect.height}px`;
  }

  function hideHighlight(): void {
    if (highlight) highlight.style.display = "none";
  }

  function appendInfoRow(
    list: HTMLElement,
    label: string,
    value: string,
  ): void {
    list.appendChild(createNode("dt", "", label));
    list.appendChild(createNode("dd", "", value));
  }

  function createNode(tag: string, className: string, text = ""): HTMLElement {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.textContent = text;
    return node;
  }

  function createButton(
    label: string,
    action: string,
    variant: string | false,
    disabled = false,
  ): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.action = action;
    button.textContent = label;
    if (variant) button.className = variant;
    button.disabled = disabled;
    return button;
  }

  function findActionElement(event: Event): HTMLElement | null {
    const path = event.composedPath();
    for (const node of path) {
      if (isElement(node) && node.hasAttribute("data-action")) {
        return node as HTMLElement;
      }
    }
    const target = event.target;
    if (isElement(target) && target.hasAttribute("data-action")) {
      return target as HTMLElement;
    }
    return null;
  }

  return {
    start,
    stop,
    getState: () => state,
    getPreview: () => preview,
  };
}

export function createDefaultRuleId(hostname: string): string {
  const hostPart = hostname
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  const suffix = `${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;
  return `manual-${hostPart || "site"}-${suffix}`.slice(0, 100);
}

function blockedReasonKey(
  reason: PickerBlockedReason,
): Parameters<typeof translate>[1] {
  switch (reason) {
    case "protected-target":
      return "pickerBlockedProtected";
    case "selector-too-broad":
      return "pickerBlockedTooBroad";
    case "protected-matches":
      return "pickerBlockedProtectedMatches";
    case "no-selector":
      return "pickerBlockedNoSelector";
  }
}
