# PageEase Privacy Notice

PageEase is designed to work locally and collect no data.

## Data stored locally

The extension uses `chrome.storage.local` for:

- Settings (global enable, auto mode, automatic repairs, manual rules, optional execution logs, language)
- Per-site switches and site feature preferences (keyed by normalized hostname)
- User-created or imported rules (`UserRuleRecord`, keyed by rule id)
- Built-in rule enable overrides
- Optional execution logs containing timestamp, hostname, rule id, action id, status, and stable result code

Execution logs are **off by default**. When enabled, at most 100 entries are kept locally and can be cleared at any time from Settings. Logs never contain page content, DOM snapshots, user input, clipboard data, screenshots, full URLs with queries, or credentials.

## Data never collected or uploaded

PageEase does not collect or transmit:

- Browsing history
- Page text, DOM, or screenshots
- Inputs or passwords
- Clipboard contents
- Cookies or authentication tokens
- Telemetry or analytics
- User accounts (there is no account system)

There are no remote network requests in the extension. Remote rule source updates are not implemented; the update check is intentionally disabled until a verified source and integrity policy is decided.

## Permissions

- `storage`: save settings, site preferences, local rules, rule overrides, and optional execution logs.
- `activeTab`: access the current page only after you interact with the extension when auto mode is off.
- `scripting`: inject the unlisted page runtime into the active supported page after your action, or into `http(s)` pages on load when auto mode is enabled.
- `optional_host_permissions` (`http://*/*`, `https://*/*`): declared as optional and **not granted by default**. Requested only when you explicitly click to enable **Auto mode (run on all websites)**. Once granted, PageEase automatically injects its local runtime on `http(s)` pages you visit, applies saved rules, and auto-hides only high-confidence blocking overlays (with undo and per-site pause). Disabling auto mode removes this optional permission; you can also revoke it in the browser's extension settings.

There are no required host permissions (`host_permissions` / `<all_urls>`), no `cookies`, `history`, `webRequest`, or remote code permissions. Browser internal pages and extension galleries are excluded from auto mode.

## Clipboard and page interaction

`restore-copy` does not read, log, or modify clipboard data; it only prevents site handlers from blocking normal copy events on non-protected page content. `restore-selection`, `restore-context-menu`, and `restore-scroll` only adjust page styles/listeners within the declared action scope and are reversible in memory.

## Data deletion

Settings provides **Clear all local data**, which removes settings, site switches, user rules, overrides, and execution logs. Uninstalling the extension also removes its local storage.

## Changes

If data practices ever change, this notice and the extension permissions will be updated before release. Telemetry or remote services would require explicit opt-in and a separate product decision.
