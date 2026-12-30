import type { UserRuleRecord } from "../../rules/registry/types";
import { isValidRuleId } from "../../rules/schema/rule-schema";
import type { ExecutionLogEntry } from "../../shared/diagnostics/execution-log";
import {
  DEFAULT_SETTINGS,
  DEFAULT_SITE_FEATURES,
  STORAGE_SCHEMA_VERSION,
  isRecord,
  isSiteEnabled,
  normalizeHostname,
  parseSettings,
  type PageEaseSettings,
  type SettingsPatch,
  type SiteFeatures,
  type SitePreferences,
  type SitePreferencesPatch,
} from "../../shared/settings/settings";
import {
  clearExecutionLogsInStorage,
  appendExecutionLogsToStorage,
  readExecutionLogsFromStorage,
} from "./execution-logs-storage";
import type { LocalStorageArea } from "./storage-area";
import {
  createUserRuleInStorage,
  deleteUserRuleInStorage,
  InvalidRuleError,
  readUserRulesFromStorage,
  setUserRuleEnabledInStorage,
  updateUserRuleInStorage,
  upsertUserRulesInStorage,
  UserRuleIdConflictError,
  UserRuleNotFoundError,
  type UserRulesReadResult,
} from "./user-rules-storage";

export type { LocalStorageArea } from "./storage-area";
export type { UserRulesReadResult };
export { InvalidRuleError, UserRuleIdConflictError, UserRuleNotFoundError };

export const STORAGE_KEYS = {
  schemaVersion: "storageSchemaVersion",
  settings: "settings",
  sitePreferences: "sitePreferences",
  userRules: "userRules",
  ruleOverrides: "ruleOverrides",
  executionLogs: "executionLogs",
} as const;

export type RuleOverrides = Record<string, boolean>;

export interface StorageRepository {
  getSettings(): Promise<PageEaseSettings>;
  updateSettings(patch: SettingsPatch): Promise<PageEaseSettings>;
  getSitePreferences(hostname: string): Promise<SitePreferences>;
  updateSitePreferences(
    hostname: string,
    patch: SitePreferencesPatch,
  ): Promise<SitePreferences>;
  getRuleOverrides(): Promise<RuleOverrides>;
  setRuleOverride(ruleId: string, enabled: boolean): Promise<RuleOverrides>;
  clearRuleOverride(ruleId: string): Promise<RuleOverrides>;
  resetRuleOverrides(): Promise<RuleOverrides>;
  getUserRules(): Promise<UserRulesReadResult>;
  createUserRule(rule: unknown): Promise<UserRuleRecord>;
  updateUserRule(rule: unknown, enabled?: boolean): Promise<UserRuleRecord>;
  setUserRuleEnabled(ruleId: string, enabled: boolean): Promise<UserRuleRecord>;
  deleteUserRule(ruleId: string): Promise<void>;
  upsertUserRules(rules: readonly unknown[]): Promise<UserRuleRecord[]>;
  getExecutionLogs(): Promise<ExecutionLogEntry[]>;
  appendExecutionLogs(
    entries: readonly unknown[],
  ): Promise<ExecutionLogEntry[]>;
  clearExecutionLogs(): Promise<void>;
  clearAllData(): Promise<void>;
}

export class UnsupportedStorageVersionError extends Error {
  constructor() {
    super("Stored data was created by a newer PageEase version.");
    this.name = "UnsupportedStorageVersionError";
  }
}

interface StoredData {
  settings: PageEaseSettings;
  sites: Record<string, SitePreferences>;
}

