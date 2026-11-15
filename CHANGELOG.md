# Changelog

All notable changes to this project are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versioning is [SemVer](https://semver.org/).

## [Unreleased]

### Added
- Self-hosting guide (`docs/self-hosting.md`) covering the four-process layout and the
  seven environment mistakes that account for most failed setups.
- Storage architecture write-up (`docs/blog/canvas-storage-architecture.md`) documenting
  the move away from inline base64, plus three "silent failure" bugs found on the way.
- GitHub Actions CI: `typecheck` as a hard gate, `lint` informational.
- Issue templates (bug / feature), PR template, `CONTRIBUTING.md`, `SECURITY.md`.

## [0.2.0]

### Added
- **Plan quota gates** enforced in the server layer: projects and brand kits are limited
  per plan, and the HTTP API and agent tools hit the same check.
- **Self-hosted product analytics**: an `analytics_events` table, a batch `POST /api/events`
  endpoint that returns `204` on any failure, and `scripts/funnel.mjs`. No third-party SDK.
- **Redeem codes** for credit top-ups.
- **Robots / sitemap**, and `noindex` on internal preview routes.

### Changed
- Credits ledger is the single source of truth for plan state.

### Fixed
- `brand_kits` quota was checking the wrong owner column, so the limit never triggered.
- Migration records for two earlier migrations were missing from `schema_migrations`,
  which would have caused a fresh environment to re-run their `CREATE TABLE` statements.

## [0.1.0]

### Added
- **Storage-first canvas**: image bytes live in object storage; the document keeps
  `oss://` markers and receives signed URLs at load time.
- **Deliverable exports**: layered PSD, text-outlined SVG, PDF, ZIP batch export.
- **Canva connector** via PPTX round-trip.
- **Self-hosted OFL fonts** with per-export glyph subsetting.
- **Runtime zh / en switching** across the whole interface.

### Changed
- Removed the watermark. Generated output is clean on every plan.

## Fork baseline

This project is a fork of [Loomic](https://github.com/fancyboi999/Loomic) (MIT).
Everything above is work added on top of that foundation.
