# Firefox Compatibility Assessment

**Status:** Not officially supported for MVP 1.0. Chrome and Microsoft Edge (Chromium, Manifest V3) are the target browsers.

## Current findings

- `pnpm exec wxt build --browser firefox` succeeds and writes `.output/firefox-mv3/` (Manifest V3, background `scripts` instead of service worker). WXT warns that a Firefox extension ID and `browser_specific_settings.gecko.data_collection_permissions` are required for new AMO submissions; neither is configured.
- `manifest.optional_host_permissions` (`http://*/*`, `https://*/*`) is used for the explicit auto-mode opt-in (`browser.permissions.request` from an Options click); Firefox optional host permission prompt behavior and auto-mode injection have not been verified. No interactive Firefox load, popup activation, `activeTab` injection, picker, or executor smoke test has been performed in a Firefox browser.
- PageEase uses standard WebExtension APIs wrapped through `wxt/browser`: `storage.local`, `runtime` messaging, `tabs.query`, `tabs.sendMessage`, `scripting.executeScript`, and `action`.
- The runtime is injected only via `scripting.executeScript` on user activation (`activeTab` + `scripting`). Firefox supports `browser.scripting` in recent versions, but permission prompts and `activeTab` behavior differ.
- The background is a service worker (`manifestVersion: 3` in `wxt.config.ts`). Firefox's MV3 background handling and event-page lifecycle differ, and `pnpm build` currently targets Chrome MV3 only.
- `activeTab` plus programmatic script injection on opening the popup has not been verified in Firefox. Opening the popup may not grant the same access as a Chrome toolbar action.
- UI uses Vue 3/Tailwind CSS in extension pages; no Chromium-only DOM APIs are used in extension pages. Content-page styling uses Shadow DOM and standard DOM APIs.
- `restore-selection` writes `-webkit-user-select` and `user-select`; Firefox only needs `user-select`, so the extra property is ignored harmlessly.
- `restore-scroll`, `restore-copy`, and `restore-context-menu` rely on standard DOM events/styles and should be portable, but are untested in Firefox.

## Not claimed

- No published Firefox package, AMO listing, or cross-browser store support.
- No guarantee that `wxt build -b firefox` output passes review or works identically.
- Private-browsing / enterprise policy behavior is untested.

## To evaluate Firefox later

1. Add a dedicated Firefox build configuration and inspect the generated manifest.
2. Verify popup-triggered injection and permission behavior.
3. Run DOM fixture and manual tests for all action executors and the picker.
4. Update PRIVACY.md and permission justifications for any manifest differences.
