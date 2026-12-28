export type HostMatchKind = "exact" | "subdomain";

const FORBIDDEN_HOST_CHARACTERS = /[\s/\\?#@*]/;
const IPV6_LITERAL = /^\[[\da-f:.]+\]$/i;
const IPV4_LITERAL = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const HOST_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function normalizeHost(value: string): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > 260) {
    return null;
  }

  let candidate = value;
  if (candidate.endsWith(".")) candidate = candidate.slice(0, -1);
  if (!candidate || FORBIDDEN_HOST_CHARACTERS.test(candidate)) return null;

  if (candidate.startsWith("[") || candidate.endsWith("]")) {
    if (!IPV6_LITERAL.test(candidate)) return null;
  } else if (candidate.includes(":")) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(`http://${candidate}/`);
  } catch {
    return null;
  }

  if (
    parsed.username ||
    parsed.password ||
    parsed.port ||
    parsed.pathname !== "/" ||
    parsed.search ||
    parsed.hash
  ) {
    return null;
  }

  let host = parsed.hostname.toLowerCase();
  if (host.endsWith(".")) host = host.slice(0, -1);
  if (!host) return null;
  if (IPV6_LITERAL.test(host)) return host;

  return isValidHostname(host) ? host : null;
}

export function isIpLiteral(host: string): boolean {
  return IPV4_LITERAL.test(host) || IPV6_LITERAL.test(host);
}

export function matchHost(
  ruleHost: string,
  includeSubdomains: boolean,
  pageHost: string,
): HostMatchKind | null {
  const normalizedRule = normalizeHost(ruleHost);
  const normalizedPage = normalizeHost(pageHost);
  if (!normalizedRule || !normalizedPage) return null;

  if (normalizedRule === normalizedPage) return "exact";
  if (!includeSubdomains || isIpLiteral(normalizedRule)) return null;

  return normalizedPage.endsWith(`.${normalizedRule}`) ? "subdomain" : null;
}

export function hostLabelCount(host: string): number {
  if (isIpLiteral(host)) return 0;
  return host.split(".").length;
}

function isValidHostname(host: string): boolean {
  if (host.length === 0 || host.length > 253) return false;
  const labels = host.split(".");
  return labels.every((label) => HOST_LABEL.test(label));
}
