// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import { detectPageInterference } from "./detector";

function makeRect(
  left: number,
  top: number,
  width: number,
  height: number,
): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

function place(
  element: Element,
  rect: { left?: number; top?: number; width: number; height: number },
): void {
  const left = rect.left ?? 0;
  const top = rect.top ?? 0;
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue(
    makeRect(left, top, rect.width, rect.height),
  );
}

beforeEach(() => {
  document.head.innerHTML = "";
  document.body.innerHTML = "";
  document.body.removeAttribute("style");
  document.documentElement.removeAttribute("style");
});

describe("generic interference detector", () => {
  it("returns a high-confidence blocking overlay when large, elevated and non-sensitive", () => {
    document.body.innerHTML = `
      <main>Article content</main>
      <div id="promo-overlay" class="promo-overlay" style="position: fixed; z-index: 9999;">
        <button type="button">Close</button>
        <a href="#learn-more">Learn more</a>
      </div>
    `;
    const overlay = document.getElementById("promo-overlay")!;
    place(overlay, { width: 1024, height: 768 });

    const result = detectPageInterference(document);

    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]).toMatchObject({
      kind: "blocking-overlay",
      confidence: "high",
      selector: "#promo-overlay",
      matchCount: 1,
      areaRatio: 1,
      autoEligible: true,
    });
    expect(result.candidates[0]?.signals).toEqual(
      expect.arrayContaining([
        "FIXED_POSITION",
        "HIGH_Z_INDEX",
        "LARGE_VIEWPORT_COVERAGE",
        "KEYWORD_HINT",
      ]),
    );
    expect(result.truncated).toBe(false);
  });

  it("downgrades overlays with sensitive descendants to medium suggestions", () => {
    document.body.innerHTML = `
      <div id="login-modal" role="dialog" style="position: fixed; z-index: 2000;">
        <h2>Sign in</h2>
        <form><input type="email" /><button type="submit">Continue</button></form>
      </div>
    `;
    const modal = document.getElementById("login-modal")!;
    place(modal, { left: 300, top: 200, width: 424, height: 368 });

    const result = detectPageInterference(document);

    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]).toMatchObject({
      kind: "dialog-prompt",
      confidence: "medium",
      selector: "#login-modal",
      autoEligible: false,
    });
    expect(result.candidates[0]?.signals).toEqual(
      expect.arrayContaining([
        "FIXED_POSITION",
        "DIALOG_ROLE",
        "HIGH_Z_INDEX",
        "SENSITIVE_DESCENDANTS",
        "KEYWORD_HINT",
      ]),
    );
  });

  it("suggests floating components at medium confidence only", () => {
    document.body.innerHTML = `
      <div id="app-banner" class="download-banner" style="position: fixed; z-index: 500;">
        Download the app
      </div>
    `;
    const banner = document.getElementById("app-banner")!;
    place(banner, { top: 720, width: 1024, height: 48 });

    const result = detectPageInterference(document);

    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]).toMatchObject({
      kind: "floating-component",
      confidence: "medium",
      selector: "#app-banner",
      autoEligible: false,
    });
    expect(result.candidates[0]?.signals).toEqual(
      expect.arrayContaining([
        "FIXED_POSITION",
        "HIGH_Z_INDEX",
        "MEDIUM_VIEWPORT_COVERAGE",
        "KEYWORD_HINT",
      ]),
    );
  });

  it("ignores protected targets, main content wrappers, hidden elements and tiny components", () => {
    document.body.innerHTML = `
      <nav id="fixed-nav" style="position: fixed; z-index: 9999;"></nav>
      <div role="alert" id="security" style="position: fixed; z-index: 9999;"></div>
      <div id="shell" style="position: fixed; z-index: 9999;"><main>Content</main></div>
      <div id="hidden-overlay" style="position: fixed; z-index: 9999; display: none;"></div>
      <div id="hidden-marked" data-pageease-hidden="true" style="position: fixed; z-index: 9999;"></div>
      <div data-pageease-ui="toast" id="own-ui" style="position: fixed; z-index: 9999;"></div>
      <div id="tiny" style="position: fixed; z-index: 9999;">x</div>
    `;
    for (const id of [
      "fixed-nav",
      "security",
      "shell",
      "hidden-overlay",
      "hidden-marked",
      "own-ui",
    ]) {
      place(document.getElementById(id)!, { width: 1024, height: 768 });
    }
    place(document.getElementById("tiny")!, { width: 32, height: 32 });

    const result = detectPageInterference(document);
    expect(result.candidates).toEqual([]);
  });

  it("reports scroll lock and top-layer signals", () => {
    document.body.setAttribute("style", "overflow: hidden;");
    document.body.innerHTML = `
      <dialog open id="top-dialog" style="position: fixed; z-index: 1000; width: 100vw; height: 100vh;"></dialog>
    `;
    const dialog = document.getElementById("top-dialog")!;
    place(dialog, { width: 1024, height: 768 });

    const result = detectPageInterference(document);

    expect(result.candidates[0]).toMatchObject({
      kind: "blocking-overlay",
      confidence: "high",
      autoEligible: true,
    });
    expect(result.candidates[0]?.signals).toEqual(
      expect.arrayContaining([
        "DIALOG_ROLE",
        "TOP_LAYER",
        "SCROLL_LOCKED",
        "LARGE_VIEWPORT_COVERAGE",
      ]),
    );
  });

  it("deduplicates nested candidates, sorts deterministically and caps results", () => {
    document.body.innerHTML = `
      <div id="outer-overlay" style="position: fixed; z-index: 9000;">
        <div id="inner-overlay" style="position: fixed; z-index: 9001;">x</div>
      </div>
      <div id="z-overlay" style="position: fixed; z-index: 8000;"></div>
      <div id="a-overlay" style="position: fixed; z-index: 8000;"></div>
    `;
    place(document.getElementById("outer-overlay")!, {
      width: 1024,
      height: 768,
    });
    place(document.getElementById("inner-overlay")!, {
      left: 100,
      top: 100,
      width: 800,
      height: 500,
    });
    place(document.getElementById("z-overlay")!, { width: 1024, height: 768 });
    place(document.getElementById("a-overlay")!, { width: 1024, height: 768 });

    const capped = detectPageInterference(document, { maxCandidates: 2 });
    expect(capped.candidates.map((candidate) => candidate.selector)).toEqual([
      "#a-overlay",
      "#outer-overlay",
    ]);
    expect(capped.candidates.map((candidate) => candidate.id)).toEqual([
      "candidate-1",
      "candidate-2",
    ]);

    const all = detectPageInterference(document);
    expect(all.candidates.map((candidate) => candidate.selector)).toEqual([
      "#a-overlay",
      "#outer-overlay",
      "#z-overlay",
    ]);
    expect(
      all.candidates.some(
        (candidate) => candidate.selector === "#inner-overlay",
      ),
    ).toBe(false);
  });

  it("stops scanning at the configured budget", () => {
    document.body.innerHTML = `
      <div style="position: fixed; z-index: 9999;" id="one"></div>
      <div style="position: fixed; z-index: 9999;" id="two"></div>
      <div style="position: fixed; z-index: 9999;" id="three"></div>
    `;
    const result = detectPageInterference(document, { maxElementsScanned: 2 });
    expect(result.truncated).toBe(true);
    expect(result.scannedCount).toBe(2);
  });
});
