export function querySelectorAllSafe(
  root: ParentNode,
  selector: string,
): Element[] | null {
  try {
    return Array.from(root.querySelectorAll(selector));
  } catch {
    return null;
  }
}

export function isElement(value: unknown): value is Element {
  return (
    typeof value === "object" &&
    value !== null &&
    "nodeType" in value &&
    (value as { nodeType?: unknown }).nodeType === 1
  );
}
