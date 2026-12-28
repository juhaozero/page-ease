import { describe, expect, it } from "vitest";

import {
  translate,
  translateError,
  translateFormat,
  translateResultCode,
} from "./messages";

describe("localized messages", () => {
  it("uses the selected language or the system locale", () => {
    expect(translate("zh-CN", "currentSite", "en-US")).toBe("当前网站");
    expect(translate("system", "currentSite", "zh-CN")).toBe("当前网站");
    expect(translate("system", "currentSite", "en-US")).toBe("Current site");
  });

  it("localizes stable background error codes", () => {
    expect(translateError("zh-CN", "PAGE_ACCESS_DENIED")).toContain("Chrome");
    expect(translateError("en", "STORAGE_ERROR")).toContain("Local settings");
    expect(translateError("en", "INVALID_RULE")).toContain("isn't valid");
    expect(translateError("zh-CN", "RULE_NOT_FOUND")).toBe("找不到这条规则。");
  });

  it("formats placeholders and result codes in both languages", () => {
    expect(translateFormat("en", "importDone", { count: 3 })).toBe(
      "Imported 3 rule(s).",
    );
    expect(translateFormat("zh-CN", "importDone", { count: 3 })).toBe(
      "已导入 3 条规则。",
    );
    expect(translateResultCode("en", "MAX_MATCHES_EXCEEDED")).toBe(
      "Affects too many elements, skipped",
    );
    expect(translateResultCode("zh-CN", "ACTION_CONFLICT")).toBe(
      "与其他规则冲突，已跳过",
    );
    expect(translateResultCode("en", "UNKNOWN_CODE")).toBe("UNKNOWN_CODE");
  });

  it("keeps English and Chinese dictionaries aligned", () => {
    const keys = [
      "pickerTitle",
      "pickerHideOnce",
      "rulesTitle",
      "importValidate",
      "logsTitle",
      "clearAllData",
    ] as const;
    for (const key of keys) {
      expect(translate("en", key).length).toBeGreaterThan(0);
      expect(translate("zh-CN", key).length).toBeGreaterThan(0);
    }
  });
});
