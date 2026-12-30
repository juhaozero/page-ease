import { browser } from "wxt/browser";

import {
  createPageRuntimeController,
  type PageRuntimeController,
} from "../src/runtime/controller/page-runtime-controller";
import { createStorageRepository } from "../src/platform/storage/storage-repository";
import type { LocalStorageArea } from "../src/platform/storage/storage-area";
import {
  isRuntimeRequest,
  type RuntimeResponse,
} from "../src/shared/messages/runtime-messages";

const RUNTIME_GLOBAL_KEY = "__pageeaseRuntimeController";

type RuntimeGlobal = typeof globalThis & {
  [RUNTIME_GLOBAL_KEY]?: PageRuntimeController;
};

export default defineUnlistedScript(() => {
  const runtimeGlobal = globalThis as RuntimeGlobal;
  if (runtimeGlobal[RUNTIME_GLOBAL_KEY]) {
    return "pageease-runtime-ready";
  }

  const storageArea: LocalStorageArea = {
    get: (keys) => browser.storage.local.get(keys),
    set: (items) => browser.storage.local.set(items),
  };
  const repository = createStorageRepository(storageArea);
  const controller = createPageRuntimeController({
    document,
    repository,
  });
  runtimeGlobal[RUNTIME_GLOBAL_KEY] = controller;

  browser.runtime.onMessage.addListener((message, sender) => {
    if (sender.id !== browser.runtime.id) return undefined;
    return handleRuntimeMessage(controller, message);
  });

  return "pageease-runtime-ready";
});

async function handleRuntimeMessage(
  controller: PageRuntimeController,
  message: unknown,
): Promise<RuntimeResponse<unknown> | undefined> {
  if (!isRuntimeRequest(message)) {
    if (
      isRecord(message) &&
      typeof message.type === "string" &&
      message.type.startsWith("PAGE_RUNTIME_")
    ) {
      return { ok: false, error: { code: "INVALID_RUNTIME_REQUEST" } };
    }
    return undefined;
  }

  try {
    switch (message.type) {
      case "PAGE_RUNTIME_ACTIVATE":
        return { ok: true, data: await controller.activate() };
      case "PAGE_RUNTIME_REFRESH":
        return { ok: true, data: await controller.refresh() };
      case "PAGE_RUNTIME_START_PICKER":
        return { ok: true, data: await controller.startPicker() };
      case "PAGE_RUNTIME_STOP_PICKER":
        return { ok: true, data: controller.stopPicker() };
      case "PAGE_RUNTIME_UNDO_LAST":
        return { ok: true, data: controller.undoLast() };
      case "PAGE_RUNTIME_GET_SUMMARY":
        return { ok: true, data: controller.getSummary() };
      case "PAGE_RUNTIME_APPLY_CANDIDATE":
        return {
          ok: true,
          data: controller.applyCandidate(message.candidateId),
        };
      case "PAGE_RUNTIME_HIGHLIGHT_CANDIDATE":
        return {
          ok: true,
          data: controller.highlightCandidate(
            message.candidateId,
            message.persistent === true,
          ),
        };
    }
  } catch {
    return {
      ok: false,
      error: {
        code:
          message.type === "PAGE_RUNTIME_START_PICKER"
            ? "PICKER_START_FAILED"
            : "RUNTIME_ERROR",
      },
    };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
