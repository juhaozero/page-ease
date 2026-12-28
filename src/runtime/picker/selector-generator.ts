import { querySelectorAllSafe } from "../dom/selector-utils";

const MAX_SELECTOR_LENGTH = 500;
const MAX_PATH_DEPTH = 6;
const DYNAMIC_TOKEN_PATTERNS = [
  /[a-f0-9]{8,}/i,
  /\d{4,}/,
  /^(?:ember|jss|css|sc|jsx|svelte|emotion|styled)-?[a-z0-9_-]{3,}$/i,
  /^_[a-z0-9]{4,}$/i,
  /__[a-z0-9]{4,}$/i,
  /^:r[a-z0-9]+:$/i,
];

const VOLATILE_CLASSES = new Set([
  "active",
  "open",
  "opened",
  "closed",
  "visible",
  "hidden",
  "focus",
  "focused",
  "hover",
  "selected",
  "show",
  "showing",
]);

const BROAD_CONTAINER_IDS = new Set([
  "root",
  "app",
  "__next",
  "__nuxt",
  "main",
  "content",
  "page",
]);

const DATA_ATTRIBUTE_PRIORITY = [
  "data-testid",
  "data-test",
  "data-test-id",
  "data-qa",
  "data-component",
  "data-role",
  "data-name",
];

const SEMANTIC_ATTRIBUTES = ["role", "aria-label", "title", "alt", "name"];

export function generateSelector(
  document: Document,
  element: Element,
): string | null {
  if (element.closest("[data-pageease-ui]")) return null;

  const idCandidate = tryIdSelector(document, element);
  if (idCandidate) return idCandidate;

  const dataCandidate = tryDataAttributeSelector(document, element);
  if (dataCandidate) return dataCandidate;

  const semanticCandidate = trySemanticAttributeSelector(document, element);
  if (semanticCandidate) return semanticCandidate;

  const classCandidate = tryClassSelector(document, element);
  if (classCandidate) return classCandidate;

  return tryPathSelector(document, element);
}

export function escapeCssIdentifier(value: string): string {
  let result = "";
  for (let index = 0; index < value.length; index += 1) {
    const character = value.charAt(index);
    const code = value.charCodeAt(index);
    if (code === 0) {
      result += "\uFFFD";
      continue;
    }
    if (
      (code >= 0x1 && code <= 0x1f) ||
      code === 0x7f ||
      (index === 0 && code >= 0x30 && code <= 0x39) ||
      (index === 1 &&
        code >= 0x30 &&
        code <= 0x39 &&
        value.charCodeAt(0) === 0x2d)
    ) {
      result += `\\${code.toString(16)} `;
      continue;
    }
    if (index === 0 && code === 0x2d && value.length === 1) {
      result += "\\-";
      continue;
    }
    if (
      code >= 0x80 ||
      code === 0x2d ||
      code === 0x5f ||
      (code >= 0x30 && code <= 0x39) ||
      (code >= 0x41 && code <= 0x5a) ||
      (code >= 0x61 && code <= 0x7a)
    ) {
      result += character;
      continue;
    }
    result += `\\${character}`;
  }
  return result;
}

export function escapeCssAttributeValue(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\a ")
    .replace(/\r/g, "\\d ");
}

function tryIdSelector(document: Document, element: Element): string | null {
  const id = element.getAttribute("id");
  if (!id || !isStableToken(id) || BROAD_CONTAINER_IDS.has(id.toLowerCase())) {
    return null;
  }
  return tryUnique(document, element, `#${escapeCssIdentifier(id)}`);
}

function tryDataAttributeSelector(
  document: Document,
  element: Element,
): string | null {
  const attributes = Array.from(element.attributes).filter((attribute) => {
    if (!attribute.name.startsWith("data-")) return false;
    if (attribute.name.startsWith("data-pageease-")) return false;
    if (!attribute.value || attribute.value.length > 80) return false;
    return !isDynamicValue(attribute.value);
  });

  attributes.sort((left, right) => {
    const leftIndex = DATA_ATTRIBUTE_PRIORITY.indexOf(left.name);
    const rightIndex = DATA_ATTRIBUTE_PRIORITY.indexOf(right.name);
    if (leftIndex !== -1 || rightIndex !== -1) {
      if (leftIndex === -1) return 1;
      if (rightIndex === -1) return -1;
      return leftIndex - rightIndex;
    }
    return left.name.localeCompare(right.name);
  });

  for (const attribute of attributes) {
    const candidate = `${element.tagName.toLowerCase()}[${attribute.name}="${escapeCssAttributeValue(attribute.value)}"]`;
    const unique = tryUnique(document, element, candidate);
    if (unique) return unique;
  }
  return null;
}

