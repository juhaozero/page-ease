import { describe, expect, it, vi } from "vitest";

import { createExtensionService } from "./extension-service";
import {
  createStorageRepository,
  type StorageRepository,
} from "../storage/storage-repository";
import type { LocalStorageArea } from "../storage/storage-repository";
import { parseRulesImportText } from "../../rules/transfer/rule-transfer";
import type {
  RuntimeRequest,
  RuntimeSummary,
} from "../../shared/messages/runtime-messages";

class TestStorage implements LocalStorageArea {
  private readonly data: Record<string, unknown> = {};
  async get(keys: string[]): Promise<Record<string, unknown>> {
    return Object.fromEntries(
      keys.flatMap((key) => (key in this.data ? [[key, this.data[key]]] : [])),
    );
  }
  async set(items: Record<string, unknown>): Promise<void> {
    Object.assign(this.data, items);
  }
}

const extensionSender = {
  id: "pageease-test-id",
  url: "chrome-extension://pageease-test-id/popup.html",
};

const emptySummary: RuntimeSummary = {
  connected: true,
  runtimeEnabled: true,
  appliedRuleIds: [],
  results: [],
  candidates: [],
  pickerState: "idle",
  undoAvailable: false,
};

function defaultRuntimeData(request: RuntimeRequest): unknown {
  switch (request.type) {
    case "PAGE_RUNTIME_ACTIVATE":
    case "PAGE_RUNTIME_REFRESH":
    case "PAGE_RUNTIME_GET_SUMMARY":
      return emptySummary;
    case "PAGE_RUNTIME_START_PICKER":
      return { status: "started" };
    case "PAGE_RUNTIME_STOP_PICKER":
      return { status: "not-active" };
    case "PAGE_RUNTIME_UNDO_LAST":
      return { status: "nothing-to-undo" };
    case "PAGE_RUNTIME_APPLY_CANDIDATE":
      return {
        status: "skipped",
        code: "CANDIDATE_NOT_FOUND",
        summary: emptySummary,
      };
    case "PAGE_RUNTIME_HIGHLIGHT_CANDIDATE":
      return { status: "highlighted" };
  }
}

function makeService(overrides?: {
  url?: string;
  id?: number;
  repository?: StorageRepository;
  builtinRules?: unknown[];
  extensionVersion?: string;
  injectRuntime?: (tabId: number) => Promise<boolean>;
  sendToTab?: (tabId: number, request: RuntimeRequest) => Promise<unknown>;
  syncAutoModeTabs?: () => Promise<void>;
}) {
  const injectRuntime = overrides?.injectRuntime ?? vi.fn(async () => true);
  const repository =
    overrides?.repository ?? createStorageRepository(new TestStorage());
  const sendToTab = vi.fn(
    overrides?.sendToTab ??
      (async (_tabId: number, request: RuntimeRequest) => ({
        ok: true,
        data: defaultRuntimeData(request),
      })),
  );
  const handler = createExtensionService({
    extensionId: "pageease-test-id",
    extensionVersion: overrides?.extensionVersion ?? "9.9.9",
    builtinRules: overrides?.builtinRules ?? [],
    repository,
    queryActiveTab: async () => ({
      id: overrides?.id ?? 12,
      url: overrides?.url ?? "https://Example.com./article",
    }),
    injectRuntime,
    sendToTab,
    ...(overrides?.syncAutoModeTabs
      ? { syncAutoModeTabs: overrides.syncAutoModeTabs }
      : {}),
  });
  return { handler, injectRuntime, sendToTab, repository };
}

function rawRule(id: string, overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    id,
    name: `Rule ${id}`,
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
    ...overrides,
  };
}

