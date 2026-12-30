// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  pickerStateEvents,
  transitionPickerState,
} from "../../core/picker/picker-state";
import { HIDE_ATTRIBUTE } from "../dom/protection";
import type {
  SitePreferences,
  SitePreferencesPatch,
} from "../../shared/settings/settings";
import { UndoManager } from "../undo/undo-manager";
import {
  createElementPicker,
  createDefaultRuleId,
  type PickerRepository,
} from "./element-picker";
import { generateSelector } from "./selector-generator";

function clickElement(element: Element): void {
  element.dispatchEvent(
    new MouseEvent("click", { bubbles: true, cancelable: true }),
  );
}

function pointerMove(element: Element): void {
  element.dispatchEvent(
    new MouseEvent("pointermove", { bubbles: true, cancelable: true }),
  );
}

function findAction(
  root: ShadowRoot | null | undefined,
  action: string,
): HTMLButtonElement | null {
  return (
    root?.querySelector<HTMLButtonElement>(`button[data-action="${action}"]`) ??
    null
  );
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  document.head.innerHTML = "";
  document.body.innerHTML = "";
  document
    .querySelectorAll("[data-pageease-ui]")
    .forEach((node) => node.remove());
});

describe("picker state machine", () => {
  it("supports the documented transitions and rejects invalid ones", () => {
    expect(transitionPickerState("idle", "start")).toBe("selecting");
    expect(transitionPickerState("selecting", "select")).toBe("preview");
    expect(transitionPickerState("preview", "back")).toBe("selecting");
    expect(transitionPickerState("preview", "hide-once")).toBe("applied");
    expect(transitionPickerState("preview", "save-rule")).toBe("saved");
    expect(transitionPickerState("selecting", "cancel")).toBe("idle");
    expect(transitionPickerState("preview", "cancel")).toBe("idle");
    expect(transitionPickerState("idle", "hide-once")).toBeNull();
    expect(transitionPickerState("applied", "start")).toBeNull();
    expect(transitionPickerState("saved", "close")).toBe("idle");
    expect(pickerStateEvents.length).toBeGreaterThan(0);
  });
});

describe("selector generator", () => {
  it("prefers stable unique ids and excludes extension UI", () => {
    document.body.innerHTML = `
      <div id="login-overlay" class="overlay"></div>
      <div data-pageease-ui="picker"><span id="inside">x</span></div>
    `;
    const element = document.getElementById("login-overlay")!;
    expect(generateSelector(document, element)).toBe("#login-overlay");
    expect(
      generateSelector(document, document.getElementById("inside")!),
    ).toBeNull();
  });

  it("prefers stable data attributes over classes and avoids dynamic tokens", () => {
    document.body.innerHTML = `
      <div id="ember1234" class="css-1a2b3c overlay" data-testid="promo-banner"></div>
    `;
    const element = document.querySelector("div")!;
    expect(generateSelector(document, element)).toBe(
      'div[data-testid="promo-banner"]',
    );
  });

  it("uses stable class combinations or semantic attributes when unique", () => {
    document.body.innerHTML = `
      <div class="promo card" role="complementary" aria-label="Promotion"></div>
    `;
    const element = document.querySelector("div")!;
    expect(generateSelector(document, element)).toBe(
      'div[role="complementary"]',
    );

    const semantic = document.createElement("div");
    semantic.className = "card secondary";
    document.body.appendChild(semantic);
    expect(generateSelector(document, semantic)).toBe("div.card.secondary");
  });

  it("falls back to a bounded structural path without dynamic tokens", () => {
    document.body.innerHTML = `
      <section>
        <p id="ember1234">first</p>
        <p class="css-1a2b3c">second</p>
      </section>
    `;
    const target = document.querySelectorAll("p")[1]!;
    const selector = generateSelector(document, target);
    expect(selector).not.toBeNull();
    expect(selector).not.toContain("ember1234");
    expect(selector).not.toContain("css-1a2b3c");
    expect(document.querySelectorAll(selector!).length).toBe(1);
    expect(document.querySelector(selector!)).toBe(target);
  });

  it("escapes identifiers and ignores broad container ids", () => {
    document.body.innerHTML = `
      <div id="root"><span id="price:total">x</span></div>
    `;
    const span = document.querySelector("span")!;
    expect(generateSelector(document, span)).toBe("#price\\:total");
    expect(document.querySelector("#price\\:total")).toBe(span);

    const root = document.getElementById("root")!;
    const rootSelector = generateSelector(document, root);
    expect(rootSelector).not.toBe("#root");
    expect(document.querySelector(rootSelector!)).toBe(root);
  });

  it("builds bounded rule ids", () => {
    const id = createDefaultRuleId("EXAMPLE.com");
    expect(id).toMatch(/^manual-[a-z0-9-]+-[a-z0-9]+-[a-z0-9]+$/);
    expect(id.length).toBeLessThanOrEqual(100);
  });
});