function trySemanticAttributeSelector(
  document: Document,
  element: Element,
): string | null {
  for (const name of SEMANTIC_ATTRIBUTES) {
    const value = element.getAttribute(name);
    if (!value || value.length > 80 || isDynamicValue(value)) continue;
    const candidate = `${element.tagName.toLowerCase()}[${name}="${escapeCssAttributeValue(value)}"]`;
    const unique = tryUnique(document, element, candidate);
    if (unique) return unique;
  }
  return null;
}

function tryClassSelector(document: Document, element: Element): string | null {
  const stableClasses = getStableClasses(element);
  if (stableClasses.length === 0) return null;

  const tag = element.tagName.toLowerCase();
  const classSuffix = stableClasses
    .map((className) => `.${escapeCssIdentifier(className)}`)
    .join("");
  const full = tryUnique(document, element, `${tag}${classSuffix}`);
  if (full) return full;

  // A single stable class without the tag is broader and only accepted when unique.
  return tryUnique(document, element, classSuffix);
}

function tryPathSelector(document: Document, element: Element): string | null {
  let current: Element | null = element;
  const parts: string[] = [];

  for (
    let depth = 0;
    depth < MAX_PATH_DEPTH && current && current !== document.documentElement;
    depth += 1
  ) {
    parts.unshift(segmentForSiblings(current));
    const candidate = parts.join(" > ");
    if (candidate.length > MAX_SELECTOR_LENGTH) return null;
    if (isUniqueForTarget(document, element, candidate)) return candidate;
    current = current.parentElement;
  }
  return null;
}

function segmentForSiblings(element: Element): string {
  const tag = element.tagName.toLowerCase();
  const stableClasses = getStableClasses(element);
  const base = stableClasses.length
    ? `${tag}${stableClasses
        .slice(0, 2)
        .map((className) => `.${escapeCssIdentifier(className)}`)
        .join("")}`
    : tag;

  const parent = element.parentElement;
  if (parent) {
    const matchingSiblings = Array.from(parent.children).filter((child) =>
      matchesSafely(child, base),
    );
    if (matchingSiblings.length === 1) return base;
  }

  const index = nthOfType(element);
  return index === null ? base : `${tag}:nth-of-type(${index})`;
}

function nthOfType(element: Element): number | null {
  const parent = element.parentElement;
  if (!parent) return null;
  let index = 0;
  for (const sibling of Array.from(parent.children)) {
    if (sibling.tagName === element.tagName) index += 1;
    if (sibling === element) return index;
  }
  return null;
}

function tryUnique(
  document: Document,
  element: Element,
  candidate: string,
): string | null {
  return isUniqueForTarget(document, element, candidate) ? candidate : null;
}

function isUniqueForTarget(
  document: Document,
  element: Element,
  candidate: string,
): boolean {
  if (candidate.length > MAX_SELECTOR_LENGTH) return false;
  const matches = querySelectorAllSafe(document, candidate);
  return matches !== null && matches.length === 1 && matches[0] === element;
}

function getStableClasses(element: Element): string[] {
  const classList = element.getAttribute("class");
  if (!classList) return [];
  const classes = classList.split(/\s+/).filter((token) => token.length > 0);
  return [...new Set(classes)].filter(
    (token) =>
      !VOLATILE_CLASSES.has(token.toLowerCase()) &&
      !isDynamicToken(token) &&
      token.length <= 40,
  );
}

function isStableToken(value: string): boolean {
  if (!value || value.length > 60) return false;
  if (/\s/.test(value)) return false;
  return !isDynamicToken(value);
}

function isDynamicToken(value: string): boolean {
  return DYNAMIC_TOKEN_PATTERNS.some((pattern) => pattern.test(value));
}

function isDynamicValue(value: string): boolean {
  if (/^\d+$/.test(value) && value.length >= 4) return true;
  return /[a-f0-9]{10,}/i.test(value);
}

function matchesSafely(element: Element, selector: string): boolean {
  try {
    return element.matches(selector);
  } catch {
    return false;
  }
}
