import { describe, expect, it } from "vitest";

import {
  DEFAULT_SETTINGS,
  DEFAULT_SITE_FEATURES,
  isSiteEnabled,
  parseSettings,
  validateSettingsPatch,
} from "./settings";

describe("settings schema", () => {
  it("provides conservative defaults including local log opt-in", () => {
    expect(DEFAULT_SETTINGS).toEqual({
      enabled: false,
      autoModeEnabled: false,
      autoRepairEnabled: false,
      manualRulesEnabled: false,
      executionLogsEnabled: false,
      language: "system",
    });
  });

  it("defaults all per-site feature switches to on", () => {
    expect(DEFAULT_SITE_FEATURES).toEqual({
      restoreSelection: true,
      restoreCopy: true,
      restoreContextMenu: true,
      cleanupOverlays: true,
    });
  });

  it("fills missing or malformed fields from defaults", () => {
    expect(
      parseSettings({
        enabled: true,
        autoRepairEnabled: "yes",
        manualRulesEnabled: true,
        language: "fr",
      }),
    ).toEqual({
      ...DEFAULT_SETTINGS,
      enabled: true,
      manualRulesEnabled: true,
    });
    expect(parseSettings(null)).toBeNull();
    expect(parseSettings([])).toBeNull();
  });

  it("validates settings patches without accepting unknown fields", () => {
    expect(validateSettingsPatch({ executionLogsEnabled: true })).toEqual({
      executionLogsEnabled: true,
    });
    expect(validateSettingsPatch({ autoModeEnabled: true })).toEqual({
      autoModeEnabled: true,
    });
    expect(validateSettingsPatch({})).toBeNull();
    expect(validateSettingsPatch({ executionLogsEnabled: "yes" })).toBeNull();
    expect(validateSettingsPatch({ autoModeEnabled: "yes" })).toBeNull();
    expect(validateSettingsPatch({ unknown: true })).toBeNull();
    expect(validateSettingsPatch(null)).toBeNull();
  });

  it("treats unconfigured sites as enabled only in auto mode", () => {
    const unconfigured = { enabled: false, configured: false };
    const paused = { enabled: false, configured: true };
    const explicitlyEnabled = { enabled: true, configured: true };

    expect(isSiteEnabled({ autoModeEnabled: false }, unconfigured)).toBe(false);
    expect(isSiteEnabled({ autoModeEnabled: false }, explicitlyEnabled)).toBe(
      true,
    );
    expect(isSiteEnabled({ autoModeEnabled: true }, unconfigured)).toBe(true);
    expect(isSiteEnabled({ autoModeEnabled: true }, paused)).toBe(false);
    expect(isSiteEnabled({ autoModeEnabled: true }, explicitlyEnabled)).toBe(
      true,
    );
  });
});
