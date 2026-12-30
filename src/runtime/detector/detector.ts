import type {
  DetectionCandidateKind,
  DetectionConfidence,
} from "../../shared/messages/runtime-messages";
import {
  EXTENSION_UI_ATTRIBUTE,
  HIDE_ATTRIBUTE,
  getProtectionReason,
} from "../dom/protection";
import { generateSelector } from "../picker/selector-generator";

export interface DetectedCandidate {
  id: string;
  kind: DetectionCandidateKind;
  confidence: DetectionConfidence;
  selector: string;
  matchCount: number;
  areaRatio: number;
  signals: string[];
  autoEligible: boolean;
  element: Element;
}

export interface DetectionResult {
  candidates: DetectedCandidate[];
  scannedCount: number;
  truncated: boolean;
}

export interface DetectionOptions {
  maxElementsScanned?: number;
  maxCandidates?: number;
  minSuggestAreaRatio?: number;
  highAreaRatio?: number;
  minZIndex?: number;
}

const DEFAULT_MAX_ELEMENTS = 4000;
const DEFAULT_MAX_CANDIDATES = 10;
const DEFAULT_MIN_SUGGEST_AREA_RATIO = 0.05;
const DEFAULT_HIGH_AREA_RATIO = 0.4;
const DEFAULT_MIN_Z_INDEX = 100;
const HIGH_CONFIDENCE_MAX_TEXT_LENGTH = 400;

const SKIPPED_TAGS = new Set([
  "script",
  "style",
  "link",
  "meta",
  "noscript",
  "template",
  "head",
  "br",
  "hr",
  "svg",
]);

const DIALOG_LIKE_SELECTOR =
  "dialog[open], [role='dialog'], [aria-modal='true']";
const TOP_LAYER_SELECTOR = "dialog[open], [aria-modal='true']";
const MAIN_CONTENT_SELECTOR = "main, article, [role='main']";

const SENSITIVE_DESCENDANT_SELECTOR = [
  "form",
  "input",
  "textarea",
  "select",
  "option",
  "[contenteditable]:not([contenteditable='false'])",
  "[role='textbox']",
  ".ProseMirror",
  ".ql-editor",
  ".ck-editor__editable",
  ".tox-tinymce",
  "[data-payment]",
  "[data-payment-form]",
  "[data-pageease-payment]",
  "[data-security]",
  "[data-security-notice]",
  "[data-pageease-protect]",
  "[role='alert']",
  "[role='alertdialog']",
  "[aria-live='assertive']",
  "nav",
  "[role='navigation']",
  "[role='menubar']",
].join(", ");

const KEYWORD_PATTERNS = [
  /\b(?:login|log in|sign in|sign up|register|subscribe|download|install|open (?:in )?app|get (?:the )?app|mobile app|promo|offer|cookie|consent)\b/i,
  /登录|注册|下载|打开\s*app|客户端|优惠|订阅/,
];

