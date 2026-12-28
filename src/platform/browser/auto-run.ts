import { parsePageUrl } from "../../core/matcher/page-location";
import { isSiteEnabled } from "../../shared/settings/settings";
import type { StorageRepository } from "../storage/storage-repository";

export type AutoRunOutcome =
  | "injected"
  | "skipped"
  | "paused"
  | "permission-missing"
  | "unsupported"
  | "failed";

export interface AutoRunDependencies {
  repository: StorageRepository;
  hasAutoRunPermission(): Promise<boolean>;
  injectRuntime(tabId: number): Promise<boolean>;
  activateTabRuntime(tabId: number): Promise<void>;
}

export interface AutoRunTab {
  id?: number;
  url?: string;
}

export async function autoRunForTab(
  dependencies: AutoRunDependencies,
  tab: AutoRunTab,
): Promise<AutoRunOutcome> {
  if (typeof tab.id !== "number" || !tab.url) return "skipped";

  const location = parsePageUrl(tab.url);
  if (!location) return "unsupported";

  const settings = await dependencies.repository.getSettings();
  if (!settings.autoModeEnabled || !settings.enabled) return "skipped";

  if (!(await dependencies.hasAutoRunPermission())) {
    return "permission-missing";
  }

  const sitePreferences = await dependencies.repository.getSitePreferences(
    location.host,
  );
  if (!isSiteEnabled(settings, sitePreferences)) return "paused";

  try {
    const injected = await dependencies.injectRuntime(tab.id);
    if (!injected) return "failed";
  } catch {
    return "failed";
  }

  try {
    await dependencies.activateTabRuntime(tab.id);
  } catch {
    return "failed";
  }

  return "injected";
}
