# Rule Contribution Guide

PageEase rules are declarative JSON data, never code. A rule describes a narrow page-repair case for a specific site. Rules are validated with the Zod schema in `src/rules/schema/rule-schema.ts`.

## Ground rules

- Use `schemaVersion: 1` and include `license: "MIT"` for external contributions.
- Target a specific hostname. Do not use `includeSubdomains: true` unless the behavior is verified for subdomains.
- Prefer `hide-element`. `remove-element` is not accepted for community/user rules in the MVP.
- Keep `riskLevel` accurate; setting `low` never bypasses runtime safety checks.
- Do not target `html`, `body`, forms, buttons, inputs, editable areas, payment regions, security notices, navigation, or extension UI.
- Do not use whole-page selectors such as `*`, `html`, `body`, `:root`, or combinations of them.
- Keep `maxMatches` small (the default is 20; hard limit 100) and always specify it when the selector could match multiple elements.
- Selectors should be valid CSS selectors verified on a fixture. Avoid relying solely on generated hash classes or dynamic ids.

## Template

Copy `rules/templates/site-rule.template.json` into a PR and fill it with verified values.

```json
{
  "schemaVersion": 1,
  "id": "example-site-cleanup",
  "name": "Example Site Cleanup",
  "description": "Explain exactly what the rule hides and why.",
  "version": "1.0.0",
  "author": "Your Name or Handle",
  "license": "MIT",
  "matches": [
    {
      "host": "example.com",
      "includeSubdomains": false,
      "paths": ["/articles/*"]
    }
  ],
  "enabledByDefault": false,
  "riskLevel": "low",
  "priority": 0,
  "actions": [
    {
      "id": "hide-known-overlay",
      "type": "hide-element",
      "selector": ".known-overlay",
      "enabled": true,
      "maxMatches": 1
    }
  ]
}
```

## Review checklist

Before opening a PR:

1. Confirm the target page and selector on a minimal DOM fixture or manual test.
2. Describe the page behavior the rule changes and any protected content nearby.
3. Include a risk note in the PR description (why the target is safe, what happens if the site changes).
4. Validate the rule via PageEase Settings → Import rules, or with the test suite.
5. Confirm the rule has no code, network, clipboard, form, or payment-related behavior.
6. List the rule license as MIT.

## What happens after submission

Maintainers review rules for scope, selector stability, protected targets, and risk. Built-in production rules remain empty until verified rules pass review. A future remote rule source and integrity policy is still pending; no rule is fetched remotely today.

## Reject reasons

Rules are rejected if they contain unknown actions/fields, unsupported schema versions, overly broad selectors, dangerous targets, dynamic-only selectors, missing license/author information for external contributions, or attempt to bypass authentication, paywalls, or access controls.
