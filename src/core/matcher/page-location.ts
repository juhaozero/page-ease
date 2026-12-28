import { normalizeHost } from "./host";

export interface PageLocation {
  host: string;
  pathname: string;
}

const EXTENSION_STORE_HOSTS = new Set([
  "chromewebstore.google.com",
  "addons.mozilla.org",
]);

export function parsePageUrl(url: string): PageLocation | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }

  const host = normalizeHost(parsed.hostname);
  if (!host) return null;
  if (isExtensionStorePage(host, parsed.pathname)) return null;

  return { host, pathname: parsed.pathname };
}

function isExtensionStorePage(host: string, pathname: string): boolean {
  if (EXTENSION_STORE_HOSTS.has(host)) return true;
  if (host === "chrome.google.com" && isPathWithin(pathname, "/webstore")) {
    return true;
  }
  if (
    host === "microsoftedge.microsoft.com" &&
    isPathWithin(pathname, "/addons")
  ) {
    return true;
  }
  return false;
}

function isPathWithin(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}
