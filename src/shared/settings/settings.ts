export const STORAGE_SCHEMA_VERSION = 3;

export const DEFAULT_SETTINGS: Readonly<PageEaseSettings> = Object.freeze({
  enabled: false,
  autoModeEnabled: false,
  autoRepairEnabled: false,
  manualRulesEnabled: false,
  executionLogsEnabled: false,
  language: "system",
});

export const DEFAULT_SITE_FEATURES: Readonly<SiteFeatures> = Object.freeze({
  restoreSelection: false,
  restoreCopy: false,
  restoreContextMenu: false,
  cleanupOverlays: false,
});

export interface PageEaseSettings {
  enabled: boolean;
  autoModeEnabled: boolean;
  autoRepairEnabled: boolean;
  manualRulesEnabled: boolean;
  executionLogsEnabled: boolean;
  language: "en" | "zh-CN" | "system";
}

export interface SiteFeatures {
  restoreSelection: boolean;
  restoreCopy: boolean;
  restoreContextMenu: boolean;
  cleanupOverlays: boolean;
}

export interface SitePreferences {
  hostname: string;
  enabled: boolean;
  /**
   * Derived from storage presence. False means no per-site override has been
   * saved yet, so auto mode can treat the site as enabled by default.
   */
  configured: boolean;
  features: SiteFeatures;
}

export type SettingsPatch = Partial<PageEaseSettings>;
export type SitePreferencesPatch = {
  enabled?: boolean;
  features?: Partial<SiteFeatures>;
};

/**
 * Global rules enabled switch plus the effective per-site switch.
 *
 * In auto mode a site without a saved preference inherits "enabled"; once the
 * user saves a per-site preference (even false), that explicit value wins.
 * Outside auto mode the historical opt-in per-site behavior is preserved.
 */
export function isSiteEnabled(
  settings: Pick<PageEaseSettings, "autoModeEnabled">,
  sitePreferences: Pick<SitePreferences, "enabled" | "configured">,
): boolean {
  if (settings.autoModeEnabled && !sitePreferences.configured) return true;
  return sitePreferences.enabled;
}

export function normalizeHostname(hostname: string): string | null {
  const candidate = hostname.trim().replace(/\.$/, "");
  if (!candidate || /[/\\?#@\s]/.test(candidate)) return null;
  if (candidate.includes(":") && !/^\[[\da-f:.]+\]$/i.test(candidate))
    return null;

  try {
    const parsed = new URL(`http://${candidate}`);
    if (
      parsed.username ||
      parsed.password ||
      parsed.port ||
      parsed.pathname !== "/"
    ) {
      return null;
    }

    return parsed.hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return null;
  }
}

export function parseSettings(value: unknown): PageEaseSettings | null {
  if (!isRecord(value)) return null;

  return {
    enabled: booleanOrDefault(value.enabled, DEFAULT_SETTINGS.enabled),
    autoModeEnabled: booleanOrDefault(
      value.autoModeEnabled,
      DEFAULT_SETTINGS.autoModeEnabled,
    ),
    autoRepairEnabled: booleanOrDefault(
      value.autoRepairEnabled,
      DEFAULT_SETTINGS.autoRepairEnabled,
    ),
    manualRulesEnabled: booleanOrDefault(
      value.manualRulesEnabled,
      DEFAULT_SETTINGS.manualRulesEnabled,
    ),
    executionLogsEnabled: booleanOrDefault(
      value.executionLogsEnabled,
      DEFAULT_SETTINGS.executionLogsEnabled,
    ),
    language: isLanguage(value.language)
      ? value.language
      : DEFAULT_SETTINGS.language,
  };
}

export function validateSettingsPatch(value: unknown): SettingsPatch | null {
  if (!isRecord(value)) return null;
  const patch: SettingsPatch = {};

  for (const [key, field] of Object.entries(value)) {
    switch (key as keyof PageEaseSettings) {
      case "enabled":
      case "autoModeEnabled":
      case "autoRepairEnabled":
      case "manualRulesEnabled":
      case "executionLogsEnabled":
        if (typeof field !== "boolean") return null;
        if (key === "enabled") patch.enabled = field;
        else if (key === "autoModeEnabled") patch.autoModeEnabled = field;
        else if (key === "autoRepairEnabled") patch.autoRepairEnabled = field;
        else if (key === "manualRulesEnabled") patch.manualRulesEnabled = field;
        else patch.executionLogsEnabled = field;
        break;
      case "language":
        if (!isLanguage(field)) return null;
        patch.language = field;
        break;
      default:
        return null;
    }
  }

  return Object.keys(patch).length > 0 ? patch : null;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function booleanOrDefault(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function isLanguage(value: unknown): value is PageEaseSettings["language"] {
  return value === "en" || value === "zh-CN" || value === "system";
}
