# Generic Interference Detection and Auto Mode

**Status:** Step 1 (detector + Popup candidate list, manual confirmation) and Step 2 (explicit opt-in auto mode with optional host permission, default-on sites with per-site pause, automatic high-confidence blocking-overlay hiding) are implemented.

## Product boundary

The detector identifies page elements that are likely to interfere with reading or interaction. It is intentionally conservative and local-only:

- No network requests and no page content/host upload.
- Detection runs when the page runtime activates: on an explicitly authorized auto-mode page load, opening the Popup, starting the Picker, or refreshing the active page runtime.
- No continuous `MutationObserver` scanning.
- Detection results live only in the current page runtime memory. Only user-facing metadata (`id`, `kind`, `confidence`, coverage ratio, `autoEligible`) is sent to the extension Popup; `selector`, `matchCount`, and `signals` stay in the page runtime and are never shown in the Popup. Candidate results never include page text.
- Step 1 (auto mode off) never hides anything automatically: the user clicks **Hide** on a candidate.
- Step 2 (auto mode on + global enabled + auto repair enabled + site not paused) automatically hides only `confidence: "high"`, `kind: "blocking-overlay"`, `autoEligible: true` candidates using the existing `hide-element` executor with undo entries (source `rules`). Medium-confidence candidates remain suggestions.

## Candidate model

Runtime-only detection candidate (kept in the page runtime):

```ts
interface DetectedCandidate {
  id: "candidate-1" | ...;
  kind: "blocking-overlay" | "floating-component" | "dialog-prompt";
  confidence: "high" | "medium";
  selector: string;
  matchCount: number; // currently always 1 (unique selector required)
  areaRatio: number; // clipped viewport coverage, rounded to 2 decimals
  signals: string[];
  autoEligible: boolean;
  element: Element; // never sent to the extension UI
}
```

Popup summary (what the extension UI receives):

```ts
interface RuntimeCandidateSummary {
  id: "candidate-1" | ...;
  kind: "blocking-overlay" | "floating-component" | "dialog-prompt";
  confidence: "high" | "medium";
  areaRatio: number;
  autoEligible: boolean;
}
```

## Signals (stable internal codes)

Signals are kept in page runtime memory for detection/diagnostics only and must never be rendered as labels in the Popup or other default user-facing UI (see [`UI_GUIDELINES.md`](UI_GUIDELINES.md)).

- `FIXED_POSITION`, `STICKY_POSITION`, `DIALOG_ROLE`, `TOP_LAYER`
- `HIGH_Z_INDEX` (z-index ≥ 100)
- `SCROLL_LOCKED` (html/body overflow hidden/clip)
- `LARGE_VIEWPORT_COVERAGE` (≥ 40% clipped viewport area)
- `MEDIUM_VIEWPORT_COVERAGE` (< 40%, ≥ 5%)
- `SENSITIVE_DESCENDANTS`
- `KEYWORD_HINT` (keywords are only a supporting signal, never enough alone)

## Classification rules

**High confidence / `blocking-overlay` / `autoEligible: true`**

- `position: fixed`
- clipped viewport coverage ≥ 40%
- elevated: top-layer (`dialog[open]`, `[aria-modal="true"]`), `z-index ≥ 100`, or page scroll locked
- no sensitive descendants: forms, inputs, textarea/select/option, editable areas/editors, payment areas, security notices, navigation
- does not contain or equal `main`, `article`, or `[role="main"]`
- page text under the candidate ≤ 400 characters (prevents hiding app shells/content pages)
- ordinary buttons/links are allowed

**Medium confidence (suggestion only, `autoEligible: false`)**

- fixed/sticky/dialog-like elements with clipped coverage ≥ 5% (dialog-like elements are always included)
- Contain sensitive descendants (e.g. login prompt), or are non-blocking floating bars/components
- Kind is `dialog-prompt` when dialog-like or containing sensitive descendants; otherwise `floating-component`

**Skipped**

- protected targets (`html`/`body`, navigation, forms/controls, editable/editors, payment, security notices, extension UI)
- main content wrappers (`main`, `article`, `[role="main"]` inside or on candidate)
- hidden/collapsed/transparent elements, elements already hidden by PageEase, tiny fixed elements
- elements without a unique stable selector or whose selector no longer matches exactly that element

