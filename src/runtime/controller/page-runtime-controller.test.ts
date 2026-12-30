// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createStorageRepository,
  type LocalStorageArea,
  type StorageRepository,
} from "../../platform/storage/storage-repository";
import { HIDE_ATTRIBUTE } from "../dom/protection";
import { createPageRuntimeController } from "./page-runtime-controller";

class MemoryStorage implements LocalStorageArea {
  readonly data: Record<string, unknown> = {};

  async get(keys: string[]): Promise<Record<string, unknown>> {
    return Object.fromEntries(
      keys.flatMap((key) => (key in this.data ? [[key, this.data[key]]] : [])),
    );
  }

  async set(items: Record<string, unknown>): Promise<void> {
    Object.assign(this.data, items);
  }
}

function manualRule(selector: string, id = "user-rule") {
  return {
    schemaVersion: 1,
    id,
    name: "Manual rule",
    version: "1.0.0",
    matches: [{ host: "example.com" }],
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
}

function createEnabledRepository(): StorageRepository {
  return createStorageRepository(new MemoryStorage());
}

beforeEach(() => {
  document.head.innerHTML = "";
  document.body.innerHTML = "";
  document
    .querySelectorAll("[data-pageease-ui]")
    .forEach((node) => node.remove());
});

describe("page runtime controller", () => {
  it("applies saved user rules only when the three switches allow it", async () => {
    document.body.innerHTML = `<div class="ad-banner">Ad</div><div class="keep">Keep</div>`;
    const repository = createEnabledRepository();
    await repository.updateSettings({
      enabled: true,
      manualRulesEnabled: true,
    });
    await repository.updateSitePreferences("example.com", {
      enabled: true,
      features: { cleanupOverlays: true },
    });
    await repository.createUserRule(manualRule(".ad-banner"));

    const controller = createPageRuntimeController({
      document,
      repository,
      url: "https://example.com/article",
    });

    const summary = await controller.activate();
    expect(summary).toMatchObject({
      connected: true,
      runtimeEnabled: true,
      appliedRuleIds: ["user-rule"],
      undoAvailable: true,
    });
    expect(summary.results).toEqual([
      expect.objectContaining({
        ruleId: "user-rule",
        actionId: "hide-selected",
        status: "applied",
        code: "APPLIED",
      }),
    ]);
    expect(
      document.querySelector(".ad-banner")?.getAttribute(HIDE_ATTRIBUTE),
    ).toBe("true");
    expect(document.querySelector(".keep")?.hasAttribute(HIDE_ATTRIBUTE)).toBe(
      false,
    );

    // Refreshing restores the previous rule-applied changes before re-running.
    await controller.refresh();
    expect(controller.getSummary().appliedRuleIds).toEqual(["user-rule"]);
    expect(
      document.querySelector(".ad-banner")?.getAttribute(HIDE_ATTRIBUTE),
    ).toBe("true");

    await repository.updateSitePreferences("example.com", {
      features: { cleanupOverlays: false },
    });
    const featureDisabled = await controller.refresh();
    expect(featureDisabled.appliedRuleIds).toEqual([]);
    expect(
      document.querySelector(".ad-banner")?.hasAttribute(HIDE_ATTRIBUTE),
    ).toBe(false);

    await repository.updateSitePreferences("example.com", {
      features: { cleanupOverlays: true },
    });
    await controller.refresh();
    await repository.updateSettings({ manualRulesEnabled: false });
    const disabled = await controller.refresh();
    expect(disabled.appliedRuleIds).toEqual([]);
    expect(
      document.querySelector(".ad-banner")?.hasAttribute(HIDE_ATTRIBUTE),
    ).toBe(false);
  });

  it("undoes rule modifications when the site or global switch is disabled", async () => {
    document.body.innerHTML = `<div class="ad-banner">Ad</div>`;
    const repository = createEnabledRepository();
    await repository.updateSettings({
      enabled: true,
      manualRulesEnabled: true,
    });
    await repository.updateSitePreferences("example.com", {
      enabled: true,
      features: { cleanupOverlays: true },
    });
    await repository.createUserRule(manualRule(".ad-banner"));
    const controller = createPageRuntimeController({
      document,
      repository,
      url: "https://example.com/",
    });

    await controller.activate();
    expect(
      document.querySelector(".ad-banner")?.getAttribute(HIDE_ATTRIBUTE),
    ).toBe("true");

    await repository.updateSitePreferences("example.com", { enabled: false });
    const siteDisabled = await controller.refresh();
    expect(siteDisabled.runtimeEnabled).toBe(false);
    expect(
      document.querySelector(".ad-banner")?.hasAttribute(HIDE_ATTRIBUTE),
    ).toBe(false);

    await repository.updateSitePreferences("example.com", { enabled: true });
    await controller.refresh();
    await repository.updateSettings({ enabled: false });
    const globalDisabled = await controller.refresh();
    expect(globalDisabled.runtimeEnabled).toBe(false);
    expect(
      document.querySelector(".ad-banner")?.hasAttribute(HIDE_ATTRIBUTE),
    ).toBe(false);
  });

  it("records safe execution logs only when enabled", async () => {
    document.body.innerHTML = `<div class="ad-banner">Ad</div>`;
    const repository = createEnabledRepository();
    await repository.updateSettings({
      enabled: true,
      manualRulesEnabled: true,
    });
    await repository.updateSitePreferences("example.com", {
      enabled: true,
      features: { cleanupOverlays: true },
    });
    await repository.createUserRule(manualRule(".ad-banner"));

    const controller = createPageRuntimeController({
      document,
      repository,
      url: "https://example.com/article?secret=value",
      now: () => 123456,
    });

    await controller.activate();
    expect(await repository.getExecutionLogs()).toEqual([]);

    await repository.updateSettings({ executionLogsEnabled: true });
    await controller.refresh();

    expect(await repository.getExecutionLogs()).toEqual([
      {
        timestamp: 123456,
        host: "example.com",
        ruleId: "user-rule",
        actionId: "hide-selected",
        status: "applied",
        code: "APPLIED",
      },
    ]);
  });

  it("keeps running page rules when log storage fails", async () => {
    document.body.innerHTML = `<div class="ad-banner">Ad</div>`;
    const base = createEnabledRepository();
    await base.updateSettings({
      enabled: true,
      manualRulesEnabled: true,
      executionLogsEnabled: true,
    });
    await base.updateSitePreferences("example.com", {
      enabled: true,
      features: { cleanupOverlays: true },
    });
    await base.createUserRule(manualRule(".ad-banner"));
    const repository = {
      ...base,
      appendExecutionLogs: vi.fn(async () => {
        throw new Error("disk full");
      }),
    } as StorageRepository;

    const controller = createPageRuntimeController({
      document,
      repository,
      url: "https://example.com/",
    });
    const summary = await controller.activate();
    expect(summary.appliedRuleIds).toEqual(["user-rule"]);
    expect(repository.appendExecutionLogs).toHaveBeenCalled();
  });

  it("applies a rule saved from the picker flow after a fresh activation", async () => {
    document.body.innerHTML = `<div id="promo-banner">Promo</div>`;
    const repository = createEnabledRepository();
    await repository.updateSettings({
      enabled: true,
      manualRulesEnabled: true,
    });
    await repository.updateSitePreferences("example.com", {
      enabled: true,
      features: { cleanupOverlays: true },
    });
    await repository.createUserRule({
      ...manualRule("#promo-banner", "manual-example-test"),
      name: "Manual hide on this site (example.com)",
    });

    // Simulate a fresh page load with a new document and controller.
    document.body.innerHTML = `<div id="promo-banner">Promo</div>`;
    const controller = createPageRuntimeController({
      document,
      repository,
      url: "https://example.com/home",
    });
    const summary = await controller.activate();
    expect(summary.appliedRuleIds).toEqual(["manual-example-test"]);
    expect(
      document.getElementById("promo-banner")?.getAttribute(HIDE_ATTRIBUTE),
    ).toBe("true");
  });

  it("auto-hides only high-confidence blocking overlays when auto mode and auto repair are enabled", async () => {
    document.body.innerHTML = `
      <main>Article</main>
      <div id="promo-overlay" class="promo-overlay" style="position: fixed; z-index: 9999;"></div>
      <div id="floating-banner" class="download-banner" style="position: fixed; z-index: 500;">Download the app</div>
    `;
    const fullRect = {
      left: 0,
      top: 0,
      width: 1024,
      height: 768,
      right: 1024,
      bottom: 768,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    };
    const overlay = document.getElementById("promo-overlay")!;
    const banner = document.getElementById("floating-banner")!;
    vi.spyOn(overlay, "getBoundingClientRect").mockReturnValue(fullRect);
    vi.spyOn(banner, "getBoundingClientRect").mockReturnValue({
      ...fullRect,
      top: 720,
      bottom: 768,
      height: 48,
      y: 720,
      width: 1024,
    });

    const repository = createEnabledRepository();
    await repository.updateSettings({
      enabled: true,
      autoModeEnabled: true,
      autoRepairEnabled: true,
      language: "en",
    });

    const controller = createPageRuntimeController({
      document,
      repository,
      url: "https://example.com/",
    });

    const summary = await controller.activate();

    // Unconfigured site inherits enabled in auto mode.
    expect(summary).toMatchObject({
      runtimeEnabled: true,
      undoAvailable: true,
    });
    expect(overlay.getAttribute(HIDE_ATTRIBUTE)).toBe("true");
    expect(banner.hasAttribute(HIDE_ATTRIBUTE)).toBe(false);
    expect(summary.results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          actionId: "detector-candidate-1",
          status: "applied",
          code: "APPLIED",
        }),
      ]),
    );
    expect(summary.candidates).toEqual([
      expect.objectContaining({
        kind: "floating-component",
        confidence: "medium",
        autoEligible: false,
      }),
    ]);

    // Auto-hidden candidates still go through the undo stack.
    expect(controller.undoLast()).toEqual({ status: "undone" });
    expect(overlay.hasAttribute(HIDE_ATTRIBUTE)).toBe(false);
  });

  it("does not auto-hide when auto mode is off, auto repair is off, or the site is paused", async () => {
    document.body.innerHTML = `
      <div id="promo-overlay" class="promo-overlay" style="position: fixed; z-index: 9999;"></div>
    `;
    const overlay = document.getElementById("promo-overlay")!;
    vi.spyOn(overlay, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      width: 1024,
      height: 768,
      right: 1024,
      bottom: 768,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const repository = createEnabledRepository();
    await repository.updateSettings({
      enabled: true,
      autoRepairEnabled: true,
      manualRulesEnabled: true,
      language: "en",
    });
    const controller = createPageRuntimeController({
      document,
      repository,
      url: "https://example.com/",
    });

    // Step 1 behavior: auto mode off, suggestion only (site must be enabled).
    const offSummary = await controller.activate();
    expect(offSummary.candidates).toHaveLength(1);
    expect(overlay.hasAttribute(HIDE_ATTRIBUTE)).toBe(false);

    // Auto mode on + auto repair off: candidate still only suggested.
    await repository.updateSettings({
      autoModeEnabled: true,
      autoRepairEnabled: false,
    });
    const repairOff = await controller.refresh();
    expect(repairOff.runtimeEnabled).toBe(true);
    expect(repairOff.candidates).toHaveLength(1);
    expect(overlay.hasAttribute(HIDE_ATTRIBUTE)).toBe(false);

    // Auto mode on + auto repair on, but site explicitly paused: no auto-hide.
    await repository.updateSettings({ autoRepairEnabled: true });
    await repository.updateSitePreferences("example.com", { enabled: false });
    const paused = await controller.refresh();
    expect(paused.runtimeEnabled).toBe(false);
    expect(paused.candidates).toHaveLength(1);
    expect(overlay.hasAttribute(HIDE_ATTRIBUTE)).toBe(false);
  });

  it("logs auto-hidden detection actions when execution logs are enabled", async () => {
    document.body.innerHTML = `
      <div id="promo-overlay" class="promo-overlay" style="position: fixed; z-index: 9999;"></div>
    `;
    const overlay = document.getElementById("promo-overlay")!;
    vi.spyOn(overlay, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      width: 1024,
      height: 768,
      right: 1024,
      bottom: 768,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    const repository = createEnabledRepository();
    await repository.updateSettings({
      enabled: true,
      autoModeEnabled: true,
      autoRepairEnabled: true,
      executionLogsEnabled: true,
      language: "en",
    });
    const controller = createPageRuntimeController({
      document,
      repository,
      url: "https://example.com/",
      now: () => 5000,
    });
    await controller.activate();

    expect(await repository.getExecutionLogs()).toEqual([
      {
        timestamp: 5000,
        host: "example.com",
        actionId: "detector-candidate-1",
        status: "applied",
        code: "APPLIED",
      },
    ]);
  });

  it("starts and stops the picker and reports undo status", async () => {
    document.body.innerHTML = `<div class="ad-banner">Ad</div>`;
    const repository = createEnabledRepository();
    await repository.updateSettings({ language: "en" });
    const controller = createPageRuntimeController({
      document,
      repository,
      url: "https://example.com/",
    });

    expect(controller.stopPicker()).toEqual({ status: "not-active" });
    expect(controller.undoLast()).toEqual({ status: "nothing-to-undo" });
    expect(controller.getSummary()).toMatchObject({
      connected: true,
      pickerState: "idle",
      undoAvailable: false,
    });

    expect(await controller.startPicker()).toEqual({ status: "started" });
    expect(controller.getSummary().pickerState).toBe("selecting");
    expect(controller.stopPicker()).toEqual({ status: "stopped" });
    expect(controller.getSummary().pickerState).toBe("idle");
    expect(document.querySelector('[data-pageease-ui="picker"]')).toBeNull();
  });

  it("reports detected candidates and applies them through the existing hide executor", async () => {
    document.body.innerHTML = `
      <main>Article</main>
      <div id="promo-overlay" class="promo-overlay" style="position: fixed; z-index: 9999;">Promo</div>
    `;
    const overlay = document.getElementById("promo-overlay")!;
    vi.spyOn(overlay, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      width: 1024,
      height: 768,
      right: 1024,
      bottom: 768,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    const repository = createEnabledRepository();
    await repository.updateSettings({ language: "en" });

    const controller = createPageRuntimeController({
      document,
      repository,
      url: "https://example.com/",
    });

    // Detection is a suggestion feature and works even before auto rules are enabled.
    const summary = await controller.activate();
    expect(summary.candidates).toHaveLength(1);
    expect(summary.candidates[0]).toMatchObject({
      id: "candidate-1",
      kind: "blocking-overlay",
      confidence: "high",
      autoEligible: true,
    });
    expect(summary.candidates[0]).not.toHaveProperty("selector");
    expect(summary.candidates[0]).not.toHaveProperty("signals");
    expect(overlay.hasAttribute(HIDE_ATTRIBUTE)).toBe(false);

    const applied = controller.applyCandidate("candidate-1");
    expect(applied).toMatchObject({
      status: "applied",
      code: "APPLIED",
      summary: { undoAvailable: true, candidates: [] },
    });
    expect(overlay.getAttribute(HIDE_ATTRIBUTE)).toBe("true");

    expect(controller.undoLast()).toEqual({ status: "undone" });
    expect(overlay.hasAttribute(HIDE_ATTRIBUTE)).toBe(false);
  });

  it("rejects missing or stale detection candidates safely", async () => {
    document.body.innerHTML = `
      <div id="promo-overlay" style="position: fixed; z-index: 9999;"></div>
    `;
    const overlay = document.getElementById("promo-overlay")!;
    vi.spyOn(overlay, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      width: 1024,
      height: 768,
      right: 1024,
      bottom: 768,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    const repository = createEnabledRepository();
    await repository.updateSettings({ language: "en" });
    const controller = createPageRuntimeController({
      document,
      repository,
      url: "https://example.com/",
    });
    await controller.activate();

    expect(controller.applyCandidate("candidate-99")).toMatchObject({
      status: "skipped",
      code: "CANDIDATE_NOT_FOUND",
    });

    overlay.remove();
    const stale = controller.applyCandidate("candidate-1");
    expect(stale).toMatchObject({
      status: "skipped",
      code: "CANDIDATE_STALE",
      summary: { candidates: [] },
    });
  });

  it("highlights candidates on the page without modifying them and clears safely", async () => {
    document.body.innerHTML = `
      <main>Article</main>
      <div id="promo-overlay" class="promo-overlay" style="position: fixed; z-index: 9999;">Promo</div>
    `;
    const overlay = document.getElementById("promo-overlay")!;
    vi.spyOn(overlay, "getBoundingClientRect").mockReturnValue({
      left: 100,
      top: 120,
      width: 300,
      height: 200,
      right: 400,
      bottom: 320,
      x: 100,
      y: 120,
      toJSON: () => ({}),
    });
    const repository = createEnabledRepository();
    await repository.updateSettings({ language: "en" });
    const controller = createPageRuntimeController({
      document,
      repository,
      url: "https://example.com/",
    });
    await controller.activate();

    expect(controller.highlightCandidate("candidate-1")).toEqual({
      status: "highlighted",
    });
    const host = document.querySelector(
      '[data-pageease-ui="candidate-highlight"]',
    ) as HTMLElement;
    expect(host).not.toBeNull();
    const highlight = host.shadowRoot!.querySelector<HTMLElement>(
      '[data-role="highlight"]',
    );
    expect(highlight?.style.left).toBe("100px");
    expect(highlight?.style.top).toBe("120px");
    expect(highlight?.style.width).toBe("300px");
    expect(highlight?.style.height).toBe("200px");
    expect(overlay.hasAttribute(HIDE_ATTRIBUTE)).toBe(false);

    // The highlight overlay is PageEase UI and must not become a candidate.
    expect(controller.getSummary().candidates).toHaveLength(1);

    expect(controller.highlightCandidate(null)).toEqual({ status: "cleared" });
    expect(
      document.querySelector('[data-pageease-ui="candidate-highlight"]'),
    ).toBeNull();

    expect(controller.highlightCandidate("candidate-1")).toEqual({
      status: "highlighted",
    });
    expect(controller.highlightCandidate("candidate-1", true)).toEqual({
      status: "highlighted",
    });
    overlay.remove();
    expect(controller.highlightCandidate("candidate-1")).toEqual({
      status: "not-found",
    });
    expect(controller.highlightCandidate("candidate-99")).toEqual({
      status: "not-found",
    });
  });

  it("saves a picker rule and applies it after a simulated reload", async () => {
    document.body.innerHTML = `<div id="promo-banner" class="promo">Promo</div>`;
    const repository = createEnabledRepository();
    await repository.updateSettings({
      enabled: true,
      manualRulesEnabled: true,
      language: "en",
    });
    await repository.updateSitePreferences("example.com", { enabled: true });

    const controller = createPageRuntimeController({
      document,
      repository,
      url: "https://example.com/home",
      now: () => 1000,
    });
    await controller.startPicker();
    const host = document.querySelector(
      '[data-pageease-ui="picker"]',
    ) as HTMLElement;
    const shadow = host.shadowRoot!;
    document
      .getElementById("promo-banner")!
      .dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      );
    const saveButton = shadow.querySelector<HTMLButtonElement>(
      'button[data-action="save-rule"]',
    );
    expect(saveButton?.disabled).toBe(false);
    saveButton!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));

    const saved = await repository.getUserRules();
    expect(saved.records).toHaveLength(1);
    expect(await repository.getSitePreferences("example.com")).toMatchObject({
      features: { cleanupOverlays: true },
    });
    expect(saved.records[0]?.rule).toMatchObject({
      matches: [{ host: "example.com", includeSubdomains: false }],
      actions: [
        {
          type: "hide-element",
          selector: "#promo-banner",
        },
      ],
    });
    expect(
      document.getElementById("promo-banner")?.getAttribute(HIDE_ATTRIBUTE),
    ).toBe("true");

    // Simulate a page reload: fresh DOM and a fresh controller using saved data.
    document.body.innerHTML = `<div id="promo-banner" class="promo">Promo</div>`;
    document
      .querySelectorAll('[data-pageease-ui="toast"]')
      .forEach((node) => node.remove());
    const reloaded = createPageRuntimeController({
      document,
      repository,
      url: "https://example.com/another-page",
    });
    const summary = await reloaded.activate();
    expect(summary.appliedRuleIds).toEqual([saved.records[0]?.id]);
    expect(
      document.getElementById("promo-banner")?.getAttribute(HIDE_ATTRIBUTE),
    ).toBe("true");
  });
});
