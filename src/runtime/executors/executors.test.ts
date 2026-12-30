// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import { executeAction } from "./execute-action";
import { executeHideElement } from "./hide-element";
import { executeRemoveElement } from "./remove-element";
import { executeRestoreContextMenu } from "./restore-context-menu";
import { executeRestoreCopy } from "./restore-copy";
import { executeRestoreScroll } from "./restore-scroll";
import { executeRestoreSelection } from "./restore-selection";
import { HIDE_ATTRIBUTE, getProtectionReason } from "../dom/protection";
import { UndoManager } from "../undo/undo-manager";
import type {
  InteractionRuleAction,
  SelectorRuleAction,
} from "../../rules/schema/rule-schema";

function selectorAction(
  type: "hide-element" | "remove-element",
  overrides: Partial<SelectorRuleAction> = {},
): SelectorRuleAction {
  return {
    id: "action-1",
    type,
    selector: ".target",
    enabled: true,
    maxMatches: 20,
    ...overrides,
  } as SelectorRuleAction;
}

function interactionAction(
  type:
    | "restore-selection"
    | "restore-copy"
    | "restore-context-menu"
    | "restore-scroll",
): InteractionRuleAction {
  return { id: `action-${type}`, type, enabled: true } as InteractionRuleAction;
}

beforeEach(() => {
  document.head.innerHTML = "";
  document.body.innerHTML = "";
  document.body.removeAttribute("style");
  document.documentElement.removeAttribute("style");
});

describe("target protection", () => {
  it("classifies dangerous targets from the rules specification", () => {
    document.body.innerHTML = `
      <nav id="nav"><a href="#">Home</a></nav>
      <form id="form"><input id="input" /><button id="button">Go</button></form>
      <div id="editable" contenteditable="true">text</div>
      <div class="ProseMirror" id="editor"><p>text</p></div>
      <form data-payment id="payment"><div id="payment-area"></div></form>
      <div role="alert" id="alert">Security notice</div>
      <div data-pageease-ui="picker" id="own"></div>
    `;

    expect(getProtectionReason(document.documentElement)).toBe("root-element");
    expect(getProtectionReason(document.body)).toBe("root-element");
    expect(getProtectionReason(document.getElementById("nav")!)).toBe(
      "main-navigation",
    );
    expect(getProtectionReason(document.querySelector("#nav a")!)).toBe(
      "main-navigation",
    );
    expect(getProtectionReason(document.getElementById("form")!)).toBe(
      "form-control",
    );
    expect(getProtectionReason(document.getElementById("input")!)).toBe(
      "form-control",
    );
    expect(getProtectionReason(document.getElementById("button")!)).toBe(
      "form-control",
    );
    expect(getProtectionReason(document.getElementById("editable")!)).toBe(
      "editable-area",
    );
    expect(getProtectionReason(document.querySelector("#editor p")!)).toBe(
      "editable-area",
    );
    expect(getProtectionReason(document.getElementById("payment")!)).toBe(
      "payment-area",
    );
    expect(getProtectionReason(document.getElementById("payment-area")!)).toBe(
      "payment-area",
    );
    expect(getProtectionReason(document.getElementById("alert")!)).toBe(
      "security-notice",
    );
    expect(getProtectionReason(document.getElementById("own")!)).toBe(
      "extension-ui",
    );
  });
});

