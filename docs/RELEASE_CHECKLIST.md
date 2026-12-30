# Release Checklist

Use this checklist before tagging or publishing a PageEase release.

## Automated gates

- [ ] `pnpm install --frozen-lockfile`
- [ ] `pnpm lint`
- [ ] `pnpm format:check`
- [ ] `pnpm typecheck`
- [ ] `pnpm test`
- [ ] `pnpm build`
- [ ] `pnpm check:manifest`

## Publishing a release

- [ ] Update the version in `package.json` and merge the change to `main`.
- [ ] Create and push a `v*` tag matching that version, for example `git tag v0.1.0 && git push origin v0.1.0`.
- [ ] Confirm the `Release` GitHub Actions workflow passes and publishes `pageease-chrome-mv3-<version>.zip` (with `manifest.json` at the archive root) plus its `.sha256` checksum as GitHub Release assets.
- [ ] To reproduce the archive locally, run `pnpm zip` and use `.output/pageease-chrome-mv3-<version>.zip`.

## Permission and privacy review

- [ ] `.output/chrome-mv3/manifest.json` declares required permissions only `storage`, `activeTab`, and `scripting`.
- [ ] `optional_host_permissions` contains exactly `http://*/*` and `https://*/*` (for explicit auto-mode opt-in only).
- [ ] No `host_permissions`, `optional_permissions`, `content_scripts`, or `<all_urls>`.
- [ ] Auto mode requests the optional origins only from an explicit user click, removes them when disabled, and honors per-site pause.
- [ ] Revoking host permission in browser settings turns auto mode off.
- [ ] No remote requests or remote script loading were added; `eval` / `new Function` are absent.
- [ ] No page content, input values, clipboard data, screenshots, or full URLs are logged or stored.
- [ ] `PRIVACY.md` and permission descriptions match actual behavior.
- [ ] Execution logs remain off by default and are bounded/clearable.

## Browser verification (manual where automated tooling is not present)

- [ ] Load `.output/chrome-mv3/` as an unpacked extension in current stable Chrome.
- [ ] Enable auto mode from the popup top card, accept the optional host permission prompt, and verify open/refreshed `http(s)` pages auto-inject and apply rules.
- [ ] Verify high-confidence blocking overlays auto-hide and can be undone; medium-confidence candidates remain suggestions.
- [ ] Pause a site in the Popup in auto mode and verify auto-inject/rules stop and rule-applied changes are restored.
- [ ] Disable auto mode and verify the optional host permission is removed; verify revoking it from browser settings turns auto mode off.
- [ ] Load `.output/chrome-mv3/` as an unpacked extension in current stable Microsoft Edge.
- [ ] Open the popup on a normal `http(s)` page; verify site status, rule summary, and that opening the popup applies saved rules.
- [ ] Open the popup on `chrome://extensions/` and an extension-gallery page; verify an explanatory unsupported-page message appears without injection.
- [ ] Start the picker, press Escape, and verify highlight/panel/listeners are removed.
- [ ] Select a normal element, preview details, Hide once, and Undo from the toast.
- [ ] Select a protected element (form/input/button/editor/payment/security/nav) and verify saving/hiding is blocked.
- [ ] Save a site rule, enable the required switches, reload the page, open the popup, and verify the rule applies.
- [ ] Disable the site or manual-rule switch and verify applied rule changes are restored on refresh.
- [ ] Import invalid JSON, unknown actions, and a newer `schemaVersion`; verify nothing is imported and existing rules remain.
- [ ] Export rules, clear data/delete rules, re-import the export, and verify rules return.
- [ ] Enable logs, run a rule, verify logs contain only safe fields, then clear logs.
- [ ] Verify English and Simplified Chinese render without missing keys.

## Recorded verification in this repository snapshot

- All automated gates above were run locally and passed (165 Vitest tests across 18 files).
- Chrome 159 branded build loaded the production unpacked extension in `--headless=new` through the CDP `Extensions.loadUnpacked` command (Chrome branded builds no longer honor `--load-extension`): the options page rendered, reported the manifest's optional host permissions, and clicking the Auto mode checkbox invoked `chrome.permissions.request` (the request remained pending awaiting the browser prompt, as headless mode has no interactive prompt UI).
- Manual interactive Chrome/Edge walkthrough, accepting the real browser permission prompt, Edge load, and Firefox runtime verification have not been performed in this environment. Firefox build output was generated successfully with WXT warnings noted in `docs/FIREFOX_COMPATIBILITY.md`.