export function detectPageInterference(
  document: Document,
  options: DetectionOptions = {},
): DetectionResult {
  const maxElementsScanned = options.maxElementsScanned ?? DEFAULT_MAX_ELEMENTS;
  const maxCandidates = options.maxCandidates ?? DEFAULT_MAX_CANDIDATES;
  const minSuggestAreaRatio =
    options.minSuggestAreaRatio ?? DEFAULT_MIN_SUGGEST_AREA_RATIO;
  const highAreaRatio = options.highAreaRatio ?? DEFAULT_HIGH_AREA_RATIO;
  const minZIndex = options.minZIndex ?? DEFAULT_MIN_Z_INDEX;
  const view = document.defaultView;
  const viewportWidth =
    view?.innerWidth || document.documentElement.clientWidth || 1024;
  const viewportHeight =
    view?.innerHeight || document.documentElement.clientHeight || 768;
  const viewportArea = Math.max(1, viewportWidth * viewportHeight);
  const scrollLocked = isPageScrollLocked(document);

  const rawCandidates: DetectedCandidate[] = [];
  const candidateElements = new Set<Element>();
  let scannedCount = 0;
  let truncated = false;

  if (!document.body) {
    return { candidates: [], scannedCount: 0, truncated: false };
  }

  for (const element of Array.from(document.body.querySelectorAll("*"))) {
    if (scannedCount >= maxElementsScanned) {
      truncated = true;
      break;
    }
    scannedCount += 1;

    if (SKIPPED_TAGS.has(element.tagName.toLowerCase())) continue;
    if (element.closest(`[${EXTENSION_UI_ATTRIBUTE}]`)) continue;
    if (
      element.matches(`[${HIDE_ATTRIBUTE}="true"]`) ||
      element.closest(`[${HIDE_ATTRIBUTE}="true"]`)
    ) {
      continue;
    }

    const computed = view?.getComputedStyle(element);
    if (
      computed &&
      (computed.display === "none" ||
        computed.visibility === "hidden" ||
        computed.visibility === "collapse" ||
        Number.parseFloat(computed.opacity || "1") < 0.1)
    ) {
      continue;
    }

    const position = computed?.position ?? "";
    const dialogLike = element.matches(DIALOG_LIKE_SELECTOR);
    const fixed = position === "fixed";
    const sticky = position === "sticky";
    if (!fixed && !sticky && !dialogLike) continue;

    if (getProtectionReason(element)) continue;
    if (
      element.matches(MAIN_CONTENT_SELECTOR) ||
      element.querySelector(MAIN_CONTENT_SELECTOR)
    ) {
      continue;
    }

    const rect = element.getBoundingClientRect();
    const areaRatio = clippedAreaRatio(
      rect,
      viewportWidth,
      viewportHeight,
      viewportArea,
    );
    if (areaRatio < minSuggestAreaRatio && !dialogLike) continue;

    const hasSensitiveDescendants =
      element.querySelector(SENSITIVE_DESCENDANT_SELECTOR) !== null;
    const keywordHint = hasKeywordHint(element);
    const textLength = (element.textContent ?? "").trim().length;
    const zIndex = parseZIndex(computed?.zIndex);
    const topLayer = element.matches(TOP_LAYER_SELECTOR);

    const signals: string[] = [];
    if (fixed) signals.push("FIXED_POSITION");
    if (sticky) signals.push("STICKY_POSITION");
    if (dialogLike) signals.push("DIALOG_ROLE");
    if (topLayer) signals.push("TOP_LAYER");
    if (zIndex >= minZIndex) signals.push("HIGH_Z_INDEX");
    if (scrollLocked) signals.push("SCROLL_LOCKED");
    if (areaRatio >= highAreaRatio) {
      signals.push("LARGE_VIEWPORT_COVERAGE");
    } else {
      signals.push("MEDIUM_VIEWPORT_COVERAGE");
    }
    if (hasSensitiveDescendants) signals.push("SENSITIVE_DESCENDANTS");
    if (keywordHint) signals.push("KEYWORD_HINT");

    const highConfidence =
      fixed &&
      areaRatio >= highAreaRatio &&
      !hasSensitiveDescendants &&
      (topLayer || zIndex >= minZIndex || scrollLocked) &&
      textLength <= HIGH_CONFIDENCE_MAX_TEXT_LENGTH;

    const confidence: DetectionConfidence = highConfidence ? "high" : "medium";
    const kind: DetectionCandidateKind = highConfidence
      ? "blocking-overlay"
      : dialogLike || hasSensitiveDescendants
        ? "dialog-prompt"
        : "floating-component";

    const selector = generateSelector(document, element);
    if (!selector) continue;
    const matches = document.querySelectorAll(selector);
    if (matches.length !== 1 || matches[0] !== element) continue;

    rawCandidates.push({
      id: "",
      kind,
      confidence,
      selector,
      matchCount: matches.length,
      areaRatio: Math.round(areaRatio * 100) / 100,
      signals,
      autoEligible:
        highConfidence && confidence === "high" && kind === "blocking-overlay",
      element,
    });
    candidateElements.add(element);
  }

  const deduped = rawCandidates.filter((candidate) => {
    let parent = candidate.element.parentElement;
    while (parent && parent !== document.body) {
      if (candidateElements.has(parent)) return false;
      parent = parent.parentElement;
    }
    return true;
  });

  deduped.sort((left, right) => {
    if (left.confidence !== right.confidence) {
      return left.confidence === "high" ? -1 : 1;
    }
    if (left.areaRatio !== right.areaRatio) {
      return right.areaRatio - left.areaRatio;
    }
    return left.selector < right.selector ? -1 : 1;
  });

  const candidates = deduped
    .slice(0, maxCandidates)
    .map((candidate, index) => ({
      ...candidate,
      id: `candidate-${index + 1}`,
    }));

  return { candidates, scannedCount, truncated };
}

function clippedAreaRatio(
  rect: DOMRect,
  viewportWidth: number,
  viewportHeight: number,
  viewportArea: number,
): number {
  const left = Math.max(0, rect.left);
  const top = Math.max(0, rect.top);
  const right = Math.min(viewportWidth, rect.right);
  const bottom = Math.min(viewportHeight, rect.bottom);
  const width = Math.max(0, right - left);
  const height = Math.max(0, bottom - top);
  return (width * height) / viewportArea;
}

function parseZIndex(value: string | undefined): number {
  if (!value || value === "auto") return 0;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

function hasKeywordHint(element: Element): boolean {
  const attributeText = [
    element.getAttribute("id") ?? "",
    element.getAttribute("class") ?? "",
    element.getAttribute("aria-label") ?? "",
    element.getAttribute("role") ?? "",
  ].join(" ");
  const text = (element.textContent ?? "").slice(0, 500);
  const haystack = `${attributeText} ${text}`;
  return KEYWORD_PATTERNS.some((pattern) => pattern.test(haystack));
}

function isPageScrollLocked(document: Document): boolean {
  const view = document.defaultView;
  for (const element of [document.documentElement, document.body]) {
    if (!element) continue;
    const inline = (element as HTMLElement).style;
    if (
      inline.getPropertyValue("overflow") === "hidden" ||
      inline.getPropertyValue("overflow-y") === "hidden"
    ) {
      return true;
    }
    if (!view) continue;
    const computed = view.getComputedStyle(element);
    const overflow = computed.getPropertyValue("overflow");
    const overflowY = computed.getPropertyValue("overflow-y");
    if (
      overflow === "hidden" ||
      overflow === "clip" ||
      overflowY === "hidden" ||
      overflowY === "clip"
    ) {
      return true;
    }
  }
  return false;
}