describe("extension service", () => {
  it("returns current hostname with that site's persisted preferences", async () => {
    const { handler, repository } = makeService();
    await repository.updateSitePreferences("example.com", {
      enabled: true,
      features: { restoreCopy: true },
    });

    const response = await handler(
      { type: "GET_POPUP_STATE" },
      extensionSender,
    );

    expect(response).toMatchObject({
      ok: true,
      data: {
        tab: { status: "available", hostname: "example.com" },
        sitePreferences: {
          hostname: "example.com",
          enabled: true,
          features: { restoreCopy: true },
        },
      },
    });
  });

  it("does not expose site settings for browser-internal pages", async () => {
    const { handler } = makeService({ url: "chrome://extensions/" });

    expect(
      await handler({ type: "GET_POPUP_STATE" }, extensionSender),
    ).toMatchObject({
      ok: true,
      data: {
        tab: { status: "unavailable", reason: "unsupported-page" },
        sitePreferences: null,
      },
    });
  });

  it("reports an active-tab query failure distinctly", async () => {
    const repository = createStorageRepository(new TestStorage());
    const handler = createExtensionService({
      extensionId: "pageease-test-id",
      repository,
      queryActiveTab: async () => {
        throw new Error("tabs query failed");
      },
      injectRuntime: async () => true,
    });

    expect(await handler({ type: "GET_POPUP_STATE" }, extensionSender)).toEqual(
      {
        ok: false,
        error: { code: "TAB_QUERY_FAILED" },
      },
    );
  });

  it("requires the extension UI as the sender", async () => {
    const { handler } = makeService();

    expect(
      await handler(
        { type: "GET_SETTINGS" },
        { id: "other", url: "https://example.com" },
      ),
    ).toEqual({
      ok: false,
      error: { code: "UNAUTHORIZED_SENDER" },
    });
  });

  it("rejects malformed and unknown message payloads", async () => {
    const { handler } = makeService();

    expect(
      await handler(
        { type: "UPDATE_SETTINGS", patch: { enabled: "yes" } },
        extensionSender,
      ),
    ).toEqual({
      ok: false,
      error: { code: "INVALID_REQUEST" },
    });
    expect(await handler({ type: "UNKNOWN" }, extensionSender)).toEqual({
      ok: false,
      error: { code: "INVALID_REQUEST" },
    });
    expect(
      await handler(
        { type: "SET_RULE_ENABLED", ruleId: 123, enabled: true },
        extensionSender,
      ),
    ).toEqual({ ok: false, error: { code: "INVALID_REQUEST" } });
    expect(
      await handler(
        { type: "IMPORT_RULES", rules: "not-array" },
        extensionSender,
      ),
    ).toEqual({ ok: false, error: { code: "INVALID_REQUEST" } });
  });

  it("persists site preferences against the active tab hostname", async () => {
    const { handler, repository } = makeService();

    const updated = await handler(
      { type: "UPDATE_SITE_PREFERENCES", patch: { enabled: true } },
      extensionSender,
    );

    expect(updated).toMatchObject({
      ok: true,
      data: { hostname: "example.com", enabled: true },
    });
    expect(await repository.getSitePreferences("example.com")).toMatchObject({
      enabled: true,
    });
    expect(await repository.getSitePreferences("other.example")).toMatchObject({
      enabled: false,
    });
    expect(
      await handler(
        {
          type: "UPDATE_SITE_PREFERENCES",
          patch: { enabled: true, hostname: "other.example" },
        },
        extensionSender,
      ),
    ).toEqual({
      ok: false,
      error: { code: "INVALID_REQUEST" },
    });
  });

  it("persists settings changes and refreshes the active page runtime", async () => {
    const { handler, repository, sendToTab } = makeService();

    const response = await handler(
      {
        type: "UPDATE_SETTINGS",
        patch: { enabled: true, executionLogsEnabled: true },
      },
      extensionSender,
    );

    expect(response).toMatchObject({
      ok: true,
      data: { enabled: true, executionLogsEnabled: true },
    });
    expect((await repository.getSettings()).executionLogsEnabled).toBe(true);
    expect(sendToTab).toHaveBeenCalledWith(12, {
      type: "PAGE_RUNTIME_REFRESH",
    });
  });

  it("syncs open tabs when auto mode is enabled and tolerates sync failures", async () => {
    const syncAutoModeTabs = vi.fn(async () => undefined);
    const { handler } = makeService({ syncAutoModeTabs });

    const response = await handler(
      {
        type: "UPDATE_SETTINGS",
        patch: {
          autoModeEnabled: true,
          enabled: true,
          autoRepairEnabled: true,
        },
      },
      extensionSender,
    );
    expect(response).toMatchObject({
      ok: true,
      data: { autoModeEnabled: true, enabled: true, autoRepairEnabled: true },
    });
    expect(syncAutoModeTabs).toHaveBeenCalledTimes(1);

    const failing = makeService({
      syncAutoModeTabs: async () => {
        throw new Error("query failed");
      },
    });
    expect(
      await failing.handler(
        { type: "UPDATE_SETTINGS", patch: { autoModeEnabled: true } },
        extensionSender,
      ),
    ).toMatchObject({ ok: true, data: { autoModeEnabled: true } });

    syncAutoModeTabs.mockClear();
    await handler(
      { type: "UPDATE_SETTINGS", patch: { executionLogsEnabled: true } },
      extensionSender,
    );
    expect(syncAutoModeTabs).not.toHaveBeenCalled();
  });

  it("injects the unlisted runtime only for a supported active page", async () => {
    const { handler, injectRuntime, sendToTab } = makeService();

    expect(
      await handler({ type: "ACTIVATE_CURRENT_PAGE" }, extensionSender),
    ).toEqual({
      ok: true,
      data: { status: "ready", summary: emptySummary },
    });
    expect(injectRuntime).toHaveBeenCalledWith(12);
    expect(sendToTab).toHaveBeenCalledWith(12, {
      type: "PAGE_RUNTIME_ACTIVATE",
    });
  });

  it("returns an explicit access error when injection is denied", async () => {
    const { handler, sendToTab } = makeService({
      injectRuntime: async () => {
        throw new Error("Cannot access contents of the page");
      },
    });

    expect(
      await handler({ type: "ACTIVATE_CURRENT_PAGE" }, extensionSender),
    ).toEqual({
      ok: false,
      error: { code: "PAGE_ACCESS_DENIED" },
    });
    expect(sendToTab).not.toHaveBeenCalled();
  });

  it("does not attempt injection on an unsupported page", async () => {
    const { handler, injectRuntime } = makeService({
      url: "chrome://extensions/",
    });

    expect(
      await handler({ type: "ACTIVATE_CURRENT_PAGE" }, extensionSender),
    ).toEqual({
      ok: false,
      error: { code: "UNSUPPORTED_PAGE" },
    });
    expect(injectRuntime).not.toHaveBeenCalled();
  });

  it("reports PAGE_RUNTIME_UNAVAILABLE when the content runtime cannot respond", async () => {
    const { handler } = makeService({
      sendToTab: async () => {
        throw new Error("Receiving end does not exist");
      },
    });

    expect(
      await handler({ type: "ACTIVATE_CURRENT_PAGE" }, extensionSender),
    ).toEqual({
      ok: false,
      error: { code: "PAGE_RUNTIME_UNAVAILABLE" },
    });
  });

  it("starts, stops and undoes page picker operations through the runtime", async () => {
    const { handler, sendToTab } = makeService();

    expect(
      await handler({ type: "START_ELEMENT_PICKER" }, extensionSender),
    ).toEqual({ ok: true, data: { status: "started" } });
    expect(sendToTab).toHaveBeenLastCalledWith(12, {
      type: "PAGE_RUNTIME_START_PICKER",
    });

    sendToTab.mockResolvedValueOnce({
      ok: true,
      data: { status: "stopped" },
    });
    expect(
      await handler({ type: "STOP_ELEMENT_PICKER" }, extensionSender),
    ).toEqual({ ok: true, data: { status: "stopped" } });

    sendToTab.mockResolvedValueOnce({
      ok: true,
      data: { status: "undone" },
    });
    expect(
      await handler({ type: "UNDO_LAST_ACTION" }, extensionSender),
    ).toEqual({ ok: true, data: { status: "undone" } });
  });

  it("applies detected page candidates through the runtime", async () => {
    const candidateResult = {
      status: "applied",
      code: "APPLIED",
      summary: { ...emptySummary, undoAvailable: true },
    };
    const { handler, sendToTab } = makeService();
    sendToTab.mockResolvedValueOnce({ ok: true, data: candidateResult });

    expect(
      await handler(
        { type: "APPLY_PAGE_CANDIDATE", candidateId: "candidate-1" },
        extensionSender,
      ),
    ).toEqual({ ok: true, data: candidateResult });
    expect(sendToTab).toHaveBeenCalledWith(12, {
      type: "PAGE_RUNTIME_APPLY_CANDIDATE",
      candidateId: "candidate-1",
    });

    expect(
      await handler(
        { type: "APPLY_PAGE_CANDIDATE", candidateId: "bad-id" },
        extensionSender,
      ),
    ).toEqual({ ok: false, error: { code: "INVALID_REQUEST" } });

    sendToTab.mockRejectedValueOnce(new Error("no receiver"));
    expect(
      await handler(
        { type: "APPLY_PAGE_CANDIDATE", candidateId: "candidate-2" },
        extensionSender,
      ),
    ).toEqual({
      ok: false,
      error: { code: "PAGE_RUNTIME_UNAVAILABLE" },
    });
  });

  it("highlights and clears detected page candidates through the runtime", async () => {
    const { handler, sendToTab } = makeService();
    sendToTab.mockResolvedValueOnce({
      ok: true,
      data: { status: "highlighted" },
    });

    expect(
      await handler(
        { type: "HIGHLIGHT_PAGE_CANDIDATE", candidateId: "candidate-1" },
        extensionSender,
      ),
    ).toEqual({ ok: true, data: { status: "highlighted" } });
    expect(sendToTab).toHaveBeenCalledWith(12, {
      type: "PAGE_RUNTIME_HIGHLIGHT_CANDIDATE",
      candidateId: "candidate-1",
    });

    sendToTab.mockResolvedValueOnce({
      ok: true,
      data: { status: "cleared" },
    });
    expect(
      await handler(
        { type: "HIGHLIGHT_PAGE_CANDIDATE", candidateId: null },
        extensionSender,
      ),
    ).toEqual({ ok: true, data: { status: "cleared" } });
    expect(sendToTab).toHaveBeenCalledWith(12, {
      type: "PAGE_RUNTIME_HIGHLIGHT_CANDIDATE",
      candidateId: null,
    });

    expect(
      await handler(
        { type: "HIGHLIGHT_PAGE_CANDIDATE", candidateId: "bad-id" },
        extensionSender,
      ),
    ).toEqual({ ok: false, error: { code: "INVALID_REQUEST" } });

    sendToTab.mockResolvedValueOnce({
      ok: true,
      data: { status: "highlighted" },
    });
    expect(
      await handler(
        {
          type: "HIGHLIGHT_PAGE_CANDIDATE",
          candidateId: "candidate-1",
          persistent: true,
        },
        extensionSender,
      ),
    ).toEqual({ ok: true, data: { status: "highlighted" } });
    expect(sendToTab).toHaveBeenLastCalledWith(12, {
      type: "PAGE_RUNTIME_HIGHLIGHT_CANDIDATE",
      candidateId: "candidate-1",
      persistent: true,
    });

    expect(
      await handler(
        {
          type: "HIGHLIGHT_PAGE_CANDIDATE",
          candidateId: "candidate-1",
          persistent: "yes",
        },
        extensionSender,
      ),
    ).toEqual({ ok: false, error: { code: "INVALID_REQUEST" } });

    sendToTab.mockRejectedValueOnce(new Error("no receiver"));
    expect(
      await handler(
        { type: "HIGHLIGHT_PAGE_CANDIDATE", candidateId: "candidate-2" },
        extensionSender,
      ),
    ).toEqual({
      ok: false,
      error: { code: "PAGE_RUNTIME_UNAVAILABLE" },
    });
  });

  it("returns graceful statuses for picker, undo and summary when runtime is unavailable", async () => {
    const { handler, sendToTab } = makeService();
    sendToTab.mockRejectedValue(new Error("no receiver"));

    expect(
      await handler({ type: "START_ELEMENT_PICKER" }, extensionSender),
    ).toEqual({
      ok: false,
      error: { code: "PAGE_RUNTIME_UNAVAILABLE" },
    });
    expect(
      await handler({ type: "STOP_ELEMENT_PICKER" }, extensionSender),
    ).toEqual({ ok: true, data: { status: "not-active" } });
    expect(
      await handler({ type: "UNDO_LAST_ACTION" }, extensionSender),
    ).toEqual({
      ok: false,
      error: { code: "PAGE_RUNTIME_UNAVAILABLE" },
    });
    expect(
      await handler({ type: "GET_RULE_SUMMARY" }, extensionSender),
    ).toEqual({
      ok: true,
      data: {
        connected: false,
        runtimeEnabled: false,
        appliedRuleIds: [],
        results: [],
        candidates: [],
        pickerState: "idle",
        undoAvailable: false,
      },
    });
  });

  it("lists built-in and user rules with effective enabled state", async () => {
    const builtinRule = rawRule("builtin-rule", { enabledByDefault: true });
    const { handler, repository } = makeService({
      builtinRules: [builtinRule],
    });
    await repository.createUserRule(rawRule("user-rule"));
    await repository.setRuleOverride("builtin-rule", false);

    const response = await handler(
      { type: "GET_RULES_OVERVIEW" },
      extensionSender,
    );

    expect(response).toMatchObject({
      ok: true,
      data: {
        rules: [
          expect.objectContaining({
            id: "builtin-rule",
            source: "builtin",
            enabled: false,
            enabledByDefault: true,
          }),
          expect.objectContaining({
            id: "user-rule",
            source: "user",
            enabled: true,
            enabledByDefault: false,
          }),
        ],
      },
    });
  });

  it("toggles built-in overrides and user rule enabled state", async () => {
    const builtinRule = rawRule("builtin-rule", { enabledByDefault: true });
    const { handler, repository, sendToTab } = makeService({
      builtinRules: [builtinRule],
    });
    await repository.createUserRule(rawRule("user-rule"));

    expect(
      await handler(
        { type: "SET_RULE_ENABLED", ruleId: "builtin-rule", enabled: false },
        extensionSender,
      ),
    ).toEqual({
      ok: true,
      data: { ruleId: "builtin-rule", enabled: false },
    });
    expect(await repository.getRuleOverrides()).toEqual({
      "builtin-rule": false,
    });

    await handler(
      { type: "SET_RULE_ENABLED", ruleId: "user-rule", enabled: false },
      extensionSender,
    );
    expect((await repository.getUserRules()).records[0]?.enabled).toBe(false);

    await handler({ type: "RESET_BUILTIN_RULE_OVERRIDES" }, extensionSender);
    expect(await repository.getRuleOverrides()).toEqual({});

    expect(
      await handler(
        { type: "SET_RULE_ENABLED", ruleId: "missing-rule", enabled: true },
        extensionSender,
      ),
    ).toEqual({ ok: false, error: { code: "RULE_NOT_FOUND" } });
    expect(sendToTab).toHaveBeenCalledWith(12, {
      type: "PAGE_RUNTIME_REFRESH",
    });
  });

  it("updates and deletes user rules with validation errors", async () => {
    const { handler, repository } = makeService();
    await repository.createUserRule(rawRule("user-rule"));

    expect(
      await handler(
        {
          type: "UPDATE_USER_RULE",
          rule: rawRule("user-rule", { name: "Updated name" }),
        },
        extensionSender,
      ),
    ).toEqual({
      ok: true,
      data: { status: "updated", ruleId: "user-rule" },
    });
    expect((await repository.getUserRules()).records[0]?.rule.name).toBe(
      "Updated name",
    );

    expect(
      await handler(
        {
          type: "UPDATE_USER_RULE",
          rule: rawRule("user-rule", { actions: [] }),
        },
        extensionSender,
      ),
    ).toEqual({ ok: false, error: { code: "INVALID_RULE" } });

    expect(
      await handler(
        { type: "UPDATE_USER_RULE", rule: rawRule("missing") },
        extensionSender,
      ),
    ).toEqual({ ok: false, error: { code: "RULE_NOT_FOUND" } });

    expect(
      await handler(
        { type: "DELETE_USER_RULE", ruleId: "user-rule" },
        extensionSender,
      ),
    ).toEqual({
      ok: true,
      data: { status: "deleted", ruleId: "user-rule" },
    });
    expect(
      await handler(
        { type: "DELETE_USER_RULE", ruleId: "user-rule" },
        extensionSender,
      ),
    ).toEqual({ ok: false, error: { code: "RULE_NOT_FOUND" } });
  });

  it("imports valid rules, reports rejected rules and exports re-importable JSON", async () => {
    const builtinRule = rawRule("builtin-rule");
    const { handler, repository, sendToTab } = makeService({
      builtinRules: [builtinRule],
    });

    const importResponse = await handler(
      {
        type: "IMPORT_RULES",
        rules: [
          rawRule("imported-one"),
          rawRule("imported-two"),
          rawRule("builtin-rule"),
          rawRule("bad-action", {
            actions: [{ id: "x", type: "run-script", enabled: true }],
          }),
          rawRule("future", { schemaVersion: 2 }),
          rawRule("imported-one"),
        ],
      },
      extensionSender,
    );

    expect(importResponse).toMatchObject({
      ok: true,
      data: {
        importedRuleIds: ["imported-one", "imported-two"],
      },
    });
    const diagnostics = importResponse.ok
      ? (importResponse.data as { diagnostics: unknown[] }).diagnostics
      : [];
    expect(sendToTab).toHaveBeenCalledWith(12, {
      type: "PAGE_RUNTIME_REFRESH",
    });
    expect(diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "DUPLICATE_RULE_ID",
          ruleId: "builtin-rule",
        }),
        expect.objectContaining({ code: "UNKNOWN_ACTION_TYPE" }),
        expect.objectContaining({
          code: "UNSUPPORTED_SCHEMA_VERSION",
          ruleId: "future",
        }),
      ]),
    );

    const exportResponse = await handler(
      { type: "EXPORT_RULES" },
      extensionSender,
    );
    expect(exportResponse.ok).toBe(true);
    if (!exportResponse.ok) return;
    const json = (exportResponse.data as { json: string }).json;
    const parsed = parseRulesImportText(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.preview.rules.map((rule) => rule.id)).toEqual([
      "imported-one",
      "imported-two",
    ]);

    // Re-importing the exported JSON is idempotent and updates existing rules.
    const reimport = await handler(
      { type: "IMPORT_RULES", rules: parsed.preview.rules },
      extensionSender,
    );
    expect(reimport).toMatchObject({
      ok: true,
      data: { importedRuleIds: ["imported-one", "imported-two"] },
    });
    expect((await repository.getUserRules()).records).toHaveLength(2);
  });

  it("reads and clears execution logs, returns app info and clears all data", async () => {
    const { handler, repository } = makeService({
      extensionVersion: "1.2.3",
      builtinRules: [rawRule("builtin-rule")],
    });
    await repository.appendExecutionLogs([
      {
        timestamp: 50,
        host: "example.com",
        ruleId: "user-rule",
        actionId: "hide",
        status: "applied",
        code: "APPLIED",
      },
    ]);
    await repository.createUserRule(rawRule("user-rule"));
    await repository.updateSettings({ enabled: true });

    expect(
      await handler({ type: "GET_EXECUTION_LOGS" }, extensionSender),
    ).toEqual({
      ok: true,
      data: [
        {
          timestamp: 50,
          host: "example.com",
          ruleId: "user-rule",
          actionId: "hide",
          status: "applied",
          code: "APPLIED",
        },
      ],
    });

    expect(await handler({ type: "GET_APP_INFO" }, extensionSender)).toEqual({
      ok: true,
      data: {
        appVersion: "1.2.3",
        storageSchemaVersion: 3,
        ruleSchemaVersion: 1,
        builtinRuleCount: 1,
        updateCheckStatus: "disabled-pending-source-policy",
      },
    });

    expect(
      await handler({ type: "CLEAR_EXECUTION_LOGS" }, extensionSender),
    ).toEqual({ ok: true, data: { status: "cleared" } });
    expect(
      await handler({ type: "GET_EXECUTION_LOGS" }, extensionSender),
    ).toEqual({ ok: true, data: [] });

    expect(await handler({ type: "CLEAR_ALL_DATA" }, extensionSender)).toEqual({
      ok: true,
      data: { status: "cleared" },
    });
    expect((await repository.getSettings()).enabled).toBe(false);
    expect((await repository.getUserRules()).records).toEqual([]);
  });
});
