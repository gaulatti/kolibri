# Security policy

## Supported versions

Kolibri has no released versions. Only the `main` branch is supported; security
fixes land there and are not backported.

## Reporting a vulnerability

Please report suspected vulnerabilities privately. Do not open a public issue,
pull request or discussion that describes an unfixed problem.

- Use GitHub's private vulnerability reporting for this repository (the
  **Security** tab, **Report a vulnerability**).
- If that route is not available to you, contact the repository owner through
  GitHub without public detail, and ask for a private channel.

Include, where you can:

- the affected component (backend API, frontend, infrastructure, MCP endpoint,
  generation pipeline, CI workflow);
- the steps to reproduce, and the commit you tested;
- the impact you expect, and whether the issue needs a signed-in account.

Please do not test against systems you do not own or operate. Do not access,
modify or delete another owner's Design System data, and do not run denial-of-service
tests.

## What to expect

We aim to acknowledge a report within a few working days, to agree a timeline for a
fix, and to credit the reporter if they wish. Kolibri is maintained by one person,
so timelines depend on the severity and the time available.

## Scope notes

Kolibri stores Figma and npm tokens as write-only runtime credentials, scopes every
read and write to the signed-in owner, and keeps raw snapshots in a private bucket.
A report that shows any of those guarantees failing is in scope. A report that
only shows a missing security header on a local development stack is generally not.
