// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createCandidateHighlight } from "./candidate-highlight";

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

beforeEach(() => {
  document.head.innerHTML = "";
  document.body.innerHTML = "";
  document
    .querySelectorAll("[data-pageease-ui]")
    .forEach((node) => node.remove());
});

describe("candidate highlight", () => {
  it("highlights the target and follows viewport changes", () => {
    document.body.innerHTML = `<div id="target">Target</div>`;
    const target = document.getElementById("target")!;
    const rect = vi
      .spyOn(target, "getBoundingClientRect")
      .mockReturnValue(makeRect(40, 60, 200, 100));
    const highlight = createCandidateHighlight(document, { autoClearMs: 0 });

    highlight.show(target);

    const host = document.querySelector(
      '[data-pageease-ui="candidate-highlight"]',
    ) as HTMLElement;
    expect(host).not.toBeNull();
    const box = host.shadowRoot!.querySelector<HTMLElement>(
      '[data-role="highlight"]',
    )!;
    expect(box.style.left).toBe("40px");
    expect(box.style.top).toBe("60px");
    expect(box.style.width).toBe("200px");
    expect(box.style.height).toBe("100px");

    rect.mockReturnValue(makeRect(50, 70, 220, 120));
    window.dispatchEvent(new Event("scroll"));
    expect(box.style.left).toBe("50px");
    expect(box.style.width).toBe("220px");

    highlight.clear();
    expect(
      document.querySelector('[data-pageease-ui="candidate-highlight"]'),
    ).toBeNull();
  });

  it("scrolls off-screen targets into view", () => {
    document.body.innerHTML = `<div id="target">Target</div>`;
    const target = document.getElementById("target")!;
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue(
      makeRect(0, 2000, 200, 100),
    );
    const scrollIntoView = vi.fn();
    Object.defineProperty(target, "scrollIntoView", {
      value: scrollIntoView,
      configurable: true,
    });
    const highlight = createCandidateHighlight(document, { autoClearMs: 0 });

    highlight.show(target);

    expect(scrollIntoView).toHaveBeenCalledWith({
      block: "center",
      inline: "center",
      behavior: "smooth",
    });
  });

  it("clears automatically and when the target leaves the page", () => {
    vi.useFakeTimers();
    document.body.innerHTML = `<div id="target">Target</div>`;
    const target = document.getElementById("target")!;
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue(
      makeRect(0, 0, 100, 100),
    );
    const highlight = createCandidateHighlight(document, { autoClearMs: 1000 });

    highlight.show(target);
    expect(
      document.querySelector('[data-pageease-ui="candidate-highlight"]'),
    ).not.toBeNull();
    vi.advanceTimersByTime(999);
    expect(
      document.querySelector('[data-pageease-ui="candidate-highlight"]'),
    ).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(
      document.querySelector('[data-pageease-ui="candidate-highlight"]'),
    ).toBeNull();

    highlight.show(target);
    target.remove();
    window.dispatchEvent(new Event("resize"));
    expect(
      document.querySelector('[data-pageease-ui="candidate-highlight"]'),
    ).toBeNull();
    vi.useRealTimers();
  });

  it("keeps persistent highlights until they are cleared explicitly", () => {
    vi.useFakeTimers();
    document.body.innerHTML = `<div id="target">Target</div>`;
    const target = document.getElementById("target")!;
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue(
      makeRect(0, 0, 100, 100),
    );
    const highlight = createCandidateHighlight(document, { autoClearMs: 1000 });

    highlight.show(target, { persistent: true });
    vi.advanceTimersByTime(29_999);
    expect(
      document.querySelector('[data-pageease-ui="candidate-highlight"]'),
    ).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(
      document.querySelector('[data-pageease-ui="candidate-highlight"]'),
    ).toBeNull();

    // Showing the same target as a transient preview re-enables auto clear.
    highlight.show(target, { persistent: true });
    highlight.show(target, { persistent: false });
    vi.advanceTimersByTime(1000);
    expect(
      document.querySelector('[data-pageease-ui="candidate-highlight"]'),
    ).toBeNull();
    vi.useRealTimers();
  });
});
