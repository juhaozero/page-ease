const HOST_TAG = "candidate-highlight";
const HIGHLIGHT_ROLE = "highlight";
const DEFAULT_HIGHLIGHT_DURATION_MS = 4500;
const PERSISTENT_HIGHLIGHT_SAFETY_MS = 30_000;

export interface CandidateHighlightOptions {
  autoClearMs?: number;
}

export interface CandidateHighlightShowOptions {
  persistent?: boolean;
}

export interface CandidateHighlight {
  show(element: Element, options?: CandidateHighlightShowOptions): void;
  clear(): void;
  destroy(): void;
}

export function createCandidateHighlight(
  document: Document,
  options: CandidateHighlightOptions = {},
): CandidateHighlight {
  const view = document.defaultView;
  const autoClearMs = options.autoClearMs ?? DEFAULT_HIGHLIGHT_DURATION_MS;
  let host: HTMLElement | null = null;
  let highlight: HTMLElement | null = null;
  let target: Element | null = null;
  let clearTimer: ReturnType<typeof setTimeout> | null = null;
  let persistent = false;

  function ensureUi(): void {
    if (host) return;
    host = document.createElement("div");
    host.setAttribute("data-pageease-ui", HOST_TAG);
    host.style.position = "fixed";
    host.style.inset = "0";
    host.style.zIndex = "2147483646";
    host.style.pointerEvents = "none";
    host.style.overflow = "hidden";

    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = `
      .highlight {
        position: fixed;
        box-sizing: border-box;
        border: 2px solid #0f6b5c;
        border-radius: 8px;
        background: rgba(15, 107, 92, 0.16);
        box-shadow:
          0 0 0 3px rgba(255, 255, 255, 0.85),
          0 0 0 9999px rgba(15, 23, 42, 0.12);
        pointer-events: none;
        animation: pageease-highlight-pulse 1.2s ease-in-out infinite;
      }
      @keyframes pageease-highlight-pulse {
        0%,
        100% {
          background: rgba(15, 107, 92, 0.16);
        }
        50% {
          background: rgba(15, 107, 92, 0.28);
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .highlight {
          animation: none;
        }
      }
    `;

    highlight = document.createElement("div");
    highlight.className = "highlight";
    highlight.dataset.role = HIGHLIGHT_ROLE;
    shadow.append(style, highlight);
    document.documentElement.appendChild(host);
  }

  function updatePosition(): void {
    if (!highlight || !target) return;
    const rect = target.getBoundingClientRect();
    highlight.style.left = `${rect.left}px`;
    highlight.style.top = `${rect.top}px`;
    highlight.style.width = `${rect.width}px`;
    highlight.style.height = `${rect.height}px`;
  }

  function isInViewport(rect: DOMRect): boolean {
    const viewportWidth =
      view?.innerWidth || document.documentElement.clientWidth || 1024;
    const viewportHeight =
      view?.innerHeight || document.documentElement.clientHeight || 768;
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      rect.bottom > 0 &&
      rect.right > 0 &&
      rect.top < viewportHeight &&
      rect.left < viewportWidth
    );
  }

  function scheduleAutoClear(): void {
    if (clearTimer !== null) clearTimeout(clearTimer);
    clearTimer = null;
    if (autoClearMs <= 0) return;
    // Pinned highlights stay longer but keep a safety timeout so a closed
    // popup that failed to send its clear message cannot leave an overlay.
    const delay = persistent
      ? Math.max(autoClearMs, PERSISTENT_HIGHLIGHT_SAFETY_MS)
      : autoClearMs;
    clearTimer = setTimeout(() => clear(), delay);
  }

  function onViewportChange(): void {
    if (!target) return;
    if (!target.isConnected) {
      clear();
      return;
    }
    updatePosition();
  }

  function attachViewportListeners(): void {
    view?.addEventListener("scroll", onViewportChange, true);
    view?.addEventListener("resize", onViewportChange, true);
  }

  function detachViewportListeners(): void {
    view?.removeEventListener("scroll", onViewportChange, true);
    view?.removeEventListener("resize", onViewportChange, true);
  }

  function clear(): void {
    if (clearTimer !== null) {
      clearTimeout(clearTimer);
      clearTimer = null;
    }
    detachViewportListeners();
    target = null;
    persistent = false;
    host?.remove();
    host = null;
    highlight = null;
  }

  function show(
    element: Element,
    options: CandidateHighlightShowOptions = {},
  ): void {
    persistent = options.persistent === true;
    if (target === element && host && highlight) {
      updatePosition();
      scheduleAutoClear();
      return;
    }

    clear();
    persistent = options.persistent === true;
    target = element;
    ensureUi();
    updatePosition();

    const rect = element.getBoundingClientRect();
    if (!isInViewport(rect) && typeof element.scrollIntoView === "function") {
      element.scrollIntoView({
        block: "center",
        inline: "center",
        behavior: "smooth",
      });
      updatePosition();
    }

    attachViewportListeners();
    scheduleAutoClear();
  }

  return {
    show,
    clear,
    destroy: clear,
  };
}
