# Contributing to PageEase

Thanks for helping improve PageEase. This project is privacy-first and security-conscious: contributions must preserve the minimal permission model, local-only data flow, and declarative nature of rules.

## Before you start

1. Install Node.js `24.16.0` and pnpm `11.22.0`.
2. Run `pnpm install`.
3. Read `docs/PRD.md`, `docs/ARCHITECTURE.md`, `docs/RULES.md`, `docs/DEVELOPMENT_PLAN.md`, and `docs/UI_GUIDELINES.md` for the behavior, safety boundaries, and user-facing UX rules.
4. For site-specific rules, also read `docs/RULE_CONTRIBUTING.md`.

## Development workflow

```sh
pnpm dev
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
pnpm check:manifest
```

- Keep core matching/planning/schema logic free of browser APIs.
- UI components must not call `chrome.storage` directly; use the message/client/repository layers.
- Validate all external data at runtime (Zod schemas for rules and explicit validators for messages/storage).
- Never add `eval`, `new Function`, remote script loading, `innerHTML` with untrusted page data, or clipboard reads.
- Do not add required host permissions, `<all_urls>`, `cookies`, `history`, or `webRequest` without an explicit product decision and documentation update. Optional `http://*/*` / `https://*/*` host permissions are allowed only for the explicit auto-mode opt-in flow, must stay in `optional_host_permissions`, and must be removable from the UI.
- Single-rule and single-action failures must remain isolated and diagnosable.
- Follow `docs/UI_GUIDELINES.md` for all user-facing copy and interactions: write for end users, keep CSS selectors, DOM paths, class/tag names, and internal signal codes out of default UI, and highlight/locate page elements in the page instead of describing them with technical labels.
- Add or update unit tests for behavior changes. DOM behavior belongs in jsdom fixture tests.

## Pull requests

- Keep pull requests focused and describe the user-facing effect, tests run, and any permission or privacy impact.
- Update documentation when behavior, schemas, storage layout, or permissions change.
- Do not weaken or skip tests to make a change pass.
- By contributing, you agree that your contributions are licensed under the MIT License.

## Reporting bugs and requesting features

Use the GitHub issue templates. For security vulnerabilities, do **not** open a public issue; follow `SECURITY.md` instead.

## Code of Conduct

All participants are expected to follow `CODE_OF_CONDUCT.md`.