export function createStorageRepository(
  storage: LocalStorageArea,
): StorageRepository {
  async function read(): Promise<StoredData> {
    const stored = await storage.get([
      STORAGE_KEYS.schemaVersion,
      STORAGE_KEYS.settings,
      STORAGE_KEYS.sitePreferences,
    ]);
    const version = stored[STORAGE_KEYS.schemaVersion];

    if (typeof version === "number" && version > STORAGE_SCHEMA_VERSION) {
      throw new UnsupportedStorageVersionError();
    }

    const parsedSettings = parseSettings(stored[STORAGE_KEYS.settings]);
    const storedSites = stored[STORAGE_KEYS.sitePreferences];
    const sites = parseSitePreferences(storedSites);

    if (
      version !== STORAGE_SCHEMA_VERSION ||
      !areSettingsCanonical(stored[STORAGE_KEYS.settings], parsedSettings) ||
      !areSitesCanonical(storedSites, sites)
    ) {
      await storage.set({
        [STORAGE_KEYS.schemaVersion]: STORAGE_SCHEMA_VERSION,
        [STORAGE_KEYS.settings]: parsedSettings ?? { ...DEFAULT_SETTINGS },
        [STORAGE_KEYS.sitePreferences]: serializeSitePreferences(sites),
      });
    }

    return {
      settings: parsedSettings ?? { ...DEFAULT_SETTINGS },
      sites,
    };
  }

  return {
    async getSettings() {
      return (await read()).settings;
    },

    async updateSettings(patch) {
      const { settings } = await read();
      const updated = { ...settings, ...patch };
      await storage.set({
        [STORAGE_KEYS.schemaVersion]: STORAGE_SCHEMA_VERSION,
        [STORAGE_KEYS.settings]: updated,
      });
      return updated;
    },

    async getSitePreferences(hostname) {
      const normalized = requireHostname(hostname);
      const { sites } = await read();
      return sites[normalized] ?? createDefaultSitePreferences(normalized);
    },

    async updateSitePreferences(hostname, patch) {
      const normalized = requireHostname(hostname);
      const { settings, sites } = await read();
      const current =
        sites[normalized] ?? createDefaultSitePreferences(normalized);
      const features: SiteFeatures = { ...current.features };

      if (patch.features) Object.assign(features, patch.features);

      const updated: SitePreferences = {
        hostname: normalized,
        enabled: patch.enabled ?? isSiteEnabled(settings, current),
        configured: true,
        features,
      };
      const nextSites = { ...sites, [normalized]: updated };

      await storage.set({
        [STORAGE_KEYS.schemaVersion]: STORAGE_SCHEMA_VERSION,
        [STORAGE_KEYS.sitePreferences]: serializeSitePreferences(nextSites),
      });
      return updated;
    },

    async getRuleOverrides() {
      return readRuleOverrides(storage);
    },

    async setRuleOverride(ruleId, enabled) {
      requireRuleId(ruleId);
      const overrides = await readRuleOverrides(storage);
      const updated: RuleOverrides = { ...overrides, [ruleId]: enabled };
      await storage.set({ [STORAGE_KEYS.ruleOverrides]: updated });
      return updated;
    },

    async clearRuleOverride(ruleId) {
      requireRuleId(ruleId);
      const overrides = await readRuleOverrides(storage);
      if (!(ruleId in overrides)) return overrides;

      const updated: RuleOverrides = { ...overrides };
      delete updated[ruleId];
      await storage.set({ [STORAGE_KEYS.ruleOverrides]: updated });
      return updated;
    },

    async resetRuleOverrides() {
      await storage.set({ [STORAGE_KEYS.ruleOverrides]: {} });
      return {};
    },

    async getUserRules() {
      return readUserRulesFromStorage(storage);
    },

    async createUserRule(rule) {
      return createUserRuleInStorage(storage, rule);
    },

    async updateUserRule(rule, enabled) {
      return updateUserRuleInStorage(storage, rule, enabled);
    },

    async setUserRuleEnabled(ruleId, enabled) {
      return setUserRuleEnabledInStorage(storage, ruleId, enabled);
    },

    async deleteUserRule(ruleId) {
      return deleteUserRuleInStorage(storage, ruleId);
    },

    async upsertUserRules(rules) {
      return upsertUserRulesInStorage(storage, rules);
    },

    async getExecutionLogs() {
      return readExecutionLogsFromStorage(storage);
    },

    async appendExecutionLogs(entries) {
      return appendExecutionLogsToStorage(storage, entries);
    },

    async clearExecutionLogs() {
      return clearExecutionLogsInStorage(storage);
    },

    async clearAllData() {
      await storage.set({
        [STORAGE_KEYS.schemaVersion]: STORAGE_SCHEMA_VERSION,
        [STORAGE_KEYS.settings]: { ...DEFAULT_SETTINGS },
        [STORAGE_KEYS.sitePreferences]: {},
        [STORAGE_KEYS.userRules]: {},
        [STORAGE_KEYS.ruleOverrides]: {},
        [STORAGE_KEYS.executionLogs]: [],
      });
    },
  };
}

