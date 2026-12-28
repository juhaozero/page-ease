const INVALID_PATH_PATTERN_CHARACTERS = /[\s\\?#]/;
const MAX_PATH_PATTERN_LENGTH = 512;

export interface PathPatternSpecificity {
  literalLength: number;
  wildcardCount: number;
}

export function isValidPathPattern(pattern: string): boolean {
  if (
    typeof pattern !== "string" ||
    pattern.length === 0 ||
    pattern.length > MAX_PATH_PATTERN_LENGTH
  ) {
    return false;
  }
  if (!pattern.startsWith("/")) return false;
  return (
    !INVALID_PATH_PATTERN_CHARACTERS.test(pattern) &&
    !hasControlCharacters(pattern)
  );
}

export function matchPathPattern(pattern: string, pathname: string): boolean {
  if (!isValidPathPattern(pattern)) return false;

  const expression = pattern.split("*").map(escapeRegularExpression).join(".*");
  return new RegExp(`^${expression}$`).test(pathname);
}

export function getPathPatternSpecificity(
  pattern: string,
): PathPatternSpecificity {
  let literalLength = 0;
  let wildcardCount = 0;

  for (const character of pattern) {
    if (character === "*") wildcardCount += 1;
    else literalLength += 1;
  }

  return { literalLength, wildcardCount };
}

function hasControlCharacters(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

function escapeRegularExpression(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
