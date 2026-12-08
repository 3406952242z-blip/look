# Contributing

Thanks for taking a look. A short issue before a big PR saves both of us a rewrite.

## Before you start

Open an issue for anything larger than a typo or a one-line fix. CI (`pnpm typecheck`, `pnpm lint`, `pnpm test`) is the merge bar — a PR that turns it red won't land regardless of how good the feature is.

## Setup

```bash
pnpm install
cp .env.example .env.local          # root: server keys
cp .env.example apps/web/.env.local # web: NEXT_PUBLIC_* only
```

`NEXT_PUBLIC_*` variables **must** live in `apps/web/.env.local`; everything else in the root one. Getting this wrong is the most common setup failure.

Four processes, four terminals:

```bash
# 1. web
pnpm --filter @loomic/web dev

# 2. api        (apps/server, port 3002)
cd apps/server && node --env-file=../../.env.local --import tsx ./src/server.ts

# 3. worker     (same env file — image jobs run here, not in the api)
cd apps/server && node --env-file=../../.env.local --import tsx ./src/worker.ts

# 4. gateway    (single origin on :8080, proxies /api to :3002)
node scripts/dev-gateway.mjs
```

The api and the worker read the same env file but are separate processes. **After changing any model key or base URL you must restart both**, otherwise async image jobs keep failing with a 401 from the old config.

## Checks

```bash
pnpm typecheck   # turbo run typecheck
pnpm lint        # biome
pnpm test        # workspace + agent-sync + packages
```

## Rules that will get a PR bounced

- **No secrets in the diff.** Keys, tokens and `.env.local` never enter version control.
- **Migrations go through `supabase/migrations/`** and are applied with `scripts/apply-migration.mts`, which also records them in `schema_migrations`. Hand-editing a hosted database makes every future deploy guess.
- **UI strings land on both sides.** The dictionary keys on the Chinese source string (`t("最近项目")`), so a new string needs a `ZH` entry and its `EN` counterpart.
- **Quota checks live in the server layer** (`plan-limits.ts`). A UI-only limit is bypassed the moment someone calls the API.
- **Don't fix a canvas by rewriting `content` wholesale.** Markers for files already in Storage live inside `content.files`; overwriting that object silently loses the images.

## Reporting a security issue

See `SECURITY.md` — do not open a public issue.
