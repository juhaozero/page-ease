# PageEase

PageEase is a privacy-first, open-source browser extension that makes web pages easier to read and use. It combines a conservative declarative rule engine, a manual element picker, and a local-only rule manager. It is not an ad blocker, paywall bypass, or content scraper.

## Features

- **Declarative rules:** Zod-validated schemaVersion 1 rules with exact host matching, explicit subdomain matching, restricted path globs, deterministic priority ordering, and conflict diagnostics.
- **Phase 3 executors:** `hide-element` (default), `restore-selection`, `restore-copy`, `restore-context-menu`, `restore-scroll`, and a guarded `remove-element` implementation that stays disabled for automatic runs in the MVP. Actions are reversible through an in-memory undo manager.
- **Manual element picker (Phase 4):** hover highlighting, click-to-preview target details and match counts, protected target checks, Hide once (with Undo), and Save as site rule. Selectors use stable ids, data attributes, semantic attributes, stable classes, or a bounded structural path.
- **Rule manager (Phase 5):** search, site filtering, source filtering, enable/disable, JSON editing, confirmed deletion, built-in default reset, JSON import/export with validation and risk warnings, schema migration reporting, optional local execution logs, and local data clearing.
- **Conservative interference detection (Step 1):** on Popup activation, a local DOM analyzer surfaces likely blocking overlays, floating components, and dialog prompts with confidence, coverage, and explanation signals. The user confirms each hide. See [docs/DETECTION.md](docs/DETECTION.md).
- **Opt-in auto mode (Step 2):** the popup shows a prominent **Enable auto mode** prompt. Clicking it asks for optional `http://*/*` and `https://*/*` host permission; once granted, `http(s)` pages auto-inject the runtime, unconfigured sites run by default (pausable per site in the popup), and only high-confidence blocking overlays are auto-hidden (undoable). Medium-confidence findings remain suggestions. Turning it off in the popup removes the optional permission. See [docs/DETECTION.md](docs/DETECTION.md).
- **Localization (Phase 6):** English and Simplified Chinese UI.

## Privacy and permissions

- All settings, site preferences, user rules, rule overrides, and optional execution logs are stored in `chrome.storage.local`.
- Logs contain only rule ids, action ids, status codes, and hostnames. They never contain page content, DOM snapshots, user input, clipboard data, or screenshots. Logging is off by default and can be cleared at any time.
- No account, telemetry, or remote code execution is used. No data is uploaded.
- Required permissions are only `storage`, `activeTab`, and `scripting`. Optional `optional_host_permissions` (`http://*/*`, `https://*/*`) are requested only when you explicitly enable Auto mode, and are removed when you disable it or can be revoked from browser settings. There is no required host permission or `<all_urls>`, and no `cookies`, `history`, or `webRequest`.
- Without auto mode, the page runtime is injected only after you click the extension on a page. With auto mode enabled, it is injected into `http(s)` pages on load unless you pause the site in the Popup.
- Pages such as `chrome://`, `edge://`, and extension galleries are excluded. See [PRIVACY.md](PRIVACY.md) for details.

## Requirements

- Node.js `24.16.0`
- pnpm `11.22.0`
- Chrome or Microsoft Edge for manual loading

## Development

```sh
pnpm install
pnpm dev
```

`pnpm dev` starts the WXT development build. To create a production build:

```sh
pnpm build
```

The Chrome MV3 build is written to `.output/chrome-mv3/`. Load that directory as an unpacked extension from `chrome://extensions` (enable Developer mode) or `edge://extensions`. For Firefox compatibility notes, see [docs/FIREFOX_COMPATIBILITY.md](docs/FIREFOX_COMPATIBILITY.md); Firefox is not currently an officially supported target.

## Quality checks

```sh
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
pnpm check:manifest
```

`pnpm check:manifest` verifies that the production manifest keeps the minimal required permission set and that optional host permissions are limited to `http://*/*` and `https://*/*`.

## Usage

1. Open the popup on a web page.
2. Toggle **Enable PageEase on this site** and the desired site features.
3. In Settings, enable **Enable PageEase** and either **Automatic repairs** (for built-in rules and high-confidence auto cleanup) or **Enable manual rules** (for saved user rules). To run automatically on every site without opening the Popup first, open the **popup** and click **Enable auto mode**, then accept the browser permission prompt; sites then run by default and can be paused from the Popup.
4. On any page, use **Select page element** in the popup, or review the **Detected interference** list and click **Hide** on a candidate. In auto mode, high-confidence blocking overlays are hidden automatically and can be undone; medium-confidence candidates still require confirmation.
5. Use **Undo last action**, or the Undo button in the picker toast, to restore the latest modification.
6. Open **Settings** to manage rules, import/export JSON, inspect diagnostics, review versions, toggle/clear execution logs, or clear all local data.

Saved manual rules match the current host across all paths and are gated by the global enable switch, the effective site switch, and **Enable manual rules**. Suspending a site or disabling the relevant switch restores rule-applied page changes when the popup or auto mode refreshes the runtime.

## Project structure

- `entrypoints/` — background service worker, popup, options, and unlisted page runtime
- `src/core/` — host/path matcher, planner, picker state machine
- `src/rules/` — schema, migrations, registry, import/export transfer helpers
- `src/runtime/` — DOM executors, undo manager, picker, page runtime controller
- `src/platform/` — browser service messaging and storage repository
- `src/shared/` — settings, i18n, message contracts, diagnostics types
- `rules/builtin/` — validated built-in rule list (intentionally empty until rules are verified)
- `docs/` — PRD, architecture, rules spec, development plan, rule contribution guide, Firefox assessment

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/RULE_CONTRIBUTING.md](docs/RULE_CONTRIBUTING.md) (for rule contributions) before opening a pull request. Security reports should follow [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © PageEase Contributors