export function createDefaultSitePreferences(
  hostname: string,
): SitePreferences {
  return {
    hostname,
    enabled: false,
    configured: false,
    features: { ...DEFAULT_SITE_FEATURES },
  };
}

function parseSitePreferences(value: unknown): Record<string, SitePreferences> {
  if (!isRecord(value)) return {};

  return Object.fromEntries(
    Object.entries(value).flatMap(([key, raw]) => {
      const hostname = normalizeHostname(key);
      if (!hostname || !isRecord(raw)) return [];
      if (
        typeof raw.hostname !== "string" ||
        normalizeHostname(raw.hostname) !== hostname
      ) {
        return [];
      }

      const features = isRecord(raw.features) ? raw.features : {};
      return [
        [
          hostname,
          {
            hostname,
            enabled: raw.enabled === true,
            configured: true,
            features: {
              restoreSelection: parseFeature(
                features.restoreSelection,
                DEFAULT_SITE_FEATURES.restoreSelection,
              ),
              restoreCopy: parseFeature(
                features.restoreCopy,
                DEFAULT_SITE_FEATURES.restoreCopy,
              ),
              restoreContextMenu: parseFeature(
                features.restoreContextMenu,
                DEFAULT_SITE_FEATURES.restoreContextMenu,
              ),
              cleanupOverlays: parseFeature(
                features.cleanupOverlays,
                DEFAULT_SITE_FEATURES.cleanupOverlays,
              ),
            },
          },
        ],
      ];
    }),
  );
}

function parseFeature(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function areSettingsCanonical(
  raw: unknown,
  parsed: PageEaseSettings | null,
): boolean {
  if (!parsed || !isRecord(raw)) return false;
  return (
    raw.enabled === parsed.enabled &&
    raw.autoModeEnabled === parsed.autoModeEnabled &&
    raw.autoRepairEnabled === parsed.autoRepairEnabled &&
    raw.manualRulesEnabled === parsed.manualRulesEnabled &&
    raw.executionLogsEnabled === parsed.executionLogsEnabled &&
    raw.language === parsed.language &&
    Object.keys(raw).length === 6
  );
}

function serializeSitePreferences(
  sites: Record<string, SitePreferences>,
): Record<string, Omit<SitePreferences, "configured">> {
  return Object.fromEntries(
    Object.entries(sites).map(([hostname, site]) => [
      hostname,
      {
        hostname: site.hostname,
        enabled: site.enabled,
        features: { ...site.features },
      },
    ]),
  );
}

function areSitesCanonical(
  raw: unknown,
  parsed: Record<string, SitePreferences>,
): boolean {
  if (
    !isRecord(raw) ||
    Object.keys(raw).length !== Object.keys(parsed).length
  ) {
    return false;
  }

  return Object.entries(parsed).every(([hostname, site]) => {
    const storedSite = raw[hostname];
    if (!isRecord(storedSite) || !isRecord(storedSite.features)) return false;
    return (
      storedSite.hostname === hostname &&
      storedSite.enabled === site.enabled &&
      Object.keys(storedSite).length === 3 &&
      storedSite.features.restoreSelection === site.features.restoreSelection &&
      storedSite.features.restoreCopy === site.features.restoreCopy &&
      storedSite.features.restoreContextMenu ===
        site.features.restoreContextMenu &&
      storedSite.features.cleanupOverlays === site.features.cleanupOverlays &&
      Object.keys(storedSite.features).length === 4
    );
  });
}

async function readRuleOverrides(
  storage: LocalStorageArea,
): Promise<RuleOverrides> {
  const stored = await storage.get([STORAGE_KEYS.ruleOverrides]);
  return parseRuleOverrides(stored[STORAGE_KEYS.ruleOverrides]);
}

function parseRuleOverrides(value: unknown): RuleOverrides {
  if (!isRecord(value)) return {};

  const overrides: RuleOverrides = {};
  for (const [ruleId, enabled] of Object.entries(value)) {
    if (isValidRuleId(ruleId) && typeof enabled === "boolean") {
      overrides[ruleId] = enabled;
    }
  }
  return overrides;
}

function requireHostname(hostname: string): string {
  const normalized = normalizeHostname(hostname);
  if (!normalized) throw new TypeError("A valid hostname is required.");
  return normalized;
}

function requireRuleId(ruleId: string): void {
  if (!isValidRuleId(ruleId)) {
    throw new TypeError("A valid rule id is required.");
  }
}