describe("element picker", () => {
  const hostname = "example.com";

  function makeRepository(): PickerRepository & {
    savedRules: unknown[];
    sitePreferenceUpdates: Array<{
      hostname: string;
      patch: SitePreferencesPatch;
    }>;
  } {
    const savedRules: unknown[] = [];
    const sitePreferenceUpdates: Array<{
      hostname: string;
      patch: SitePreferencesPatch;
    }> = [];
    return {
      savedRules,
      sitePreferenceUpdates,
      async createUserRule(rule: unknown) {
        savedRules.push(rule);
        return { id: (rule as { id: string }).id };
      },
      async updateSitePreferences(
        host: string,
        patch: SitePreferencesPatch,
      ): Promise<SitePreferences> {
        sitePreferenceUpdates.push({ hostname: host, patch });
        return {
          hostname: host,
          enabled: true,
          configured: true,
          features: {
            restoreSelection: false,
            restoreCopy: false,
            restoreContextMenu: false,
            cleanupOverlays: patch.features?.cleanupOverlays === true,
          },
        };
      },
    };
  }

  it("highlights candidates, previews matches, hides once and supports undo", () => {
    document.body.innerHTML = `<div id="promo-banner" class="promo">Promo</div>`;
    const target = document.getElementById("promo-banner")!;
    const undoManager = new UndoManager();
    const repository = makeRepository();
    const onStateChange = vi.fn();
    const picker = createElementPicker({
      document,
      undoManager,
      repository,
      language: "en",
      hostname,
      onStateChange,
    });

    picker.start();
    expect(picker.getState()).toBe("selecting");
    const host = document.querySelector(
      '[data-pageease-ui="picker"]',
    ) as HTMLElement;
    expect(host).not.toBeNull();
    const shadow = host.shadowRoot!;

    pointerMove(target);
    const highlight = shadow.querySelector<HTMLElement>(
      '[data-role="highlight"]',
    );
    expect(highlight?.style.display).toBe("block");

    clickElement(target);
    expect(picker.getState()).toBe("preview");
    expect(picker.getPreview()).toMatchObject({
      tagName: "DIV",
      selector: "#promo-banner",
      matchCount: 1,
      blockedReason: null,
      canHideOnce: true,
      canSaveRule: true,
    });
    expect(shadow.textContent).not.toContain("#promo-banner");
    expect(shadow.textContent).not.toContain("DIV");
    expect(shadow.textContent).not.toContain("promo");
    expect(findAction(shadow, "hide-once")?.disabled).toBe(false);

    findAction(shadow, "hide-once")!.click();
    expect(picker.getState()).toBe("applied");
    expect(target.getAttribute(HIDE_ATTRIBUTE)).toBe("true");
    expect(document.querySelector('[data-pageease-ui="picker"]')).toBeNull();
    expect(onStateChange).toHaveBeenCalledWith("applied");

    const toast = document.querySelector(
      '[data-pageease-ui="toast"]',
    ) as HTMLElement;
    expect(toast).not.toBeNull();
    const undoButton = findAction(toast.shadowRoot, "undo")!;
    undoButton.click();
    expect(target.hasAttribute(HIDE_ATTRIBUTE)).toBe(false);
    expect(undoButton.disabled).toBe(true);

    findAction(toast.shadowRoot, "close")!.click();
    expect(document.querySelector('[data-pageease-ui="toast"]')).toBeNull();
  });

  it("cancels with Escape, returns from preview and blocks protected targets", () => {
    document.body.innerHTML = `
      <div id="normal" class="normal">Normal</div>
      <button id="important">Important action</button>
    `;
    const repo = makeRepository();
    const picker = createElementPicker({
      document,
      undoManager: new UndoManager(),
      repository: repo,
      language: "zh-CN",
      hostname,
    });

    picker.start();
    const host = document.querySelector(
      '[data-pageease-ui="picker"]',
    ) as HTMLElement;
    const shadow = host.shadowRoot!;

    clickElement(document.getElementById("normal")!);
    expect(picker.getState()).toBe("preview");

    findAction(shadow, "back")!.click();
    expect(picker.getState()).toBe("selecting");
    expect(picker.getPreview()).toBeNull();

    clickElement(document.getElementById("important")!);
    expect(picker.getState()).toBe("preview");
    expect(picker.getPreview()).toMatchObject({
      blockedReason: "protected-target",
      canHideOnce: false,
      canSaveRule: false,
    });
    expect(findAction(shadow, "hide-once")?.disabled).toBe(true);
    expect(findAction(shadow, "save-rule")?.disabled).toBe(true);

    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(picker.getState()).toBe("idle");
    expect(document.querySelector('[data-pageease-ui="picker"]')).toBeNull();
    expect(
      document.getElementById("important")?.hasAttribute(HIDE_ATTRIBUTE),
    ).toBe(false);
  });

  it("blocks overly broad selectors and selectors touching protected elements", () => {
    document.body.innerHTML = `
      <div class="item">1</div><div class="item">2</div>
      <button class="item">Protected</button>
    `;
    const picker = createElementPicker({
      document,
      undoManager: new UndoManager(),
      repository: makeRepository(),
      language: "en",
      hostname,
      generateSelector: () => ".item",
    });
    picker.start();
    clickElement(document.querySelector(".item")!);
    expect(picker.getPreview()).toMatchObject({
      selector: ".item",
      matchCount: 3,
      protectedMatchCount: 1,
      blockedReason: "protected-matches",
      canHideOnce: false,
      canSaveRule: false,
    });
    picker.stop();
    expect(picker.getState()).toBe("idle");

    document.body.innerHTML = Array.from(
      { length: 21 },
      (_, index) => `<div class="item">${index}</div>`,
    ).join("");
    const broadPicker = createElementPicker({
      document,
      undoManager: new UndoManager(),
      repository: makeRepository(),
      language: "en",
      hostname,
      generateSelector: () => ".item",
    });
    broadPicker.start();
    clickElement(document.querySelector(".item")!);
    expect(broadPicker.getPreview()).toMatchObject({
      matchCount: 21,
      blockedReason: "selector-too-broad",
      canSaveRule: false,
    });
    broadPicker.stop();
  });

  it("saves a host-wide local rule, hides the selection and reports failures", async () => {
    document.body.innerHTML = `<div id="ad-banner" class="ad-banner">Ad</div>`;
    const target = document.getElementById("ad-banner")!;
    const repository = makeRepository();
    const onRuleSaved = vi.fn();
    const undoManager = new UndoManager();
    const picker = createElementPicker({
      document,
      undoManager,
      repository,
      language: "en",
      hostname,
      createRuleId: () => "manual-example-test",
      onRuleSaved,
    });

    picker.start();
    const shadow = (
      document.querySelector('[data-pageease-ui="picker"]') as HTMLElement
    ).shadowRoot!;
    clickElement(target);
    findAction(shadow, "save-rule")!.click();
    await flush();

    expect(picker.getState()).toBe("saved");
    expect(repository.sitePreferenceUpdates).toEqual([
      {
        hostname,
        patch: { features: { cleanupOverlays: true } },
      },
    ]);
    expect(repository.savedRules).toHaveLength(1);
    expect(repository.savedRules[0]).toMatchObject({
      schemaVersion: 1,
      id: "manual-example-test",
      matches: [{ host: hostname, includeSubdomains: false }],
      actions: [
        {
          id: "hide-selected",
          type: "hide-element",
          selector: "#ad-banner",
          enabled: true,
        },
      ],
    });
    expect(target.getAttribute(HIDE_ATTRIBUTE)).toBe("true");
    expect(onRuleSaved).toHaveBeenCalledWith("manual-example-test");
    expect(document.querySelector('[data-pageease-ui="toast"]')).not.toBeNull();

    // Saving failure leaves the preview open and does not hide the element.
    document.body.innerHTML = `<div id="ad-banner-2" class="ad-2">Ad 2</div>`;
    const failingPicker = createElementPicker({
      document,
      undoManager,
      repository: {
        ...makeRepository(),
        async createUserRule() {
          throw new Error("storage failed");
        },
      },
      language: "en",
      hostname,
    });
    failingPicker.start();
    const failingShadow = (
      document.querySelector('[data-pageease-ui="picker"]') as HTMLElement
    ).shadowRoot!;
    clickElement(document.getElementById("ad-banner-2")!);
    findAction(failingShadow, "save-rule")!.click();
    await flush();
    expect(failingPicker.getState()).toBe("preview");
    expect(
      document.getElementById("ad-banner-2")?.hasAttribute(HIDE_ATTRIBUTE),
    ).toBe(false);
    expect(failingShadow.querySelector(".error")?.textContent).toContain(
      "Couldn't save the rule",
    );
    failingPicker.stop();

    // If enabling the matching site feature fails, no rule is stored.
    document.body.innerHTML = `<div id="ad-banner-3" class="ad-3">Ad 3</div>`;
    const blockedRepository = makeRepository();
    const blockedPicker = createElementPicker({
      document,
      undoManager: new UndoManager(),
      repository: {
        ...blockedRepository,
        async updateSitePreferences() {
          throw new Error("storage failed");
        },
      },
      language: "en",
      hostname,
    });
    blockedPicker.start();
    const blockedShadow = (
      document.querySelector('[data-pageease-ui="picker"]') as HTMLElement
    ).shadowRoot!;
    clickElement(document.getElementById("ad-banner-3")!);
    findAction(blockedShadow, "save-rule")!.click();
    await flush();
    expect(blockedPicker.getState()).toBe("preview");
    expect(blockedRepository.savedRules).toHaveLength(0);
    expect(
      document.getElementById("ad-banner-3")?.hasAttribute(HIDE_ATTRIBUTE),
    ).toBe(false);
    expect(blockedShadow.querySelector(".error")?.textContent).toContain(
      "Couldn't save the rule",
    );
    blockedPicker.stop();
  });
});
