import { describe, expect, it, vi } from "vitest";

import {
  createStorageRepository,
  type LocalStorageArea,
} from "../storage/storage-repository";
import { autoRunForTab, type AutoRunDependencies } from "./auto-run";
import { manifestDeclaresAutoRunOrigins } from "./auto-run-permissions";

class MemoryStorage implements LocalStorageArea {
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

async function makeDependencies(overrides?: {
  permission?: boolean;
  injectRuntime?: (tabId: number) => Promise<boolean>;
  activateTabRuntime?: (tabId: number) => Promise<void>;
}) {
  const repository = createStorageRepository(new MemoryStorage());
  await repository.updateSettings({
    enabled: true,
    autoModeEnabled: true,
    autoRepairEnabled: true,
  });
  const injectRuntime = overrides?.injectRuntime ?? vi.fn(async () => true);
  const activateTabRuntime =
    overrides?.activateTabRuntime ?? vi.fn(async () => undefined);
  const dependencies: AutoRunDependencies = {
    repository,
    hasAutoRunPermission: vi.fn(async () => overrides?.permission ?? true),
    injectRuntime,
    activateTabRuntime,
  };
  return { dependencies, repository, injectRuntime, activateTabRuntime };
}

const tab = { id: 7, url: "https://example.com/article" };

describe("auto-run permission declaration check", () => {
  it("requires both http and https optional host origin declarations", () => {
    expect(
      manifestDeclaresAutoRunOrigins({
        optional_host_permissions: ["http://*/*", "https://*/*"],
      }),
    ).toBe(true);
    expect(
      manifestDeclaresAutoRunOrigins({
        optional_host_permissions: ["https://*/*"],
      }),
    ).toBe(false);
    expect(manifestDeclaresAutoRunOrigins({})).toBe(false);
    expect(
      manifestDeclaresAutoRunOrigins({
        optional_host_permissions: "http://*/*",
      }),
    ).toBe(false);
  });
});

describe("auto-run coordination", () => {
  it("injects and activates runtime on an unconfigured site when auto mode is on", async () => {
    const { dependencies, injectRuntime, activateTabRuntime } =
      await makeDependencies();

    expect(await autoRunForTab(dependencies, tab)).toBe("injected");

    expect(injectRuntime).toHaveBeenCalledWith(7);
    expect(activateTabRuntime).toHaveBeenCalledWith(7);
  });

  it("skips when auto mode is off, master is off, or no tab url", async () => {
    const { dependencies, repository, injectRuntime } =
      await makeDependencies();

    await repository.updateSettings({ autoModeEnabled: false });
    expect(await autoRunForTab(dependencies, tab)).toBe("skipped");

    await repository.updateSettings({ autoModeEnabled: true, enabled: false });
    expect(await autoRunForTab(dependencies, tab)).toBe("skipped");

    expect(await autoRunForTab(dependencies, { id: 7 })).toBe("skipped");
    expect(await autoRunForTab(dependencies, { url: tab.url })).toBe("skipped");
    expect(injectRuntime).not.toHaveBeenCalled();
  });

  it("requires the optional host permission", async () => {
    const { dependencies, injectRuntime } = await makeDependencies({
      permission: false,
    });

    expect(await autoRunForTab(dependencies, tab)).toBe("permission-missing");
    expect(injectRuntime).not.toHaveBeenCalled();
  });

  it("honors an explicit per-site pause in auto mode", async () => {
    const { dependencies, repository, injectRuntime } =
      await makeDependencies();
    await repository.updateSitePreferences("example.com", { enabled: false });

    expect(await autoRunForTab(dependencies, tab)).toBe("paused");
    expect(injectRuntime).not.toHaveBeenCalled();

    await repository.updateSitePreferences("example.com", { enabled: true });
    expect(await autoRunForTab(dependencies, tab)).toBe("injected");
  });

  it("keeps manual-mode behavior opt-in per site", async () => {
    const { dependencies, repository, injectRuntime } =
      await makeDependencies();
    await repository.updateSettings({ autoModeEnabled: false });

    // Explicit site enabled still requires master enabled, but auto-run itself
    // refuses to inject without auto mode.
    await repository.updateSitePreferences("example.com", { enabled: true });
    expect(await autoRunForTab(dependencies, tab)).toBe("skipped");
    expect(injectRuntime).not.toHaveBeenCalled();
  });

  it("excludes unsupported pages and reports injection failures", async () => {
    const { dependencies } = await makeDependencies();

    expect(
      await autoRunForTab(dependencies, { id: 7, url: "chrome://extensions/" }),
    ).toBe("unsupported");
    expect(
      await autoRunForTab(dependencies, {
        id: 7,
        url: "https://chromewebstore.google.com/detail/abc",
      }),
    ).toBe("unsupported");

    const failedInject = await makeDependencies({
      injectRuntime: async () => false,
    });
    expect(await autoRunForTab(failedInject.dependencies, tab)).toBe("failed");

    const failedActivate = await makeDependencies({
      activateTabRuntime: async () => {
        throw new Error("no receiver");
      },
    });
    expect(await autoRunForTab(failedActivate.dependencies, tab)).toBe(
      "failed",
    );
  });
});
