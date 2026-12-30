import { describe, expect, it } from "vitest";

import {
  InvalidRuleError,
  STORAGE_KEYS,
  UnsupportedStorageVersionError,
  UserRuleIdConflictError,
  UserRuleNotFoundError,
  createStorageRepository,
  type LocalStorageArea,
} from "./storage-repository";
import {
  DEFAULT_SETTINGS,
  STORAGE_SCHEMA_VERSION,
} from "../../shared/settings/settings";

class MemoryStorage implements LocalStorageArea {
  readonly data: Record<string, unknown> = {};
  failWrites = false;
  failReads = false;

  async get(keys: string[]): Promise<Record<string, unknown>> {
    if (this.failReads) throw new Error("storage read failed");
    return Object.fromEntries(
      keys.flatMap((key) => (key in this.data ? [[key, this.data[key]]] : [])),
    );
  }

  async set(items: Record<string, unknown>): Promise<void> {
    if (this.failWrites) throw new Error("storage write failed");
    Object.assign(this.data, items);
  }
}

describe("storage repository", () => {
  it("initializes versioned defaults on first read", async () => {
    const storage = new MemoryStorage();
    const repository = createStorageRepository(storage);

    expect(await repository.getSettings()).toEqual(DEFAULT_SETTINGS);
    expect(storage.data[STORAGE_KEYS.settings]).toEqual(DEFAULT_SETTINGS);
    expect(storage.data[STORAGE_KEYS.schemaVersion]).toBe(
      STORAGE_SCHEMA_VERSION,
    );
    expect(storage.data[STORAGE_KEYS.sitePreferences]).toEqual({});
  });

  it("only writes the preference key it changes", async () => {
    const storage = new MemoryStorage();
    const repository = createStorageRepository(storage);
    await repository.getSettings();

    const writes: Record<string, unknown>[] = [];
    const persist = storage.set.bind(storage);
    storage.set = async (items) => {
      writes.push(items);
      await persist(items);
    };

    await repository.updateSettings({ enabled: true });
    expect(writes.at(-1)).not.toHaveProperty(STORAGE_KEYS.sitePreferences);

    writes.length = 0;
    await repository.updateSitePreferences("example.com", { enabled: true });
    expect(writes.at(-1)).not.toHaveProperty(STORAGE_KEYS.settings);
  });

  it("defaults all site features to on while preserving explicit stored values", async () => {
    const storage = new MemoryStorage();
    storage.data[STORAGE_KEYS.schemaVersion] = STORAGE_SCHEMA_VERSION;
    storage.data[STORAGE_KEYS.settings] = { ...DEFAULT_SETTINGS };
    storage.data[STORAGE_KEYS.sitePreferences] = {
      "example.com": {
        hostname: "example.com",
        enabled: true,
        features: { restoreCopy: false },
      },
    };
    const repository = createStorageRepository(storage);

    expect(
      (await repository.getSitePreferences("fresh.example")).features,
    ).toEqual({
      restoreSelection: true,
      restoreCopy: true,
      restoreContextMenu: true,
      cleanupOverlays: true,
    });
    expect(
      (await repository.getSitePreferences("example.com")).features,
    ).toEqual({
      restoreSelection: true,
      restoreCopy: false,
      restoreContextMenu: true,
      cleanupOverlays: true,
    });
  });

  it("persists settings and keeps normalized sites isolated", async () => {
    const repository = createStorageRepository(new MemoryStorage());

    await repository.updateSettings({ enabled: true });
    await repository.updateSitePreferences("EXAMPLE.COM.", {
      enabled: true,
      features: { restoreCopy: true },
    });

    expect((await repository.getSettings()).enabled).toBe(true);
    expect(await repository.getSitePreferences("example.com")).toMatchObject({
      hostname: "example.com",
      enabled: true,
      features: { restoreCopy: true },
    });
    expect(
      await repository.getSitePreferences("sub.example.com"),
    ).toMatchObject({
      hostname: "sub.example.com",
      enabled: false,
      features: { restoreCopy: true },
    });
  });

  it("tracks whether site preferences were explicitly configured without storing derived fields", async () => {
    const storage = new MemoryStorage();
    const repository = createStorageRepository(storage);

    expect(await repository.getSitePreferences("example.com")).toMatchObject({
      enabled: false,
      configured: false,
    });

    const updated = await repository.updateSitePreferences("example.com", {
      enabled: false,
    });
    expect(updated.configured).toBe(true);
    expect(
      (await repository.getSitePreferences("example.com")).configured,
    ).toBe(true);
    const stored = storage.data[STORAGE_KEYS.sitePreferences] as Record<
      string,
      Record<string, unknown>
    >;
    expect(Object.keys(stored["example.com"] ?? {}).sort()).toEqual([
      "enabled",
      "features",
      "hostname",
    ]);
  });

  it("does not pause an unconfigured site in auto mode when only features change", async () => {
    const repository = createStorageRepository(new MemoryStorage());
    await repository.updateSettings({
      autoModeEnabled: true,
      enabled: true,
    });

    const updated = await repository.updateSitePreferences("example.com", {
      features: { cleanupOverlays: true },
    });

    expect(updated).toMatchObject({
      enabled: true,
      configured: true,
      features: { cleanupOverlays: true },
    });
    expect(await repository.getSitePreferences("example.com")).toMatchObject({
      enabled: true,
      configured: true,
    });
  });

  it("repairs malformed individual settings without discarding valid site data", async () => {
    const storage = new MemoryStorage();
    storage.data[STORAGE_KEYS.schemaVersion] = STORAGE_SCHEMA_VERSION;
    storage.data[STORAGE_KEYS.settings] = { enabled: "yes" };
    storage.data[STORAGE_KEYS.sitePreferences] = {
      "example.com": {
        hostname: "example.com",
        enabled: true,
        features: { restoreCopy: true },
      },
    };
    const repository = createStorageRepository(storage);

    expect(await repository.getSettings()).toEqual(DEFAULT_SETTINGS);
    expect((await repository.getSitePreferences("example.com")).enabled).toBe(
      true,
    );
  });

  it("does not overwrite data written by a newer schema", async () => {
    const storage = new MemoryStorage();
    storage.data[STORAGE_KEYS.schemaVersion] = STORAGE_SCHEMA_VERSION + 1;
    storage.data[STORAGE_KEYS.settings] = { preserve: "newer data" };
    const repository = createStorageRepository(storage);

    await expect(repository.getSettings()).rejects.toBeInstanceOf(
      UnsupportedStorageVersionError,
    );
    expect(storage.data[STORAGE_KEYS.settings]).toEqual({
      preserve: "newer data",
    });
  });

  it("surfaces storage write failures instead of reporting success", async () => {
    const storage = new MemoryStorage();
    const repository = createStorageRepository(storage);
    storage.failWrites = true;

    await expect(repository.updateSettings({ enabled: true })).rejects.toThrow(
      "storage write failed",
    );
  });

  it("surfaces storage read failures", async () => {
    const storage = new MemoryStorage();
    storage.failReads = true;
    const repository = createStorageRepository(storage);

    await expect(repository.getSettings()).rejects.toThrow(
      "storage read failed",
    );
  });

  it("rejects malformed hosts", async () => {
    const repository = createStorageRepository(new MemoryStorage());

    await expect(
      repository.getSitePreferences("example.com/path"),
    ).rejects.toThrow("A valid hostname is required.");
  });

  it("persists and clears built-in rule overrides independently of settings", async () => {
    const storage = new MemoryStorage();
    const repository = createStorageRepository(storage);

    expect(await repository.getRuleOverrides()).toEqual({});
    expect(await repository.setRuleOverride("example-rule", false)).toEqual({
      "example-rule": false,
    });
    expect(await repository.getRuleOverrides()).toEqual({
      "example-rule": false,
    });
    expect(storage.data[STORAGE_KEYS.ruleOverrides]).toEqual({
      "example-rule": false,
    });

    expect(await repository.clearRuleOverride("example-rule")).toEqual({});
    expect(await repository.getRuleOverrides()).toEqual({});

    await expect(
      repository.setRuleOverride("bad rule id", true),
    ).rejects.toThrow("A valid rule id is required.");
  });

  it("drops malformed rule override entries without touching other keys", async () => {
    const storage = new MemoryStorage();
    storage.data[STORAGE_KEYS.ruleOverrides] = {
      good: true,
      broken: "yes",
      "bad id": false,
    };
    storage.data[STORAGE_KEYS.userRules] = { keep: "untouched" };
    const repository = createStorageRepository(storage);

    expect(await repository.getRuleOverrides()).toEqual({ good: true });
    expect(storage.data[STORAGE_KEYS.userRules]).toEqual({
      keep: "untouched",
    });
  });

  it("reads valid user rules and isolates invalid stored records", async () => {
    const storage = new MemoryStorage();
    const validRule = {
      schemaVersion: 1,
      id: "user-rule",
      name: "User rule",
      version: "1.0.0",
      matches: [{ host: "example.com" }],
      enabledByDefault: false,
      riskLevel: "low",
      actions: [
        {
          id: "hide-overlay",
          type: "hide-element",
          selector: ".overlay",
          enabled: true,
        },
      ],
    };
    storage.data[STORAGE_KEYS.userRules] = {
      "user-rule": {
        id: "user-rule",
        rule: validRule,
        enabled: true,
        createdAt: 10,
        updatedAt: 20,
      },
      broken: {
        id: "broken",
        rule: { ...validRule, id: "broken", schemaVersion: 9 },
        enabled: true,
        createdAt: 10,
        updatedAt: 20,
      },
      mismatch: {
        id: "other-id",
        rule: validRule,
        enabled: true,
        createdAt: 10,
        updatedAt: 20,
      },
    };
    const repository = createStorageRepository(storage);

    const result = await repository.getUserRules();

    expect(result.records).toHaveLength(1);
    expect(result.records[0]).toMatchObject({
      id: "user-rule",
      enabled: true,
      rule: {
        id: "user-rule",
        priority: 0,
        actions: [expect.objectContaining({ maxMatches: 20 })],
      },
    });
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "UNSUPPORTED_SCHEMA_VERSION",
          ruleId: "broken",
        }),
        expect.objectContaining({ code: "INVALID_USER_RULE_RECORD" }),
      ]),
    );
    // Invalid user rules are reported but never silently deleted.
    expect(Object.keys(storage.data[STORAGE_KEYS.userRules] as object)).toEqual(
      ["user-rule", "broken", "mismatch"],
    );
  });

  it("keeps stored user rules and overrides when settings are repaired", async () => {
    const storage = new MemoryStorage();
    const userRules = { "user-rule": { raw: true } };
    const ruleOverrides = { "example-rule": true };
    storage.data[STORAGE_KEYS.schemaVersion] = STORAGE_SCHEMA_VERSION;
    storage.data[STORAGE_KEYS.settings] = { enabled: "yes" };
    storage.data[STORAGE_KEYS.sitePreferences] = {};
    storage.data[STORAGE_KEYS.userRules] = userRules;
    storage.data[STORAGE_KEYS.ruleOverrides] = ruleOverrides;
    const repository = createStorageRepository(storage);

    expect(await repository.getSettings()).toEqual(DEFAULT_SETTINGS);
    expect(storage.data[STORAGE_KEYS.userRules]).toEqual(userRules);
    expect(storage.data[STORAGE_KEYS.ruleOverrides]).toEqual(ruleOverrides);
  });

  it("migrates version 1 storage to the current schema without dropping rule data", async () => {
    const storage = new MemoryStorage();
    const legacySettings = {
      enabled: true,
      autoRepairEnabled: false,
      manualRulesEnabled: true,
      language: "en",
    };
    const sitePreferences = {
      "example.com": {
        hostname: "example.com",
        enabled: true,
        features: {
          restoreSelection: true,
          restoreCopy: false,
          restoreContextMenu: false,
          cleanupOverlays: true,
        },
      },
    };
    const userRules = { keep: { some: "data" } };
    const overrides = { "builtin-rule": false };
    const logs = [{ keep: "logs" }];
    storage.data[STORAGE_KEYS.schemaVersion] = 1;
    storage.data[STORAGE_KEYS.settings] = legacySettings;
    storage.data[STORAGE_KEYS.sitePreferences] = sitePreferences;
    storage.data[STORAGE_KEYS.userRules] = userRules;
    storage.data[STORAGE_KEYS.ruleOverrides] = overrides;
    storage.data[STORAGE_KEYS.executionLogs] = logs;

    const repository = createStorageRepository(storage);
    const settings = await repository.getSettings();

    expect(settings).toEqual({
      ...legacySettings,
      autoModeEnabled: false,
      executionLogsEnabled: false,
    });
    expect(storage.data[STORAGE_KEYS.schemaVersion]).toBe(
      STORAGE_SCHEMA_VERSION,
    );
    expect(storage.data[STORAGE_KEYS.userRules]).toEqual(userRules);
    expect(storage.data[STORAGE_KEYS.ruleOverrides]).toEqual(overrides);
    expect(storage.data[STORAGE_KEYS.executionLogs]).toEqual(logs);
    expect((await repository.getSitePreferences("example.com")).enabled).toBe(
      true,
    );
  });

  it("creates, updates, toggles and deletes user rules", async () => {
    const storage = new MemoryStorage();
    const repository = createStorageRepository(storage);
    const rule = makeUserRule();

    const created = await repository.createUserRule(rule);
    expect(created).toMatchObject({
      id: "user-rule",
      enabled: true,
      rule: { id: "user-rule", actions: [{ maxMatches: 20 }] },
    });
    expect((await repository.getUserRules()).records).toHaveLength(1);

    await expect(repository.createUserRule(rule)).rejects.toBeInstanceOf(
      UserRuleIdConflictError,
    );

    const updated = await repository.updateUserRule({
      ...rule,
      name: "Renamed",
      actions: [
        {
          id: "hide-selected",
          type: "hide-element",
          selector: "#new-selector",
          enabled: true,
        },
      ],
    });
    expect(updated.rule.name).toBe("Renamed");
    expect(updated.enabled).toBe(true);
    expect(updated.createdAt).toBe(created.createdAt);

    const disabled = await repository.setUserRuleEnabled("user-rule", false);
    expect(disabled.enabled).toBe(false);
    expect((await repository.getUserRules()).records[0]?.enabled).toBe(false);

    await repository.deleteUserRule("user-rule");
    expect((await repository.getUserRules()).records).toEqual([]);
    await expect(repository.deleteUserRule("user-rule")).rejects.toBeInstanceOf(
      UserRuleNotFoundError,
    );
    await expect(repository.updateUserRule(rule)).rejects.toBeInstanceOf(
      UserRuleNotFoundError,
    );
    await expect(
      repository.setUserRuleEnabled("user-rule", true),
    ).rejects.toBeInstanceOf(UserRuleNotFoundError);
  });

  it("rejects invalid user rules without altering existing records", async () => {
    const storage = new MemoryStorage();
    const repository = createStorageRepository(storage);
    const rule = makeUserRule();
    await repository.createUserRule(rule);

    await expect(
      repository.createUserRule({
        ...rule,
        id: "invalid-rule",
        schemaVersion: 9,
      }),
    ).rejects.toBeInstanceOf(InvalidRuleError);
    expect((await repository.getUserRules()).records.map((r) => r.id)).toEqual([
      "user-rule",
    ]);

    await expect(
      repository.updateUserRule({ ...rule, actions: [] }),
    ).rejects.toBeInstanceOf(InvalidRuleError);
    expect(
      (await repository.getUserRules()).records[0]?.rule.actions,
    ).toHaveLength(1);
  });

  it("upserts imported rules idempotently and preserves existing state", async () => {
    const storage = new MemoryStorage();
    const repository = createStorageRepository(storage);
    const first = await repository.createUserRule(makeUserRule());
    await repository.setUserRuleEnabled("user-rule", false);

    const imported = await repository.upsertUserRules([
      makeUserRule({ name: "Imported update" }),
      makeUserRule({ id: "second-rule", name: "Second" }),
    ]);

    expect(imported.map((record) => record.id)).toEqual([
      "user-rule",
      "second-rule",
    ]);
    expect(imported[0]).toMatchObject({
      enabled: false,
      createdAt: first.createdAt,
      rule: { name: "Imported update" },
    });
    expect(imported[1]?.enabled).toBe(true);

    const rawBefore = storage.data[STORAGE_KEYS.userRules];
    await expect(
      repository.upsertUserRules([
        makeUserRule({ id: "duplicate" }),
        makeUserRule({ id: "duplicate" }),
      ]),
    ).rejects.toBeInstanceOf(InvalidRuleError);
    expect(storage.data[STORAGE_KEYS.userRules]).toBe(rawBefore);
  });

  it("appends, bounds, validates and clears execution logs", async () => {
    const storage = new MemoryStorage();
    const repository = createStorageRepository(storage);
    const entry = {
      timestamp: 100,
      host: "example.com",
      ruleId: "rule-1",
      actionId: "action-1",
      status: "applied",
      code: "APPLIED",
    };

    expect(await repository.getExecutionLogs()).toEqual([]);
    await repository.appendExecutionLogs([
      entry,
      { ...entry, timestamp: 101, status: "skipped", code: "NO_MATCHES" },
      { timestamp: "bad", host: "example.com", status: "applied", code: "X" },
    ]);
    expect(await repository.getExecutionLogs()).toHaveLength(2);

    const many = Array.from({ length: 120 }, (_, index) => ({
      ...entry,
      timestamp: index,
    }));
    await repository.appendExecutionLogs(many);
    const bounded = await repository.getExecutionLogs();
    expect(bounded).toHaveLength(100);
    expect(bounded[0]?.timestamp).toBe(20);

    await repository.clearExecutionLogs();
    expect(await repository.getExecutionLogs()).toEqual([]);
  });

  it("resets built-in overrides and clears all local data", async () => {
    const storage = new MemoryStorage();
    const repository = createStorageRepository(storage);
    await repository.updateSettings({
      enabled: true,
      manualRulesEnabled: true,
      executionLogsEnabled: true,
    });
    await repository.updateSitePreferences("example.com", { enabled: true });
    await repository.setRuleOverride("builtin-rule", false);
    await repository.createUserRule(makeUserRule());
    await repository.appendExecutionLogs([
      {
        timestamp: 1,
        host: "example.com",
        status: "applied",
        code: "APPLIED",
      },
    ]);

    expect(await repository.resetRuleOverrides()).toEqual({});
    expect(await repository.getRuleOverrides()).toEqual({});

    await repository.setRuleOverride("builtin-rule", false);
    await repository.clearAllData();

    expect(await repository.getSettings()).toEqual(DEFAULT_SETTINGS);
    expect(await repository.getSitePreferences("example.com")).toMatchObject({
      enabled: false,
    });
    expect(await repository.getRuleOverrides()).toEqual({});
    expect((await repository.getUserRules()).records).toEqual([]);
    expect(await repository.getExecutionLogs()).toEqual([]);
  });
});

function makeUserRule(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    id: "user-rule",
    name: "User rule",
    version: "1.0.0",
    matches: [{ host: "example.com" }],
    enabledByDefault: false,
    riskLevel: "low",
    actions: [
      {
        id: "hide-selected",
        type: "hide-element",
        selector: ".ad-banner",
        enabled: true,
      },
    ],
    ...overrides,
  };
}
