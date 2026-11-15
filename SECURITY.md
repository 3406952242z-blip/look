# Security

## Reporting

Please **do not open a public issue** for a vulnerability. Use GitHub's
[private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)
on this repository (*Security* → *Report a vulnerability*). That channel keeps the
details private until a fix ships.

## What lives where

- Every workspace's generated images and uploads sit in **private** Storage buckets
  (`workspace-assets`, `canvases`, `brand-kit-assets`, `deliverables`, `user-avatars`);
  the browser only ever receives signed, expiring URLs.
- The `service_role` key is server-side only. It must never appear in
  `apps/web/.env.local` — anything prefixed `NEXT_PUBLIC_` is shipped to the browser.
- Row Level Security is the isolation boundary between workspaces. A bug that lets one
  workspace read another's rows is a security issue, not a feature request.

## Out of scope

- Findings that require the `service_role` key to reproduce.
- Reports from a self-hosted instance running with `LOOMIC_UNLIMITED_CREDITS` enabled
  (that flag exists for local development).
