## Summary

Describe what changed and why.

## Type of change

- [ ] Bug fix
- [ ] Feature
- [ ] Site rule / rule format
- [ ] Documentation / packaging
- [ ] Refactor / tests

## Verification

- [ ] `pnpm lint`
- [ ] `pnpm format:check`
- [ ] `pnpm typecheck`
- [ ] `pnpm test`
- [ ] `pnpm build`
- [ ] `pnpm check:manifest`

## Safety and privacy checklist

- [ ] No new required host permissions, `<all_urls>`, `cookies`, `history`, or `webRequest`. Optional `http://*/*` / `https://*/*` stay in `optional_host_permissions` and are requested only from an explicit user action.
- [ ] No remote code execution (`eval`, `new Function`, remote scripts).
- [ ] No page content, DOM snapshots, input values, clipboard data, or secrets logged or uploaded.
- [ ] External data validated at runtime; single-rule/action failures remain isolated.
- [ ] Documentation updated for behavior/schema/permission/storage changes.
- [ ] Tests added or updated; no tests weakened or skipped.