describe("hide-element executor", () => {
  it("hides matching elements with PageEase marking and can be undone", () => {
    document.body.innerHTML = `<div class="target">Ad</div><div class="target">Ad 2</div>`;
    const undoManager = new UndoManager();
    const targets = Array.from(document.querySelectorAll(".target"));

    const result = executeHideElement(
      { document, undoManager, undoSource: "manual" },
      selectorAction("hide-element"),
      "rule-1",
    );

    expect(result).toMatchObject({
      ruleId: "rule-1",
      actionId: "action-1",
      status: "applied",
      code: "APPLIED",
      matchedCount: 2,
      modifiedCount: 2,
    });
    for (const target of targets) {
      expect(target.getAttribute(HIDE_ATTRIBUTE)).toBe("true");
    }
    expect(
      document.getElementById("pageease-hidden-style")?.textContent,
    ).toContain("display: none !important");
    expect(undoManager.size()).toBe(1);

    expect(undoManager.undoLast().status).toBe("undone");
    for (const target of targets) {
      expect(target.hasAttribute(HIDE_ATTRIBUTE)).toBe(false);
    }
  });

  it("skips protected elements and all-protected actions safely", () => {
    document.body.innerHTML = `
      <div class="target">Ad</div>
      <button class="target">Keep me</button>
    `;
    const undoManager = new UndoManager();
    const result = executeHideElement(
      { document, undoManager },
      selectorAction("hide-element"),
    );

    expect(result).toMatchObject({
      status: "applied",
      modifiedCount: 1,
      skippedProtectedCount: 1,
    });
    expect(document.querySelector("button")?.hasAttribute(HIDE_ATTRIBUTE)).toBe(
      false,
    );
    expect(document.querySelector("div")?.getAttribute(HIDE_ATTRIBUTE)).toBe(
      "true",
    );

    const allProtected = executeHideElement(
      { document, undoManager },
      selectorAction("hide-element", { selector: "button" }),
    );
    expect(allProtected).toMatchObject({
      status: "skipped",
      code: "ALL_TARGETS_PROTECTED",
    });
  });

  it("rejects oversize matches, missing targets, invalid selectors and disabled actions", () => {
    document.body.innerHTML = `<div class="target"></div><div class="target"></div>`;
    const context = { document, undoManager: new UndoManager() };

    expect(
      executeHideElement(
        context,
        selectorAction("hide-element", { maxMatches: 1 }),
      ),
    ).toMatchObject({
      status: "skipped",
      code: "MAX_MATCHES_EXCEEDED",
      matchedCount: 2,
    });
    expect(
      executeHideElement(
        context,
        selectorAction("hide-element", { selector: ".missing" }),
      ),
    ).toMatchObject({ status: "skipped", code: "NO_MATCHES" });
    expect(
      executeHideElement(
        context,
        selectorAction("hide-element", { selector: "div[" }),
      ),
    ).toMatchObject({ status: "failed", code: "INVALID_SELECTOR" });
    expect(
      executeHideElement(
        context,
        selectorAction("hide-element", { enabled: false }),
      ),
    ).toMatchObject({ status: "skipped", code: "ACTION_DISABLED" });
  });

  it("does not duplicate undo entries for already hidden elements", () => {
    document.body.innerHTML = `<div class="target"></div>`;
    const undoManager = new UndoManager();
    const context = { document, undoManager };
    const action = selectorAction("hide-element");

    expect(executeHideElement(context, action).status).toBe("applied");
    expect(executeHideElement(context, action)).toMatchObject({
      status: "skipped",
      code: "ALREADY_HIDDEN",
    });
    expect(undoManager.size()).toBe(1);
  });
});

describe("remove-element executor", () => {
  it("is disabled by default for automatic execution", () => {
    document.body.innerHTML = `<div class="target"></div>`;
    const result = executeRemoveElement(
      { document, undoManager: new UndoManager() },
      selectorAction("remove-element"),
    );

    expect(result).toMatchObject({
      status: "skipped",
      code: "REMOVE_ELEMENT_NOT_ALLOWED",
    });
    expect(document.querySelector(".target")).not.toBeNull();
  });

  it("removes and restores elements when explicitly allowed", () => {
    document.body.innerHTML = `<div id="before"></div><div class="target">X</div><div id="after"></div>`;
    const undoManager = new UndoManager();
    const result = executeRemoveElement(
      {
        document,
        undoManager,
        allowRemoveElement: true,
      },
      selectorAction("remove-element"),
    );

    expect(result).toMatchObject({
      status: "applied",
      code: "APPLIED",
      modifiedCount: 1,
    });
    expect(document.querySelector(".target")).toBeNull();
    expect(
      Array.from(document.body.childNodes).some((node) => node.nodeType === 8),
    ).toBe(true);

    expect(undoManager.undoLast().status).toBe("undone");
    expect(document.querySelector(".target")).not.toBeNull();
    expect(
      document.getElementById("before")?.nextElementSibling?.className,
    ).toBe("target");
  });

  it("protects dangerous targets even when allowed", () => {
    document.body.innerHTML = `<input class="target" /><div class="target"></div>`;
    const result = executeRemoveElement(
      {
        document,
        undoManager: new UndoManager(),
        allowRemoveElement: true,
      },
      selectorAction("remove-element"),
    );

    expect(result).toMatchObject({
      status: "applied",
      modifiedCount: 1,
      skippedProtectedCount: 1,
    });
    expect(document.querySelector("input")).not.toBeNull();
    expect(document.querySelector("div.target")).toBeNull();
  });
});