**Limits**

- At most 4,000 elements scanned per run; scan stops with `truncated: true`.
- At most 10 candidates returned; nested candidates are deduplicated by keeping the outer candidate.
- Candidates are sorted: high confidence first, then larger coverage, then selector lexicographic order; ids are assigned `candidate-N`.

## Locating a suggestion on the page

- Popup candidate cards do not show selectors, DOM paths, or signal tags. They describe the item in plain language and let users see its position directly on the webpage.
- Pointing at a card or focusing it sends `HIGHLIGHT_PAGE_CANDIDATE { candidateId }` through Background to the page runtime; `{ candidateId: null }` clears the highlight when leaving the card or closing the Popup.
- Runtime re-checks that the candidate still exists, is connected, and still matches its selector uniquely; stale candidates return `not-found`.
- Runtime draws an isolated Shadow DOM overlay (`data-pageease-ui="candidate-highlight"`) around the target without modifying the page, scrolls off-screen targets into view, and follows scroll/resize changes. The highlight is cleared on card leave, refresh, hide, picker start, or Popup close, with a safety timeout.
- The highlight overlay is extension UI and is excluded from detection.

## Applying a suggestion

- Popup sends `APPLY_PAGE_CANDIDATE { candidateId }` through Background to the page runtime.
- Runtime re-checks that the candidate still exists, is still connected, still matches its selector uniquely, and is not protected.
- Applies the existing `hide-element` executor (`maxMatches: 1`, undo source `manual`) and records an Undo entry.
- Re-runs detection so the Popup list is refreshed.
- Stale/missing candidates return `skipped` with `CANDIDATE_STALE` / `CANDIDATE_NOT_FOUND` without modifying the page.

## Step 2 auto mode (implemented)

- The popup shows a prominent **Enable auto mode** prompt when auto mode is off. Turning it on calls `browser.permissions.request` for `http://*/*` and `https://*/*` (declared in `optional_host_permissions`, never required) directly from the user click in the popup. If permission is denied, auto mode stays off. Turning it off from the popup calls `browser.permissions.remove` and sets `autoModeEnabled: false`. The Options General tab shows the current status and points users to the popup.
- On grant, the extension updates settings to `autoModeEnabled: true`, `enabled: true`, and `autoRepairEnabled: true`. `manualRulesEnabled` remains its own switch (saved manual rules still require it).
- Turning auto mode off from the popup calls `browser.permissions.remove` for the optional origins and sets `autoModeEnabled: false`.
- If the user revokes the host permission from browser settings, `permissions.onRemoved` turns `autoModeEnabled` off.
- Background listens to `tabs.onUpdated` (`status: "complete"`): for `http(s)` pages with auto mode on, master enabled, host permission granted, and the site not paused, it injects the unlisted runtime and sends `PAGE_RUNTIME_ACTIVATE`. Enabling auto mode also syncs currently open `http(s)` tabs.
- Site preference semantics: `SitePreferences.configured` is derived from storage presence (not persisted). With auto mode off, sites remain opt-in (`enabled` default false). With auto mode on, unconfigured sites inherit enabled; a saved per-site preference (including `enabled: false` from pausing in the Popup) wins. Unconfigured sites default all feature switches (`restoreSelection`, `restoreCopy`, `restoreContextMenu`, `cleanupOverlays`) to on; explicitly stored feature values are preserved. Popup shows the effective toggle and a note in auto mode.
- Auto hide condition: `runtimeEnabled && autoModeEnabled && autoRepairEnabled`; only high-confidence blocking overlays are hidden. Auto-hidden actions are recorded in the summary results as `detector-candidate-N`, appear in optional execution logs (no `ruleId`), can be undone with `Undo last action`, and are reverted when the site is paused or rules refresh.
- Storage schema is now version 3 (`autoModeEnabled` added to settings); older stored settings migrate automatically with the new field defaulting to `false` and existing rule/site/log data preserved.
- Verified-built-in site rules remain separate; remote rule updates remain pending integrity/source policy.
