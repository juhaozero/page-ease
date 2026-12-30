import { browser } from "wxt/browser";

import { builtinRules } from "../rules/builtin";
import {
  autoRunForTab,
  type AutoRunDependencies,
} from "../src/platform/browser/auto-run";
import { containsAutoRunPermission } from "../src/platform/browser/auto-run-permissions";
import { createExtensionService } from "../src/platform/browser/extension-service";
import {
  createStorageRepository,
  type LocalStorageArea,
} from "../src/platform/storage/storage-repository";

const storageArea: LocalStorageArea = {
  get: (keys) => browser.storage.local.get(keys),
  set: (items) => browser.storage.local.set(items),
};

const repository = createStorageRepository(storageArea);

async function injectRuntime(tabId: number): Promise<boolean> {
  const results = await browser.scripting.executeScript({
    target: { tabId },
    files: ["/page-runtime.js"],
  });
  return results.some((result) => result.result === "pageease-runtime-ready");
}

const autoRunDependencies: AutoRunDependencies = {
  repository,
  hasAutoRunPermission: containsAutoRunPermission,
  injectRuntime,
  async activateTabRuntime(tabId) {
    await browser.tabs.sendMessage(tabId, { type: "PAGE_RUNTIME_ACTIVATE" });
  },
};

async function syncAutoModeTabs(): Promise<void> {
  try {
    const tabs = await browser.tabs.query({
      url: ["http://*/*", "https://*/*"],
    });
    await Promise.all(
      tabs.map((tab) =>
        autoRunForTab(autoRunDependencies, { id: tab.id, url: tab.url }),
      ),
    );
  } catch {
    // Host permission or tab access can change; future navigations retry.
  }
}

const handleMessage = createExtensionService({
  extensionId: browser.runtime.id,
  extensionVersion: browser.runtime.getManifest().version,
  builtinRules,
  repository,
  async queryActiveTab() {
    const [tab] = await browser.tabs.query({
      active: true,
      currentWindow: true,
    });
    return tab ? { id: tab.id, url: tab.url } : undefined;
  },
  injectRuntime,
  async sendToTab(tabId, request) {
    return browser.tabs.sendMessage(tabId, request);
  },
  syncAutoModeTabs,
});

export default defineBackground(() => {
  browser.runtime.onMessage.addListener((message, sender) =>
    handleMessage(message, sender),
  );

  browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status !== "complete") return;
    void autoRunForTab(autoRunDependencies, { id: tabId, url: tab.url });
  });

  browser.permissions.onRemoved.addListener(() => {
    void (async () => {
      try {
        if (await containsAutoRunPermission()) return;
        await repository.updateSettings({ autoModeEnabled: false });
        const tabs = await browser.tabs.query({ currentWindow: true });
        await Promise.all(
          tabs.map(async (tab) => {
            if (typeof tab.id !== "number") return;
            try {
              await browser.tabs.sendMessage(tab.id, {
                type: "PAGE_RUNTIME_REFRESH",
              });
            } catch {
              // Tabs without the runtime injected need no refresh.
            }
          }),
        );
      } catch {
        // Storage failures are surfaced on the next settings read.
      }
    })();
  });
});