describe("restore-selection executor", () => {
  it("restores restricted containers without touching form controls and can undo", () => {
    document.body.innerHTML = `
      <div id="locked" style="user-select: none; color: red;">Text</div>
      <input id="field" style="user-select: none;" />
    `;
    const undoManager = new UndoManager();
    const locked = document.getElementById("locked") as HTMLElement;
    const originalStyle = locked.getAttribute("style");

    const result = executeRestoreSelection(
      { document, undoManager },
      interactionAction("restore-selection"),
    );

    expect(result).toMatchObject({
      status: "applied",
      modifiedCount: 1,
    });
    expect(locked.style.getPropertyValue("user-select")).toBe("text");
    expect(
      (document.getElementById("field") as HTMLElement).style.getPropertyValue(
        "user-select",
      ),
    ).toBe("none");

    undoManager.undoLast();
    expect(locked.getAttribute("style")).toBe(originalStyle);
  });

  it("skips when no restricted selection target exists", () => {
    document.body.innerHTML = `<p>Normal text</p>`;
    const result = executeRestoreSelection(
      { document, undoManager: new UndoManager() },
      interactionAction("restore-selection"),
    );
    expect(result).toMatchObject({
      status: "skipped",
      code: "NO_RESTRICTED_SELECTION_TARGETS",
    });
  });
});

describe("copy and context menu restoration", () => {
  it("restores copy events on normal content but passes protected fields through", () => {
    document.body.innerHTML = `<p id="text">Normal text</p><input id="password" type="password" />`;
    const undoManager = new UndoManager();
    const pageHandler = vi.fn((event: Event) => event.preventDefault());
    const inputHandler = vi.fn((event: Event) => event.preventDefault());
    document.getElementById("text")?.addEventListener("copy", pageHandler);
    document.getElementById("password")?.addEventListener("copy", inputHandler);

    const result = executeRestoreCopy(
      { document, undoManager },
      interactionAction("restore-copy"),
    );
    expect(result.status).toBe("applied");
    expect(undoManager.size()).toBe(1);

    const normalEvent = new Event("copy", {
      bubbles: true,
      cancelable: true,
    });
    document.getElementById("text")?.dispatchEvent(normalEvent);
    expect(pageHandler).not.toHaveBeenCalled();
    expect(normalEvent.defaultPrevented).toBe(false);

    const protectedEvent = new Event("copy", {
      bubbles: true,
      cancelable: true,
    });
    document.getElementById("password")?.dispatchEvent(protectedEvent);
    expect(inputHandler).toHaveBeenCalledTimes(1);
    expect(protectedEvent.defaultPrevented).toBe(true);

    undoManager.undoLast();
    const afterUndoEvent = new Event("copy", {
      bubbles: true,
      cancelable: true,
    });
    document.getElementById("text")?.dispatchEvent(afterUndoEvent);
    expect(pageHandler).toHaveBeenCalledTimes(1);
  });

  it("restores the context menu for normal targets and passes editors through", () => {
    document.body.innerHTML = `<div id="normal">Text</div><div id="editable" contenteditable="true">Edit</div>`;
    const undoManager = new UndoManager();
    const pageHandler = vi.fn((event: Event) => event.preventDefault());
    const editorHandler = vi.fn((event: Event) => event.preventDefault());
    document
      .getElementById("normal")
      ?.addEventListener("contextmenu", pageHandler);
    document
      .getElementById("editable")
      ?.addEventListener("contextmenu", editorHandler);

    const result = executeRestoreContextMenu(
      { document, undoManager },
      interactionAction("restore-context-menu"),
    );
    expect(result.status).toBe("applied");

    const normalEvent = new Event("contextmenu", {
      bubbles: true,
      cancelable: true,
    });
    document.getElementById("normal")?.dispatchEvent(normalEvent);
    expect(pageHandler).not.toHaveBeenCalled();

    const editorEvent = new Event("contextmenu", {
      bubbles: true,
      cancelable: true,
    });
    document.getElementById("editable")?.dispatchEvent(editorEvent);
    expect(editorHandler).toHaveBeenCalledTimes(1);

    undoManager.undoLast();
    const afterUndo = new Event("contextmenu", {
      bubbles: true,
      cancelable: true,
    });
    document.getElementById("normal")?.dispatchEvent(afterUndo);
    expect(pageHandler).toHaveBeenCalledTimes(1);
  });
});

