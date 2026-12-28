import { browser } from "wxt/browser";

import type {
  ExtensionErrorCode,
  ExtensionRequest,
  ExtensionResponse,
  ExtensionResponseData,
} from "../../shared/messages/extension-messages";
import { isRecord } from "../../shared/settings/settings";

export async function sendExtensionRequest<K extends ExtensionRequest["type"]>(
  request: Extract<ExtensionRequest, { type: K }>,
): Promise<ExtensionResponse<ExtensionResponseData[K]>> {
  let response: unknown;
  try {
    response = await browser.runtime.sendMessage(request);
  } catch {
    return { ok: false, error: { code: "BACKGROUND_UNAVAILABLE" } };
  }

  if (!isRecord(response) || typeof response.ok !== "boolean") {
    return { ok: false, error: { code: "INVALID_REQUEST" } };
  }
  if (response.ok && "data" in response) {
    return {
      ok: true,
      data: response.data as ExtensionResponseData[K],
    };
  }

  if (isRecord(response.error) && isExtensionErrorCode(response.error.code)) {
    return { ok: false, error: { code: response.error.code } };
  }
  return { ok: false, error: { code: "INVALID_REQUEST" } };
}

export function openExtensionOptions(): Promise<void> {
  return browser.runtime.openOptionsPage();
}

function isExtensionErrorCode(value: unknown): value is ExtensionErrorCode {
  return (
    value === "INVALID_REQUEST" ||
    value === "UNAUTHORIZED_SENDER" ||
    value === "NO_ACTIVE_TAB" ||
    value === "TAB_QUERY_FAILED" ||
    value === "UNSUPPORTED_PAGE" ||
    value === "PAGE_ACCESS_DENIED" ||
    value === "INJECTION_FAILED" ||
    value === "BACKGROUND_UNAVAILABLE" ||
    value === "STORAGE_ERROR" ||
    value === "UNSUPPORTED_STORAGE_VERSION" ||
    value === "INVALID_RULE" ||
    value === "RULE_NOT_FOUND" ||
    value === "RULE_ID_CONFLICT" ||
    value === "PAGE_RUNTIME_UNAVAILABLE"
  );
}
