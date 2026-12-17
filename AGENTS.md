# AGENTS.md

Guidelines for AI coding agents working in this repository.

## Package Manager & Commands

- Always use `pnpm` (never `npm` or `yarn`).
- Verify changes with `pnpm check` (`eslint`, `drizzle-kit check`, `vitest run`, `tsc -b && vite build`, `wrangler deploy --dry-run`).
- Run `pnpm db:generate` after editing Drizzle schemas (`src/worker/modules/**/*.schema.ts`), and `pnpm cf-typegen` after changing bindings in `wrangler.jsonc`.

## Repository Layout

- `src/react-app/` — React 19 SPA (Vite, Tailwind CSS v4, React Router, TanStack Query, Zustand).
- `src/worker/` — Hono API running on Cloudflare Workers with Drizzle ORM over D1 (`src/worker/modules/<module>/`).
- `src/shared/` — Shared Zod schemas and TypeScript contracts used by both frontend and backend.
- `drizzle/` — Generated SQLite/D1 migrations and snapshots.

## Engineering Rules

- **Code is SSOT:** Write self-documenting code, avoid inline comments that explain *how*, and document only non-obvious business/product *why*.
- **Strict TypeScript:** Keep `strict` types clean (avoid `any`) and respect module boundaries between `react-app`, `worker`, and `shared`.
- **Tests:** Follow TDD or add deterministic tests alongside behavioral changes (unit/integration via Vitest for `worker`, `react-app`, and `shared`).
- **Commits:** Use English Conventional Commits (`feat(...)`, `fix(...)`, `refactor(...)`, `test(...)`, `chore(...)`, `docs(...)`).

## Security & Infrastructure Hygiene

- Never commit secrets, `.dev.vars`, `.env*`, `wrangler.prod.jsonc`, `wrangler.staging.jsonc`, `wrangler.local.jsonc`, or real Cloudflare identifiers (`database_id`, `account_id`, API tokens).
- Keep `wrangler.jsonc` generic so local development and tests work out of the box without Cloudflare credentials. Environment-specific values (custom domain, bucket/queue names, database ID, Worker name) are injected into `wrangler.prod.jsonc` or `wrangler.staging.jsonc` by `scripts/generate-prod-wrangler.ts` from GitHub Actions secrets and variables.