describe("restore-scroll executor", () => {
  it("restores detected overflow locks and records the original inline style", () => {
    document.body.setAttribute("style", "overflow: hidden; color: blue;");
    const undoManager = new UndoManager();

    const result = executeRestoreScroll(
      { document, undoManager },
      interactionAction("restore-scroll"),
    );

    expect(result).toMatchObject({
      status: "applied",
      modifiedCount: 1,
    });
    expect(document.body.style.getPropertyValue("overflow")).toBe("auto");
    expect(undoManager.size()).toBe(1);

    undoManager.undoLast();
    expect(document.body.getAttribute("style")).toBe(
      "overflow: hidden; color: blue;",
    );
  });

  it("skips when no scroll lock exists or a dialog is still visible", () => {
    const noLock = executeRestoreScroll(
      { document, undoManager: new UndoManager() },
      interactionAction("restore-scroll"),
    );
    expect(noLock).toMatchObject({
      status: "skipped",
      code: "NO_SCROLL_LOCK",
    });

    // Hidden horizontal overflow is a common layout pattern, not a scroll lock.
    document.body.setAttribute("style", "overflow-x: hidden;");
    const horizontalOnly = executeRestoreScroll(
      { document, undoManager: new UndoManager() },
      interactionAction("restore-scroll"),
    );
    expect(horizontalOnly).toMatchObject({
      status: "skipped",
      code: "NO_SCROLL_LOCK",
    });

    document.body.setAttribute("style", "overflow: hidden;");
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.appendChild(dialog);
    vi.spyOn(dialog, "getBoundingClientRect").mockReturnValue({
      width: 200,
      height: 100,
      top: 0,
      left: 0,
      right: 200,
      bottom: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const blocked = executeRestoreScroll(
      { document, undoManager: new UndoManager() },
      interactionAction("restore-scroll"),
    );
    expect(blocked).toMatchObject({
      status: "skipped",
      code: "SCROLL_BLOCKED_BY_VISIBLE_DIALOG",
    });
    expect(document.body.style.getPropertyValue("overflow")).toBe("hidden");
  });
});

describe("executeAction dispatcher", () => {
  it("dispatches selector actions and isolates exceptions", () => {
    document.body.innerHTML = `<div class="target"></div>`;
    const result = executeAction(
      { document, undoManager: new UndoManager() },
      selectorAction("hide-element"),
      "rule-1",
    );
    expect(result.status).toBe("applied");

    const brokenDocument = {
      querySelectorAll() {
        throw new Error("unexpected failure");
      },
    } as unknown as Document;
    const failed = executeAction(
      { document: brokenDocument, undoManager: new UndoManager() },
      selectorAction("hide-element", { selector: ".x" }),
      "rule-1",
    );
    expect(failed).toMatchObject({
      ruleId: "rule-1",
      actionId: "action-1",
      status: "failed",
      code: "INVALID_SELECTOR",
    });
  });
});
