# Security Policy

PageEase handles browser page access, declarative rules, and local settings. We take security and privacy reports seriously.

## Reporting a vulnerability

Do **not** open a public GitHub issue for security vulnerabilities. Use GitHub's private vulnerability reporting for this repository (Security → Report a vulnerability). If that is unavailable, contact the maintainers privately through the repository's listed maintainer channels.

Please include:

- Affected version or commit
- Browser and version
- Reproduction steps or a minimal proof of concept
- Potential impact (for example: rule injection, permission bypass, data exposure, extension UI spoofing)
- Whether you believe the issue is already exploited

Please avoid including real user data, page content, or credentials in reports.

## Scope

In scope includes:

- Rule validation bypasses or unsafe rule execution
- Protected-target or picker bypasses that allow hiding sensitive controls
- Message sender validation or runtime injection issues
- Unauthorized storage access or data leakage
- Permission or manifest inconsistencies

Out of scope includes issues that require a malicious browser profile, already-compromised extension package, or behavior that is explicitly documented as a non-goal (for example bypassing paywalls or authentication).

## Safe harbor

We will not pursue legal action against researchers who act in good faith, avoid privacy violations and service disruption, and give us reasonable time to fix the issue before public disclosure.

## What to expect

We will acknowledge receipt, investigate, and coordinate a fix and disclosure timeline with you. Once fixed, we may credit reporters who wish to be named.
