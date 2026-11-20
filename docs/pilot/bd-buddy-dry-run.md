# Pilot dry run: bd-buddy

Date: 2026-11-20. Package version 0.1.0, built from this repo.

bd-buddy is a client project, so this note records only generic findings about `zs`.
It holds no client code, business rules or file contents.

## How it was run

- Both repos (an API backend and a web frontend) were copied to a temp folder with `rsync`,
  without `node_modules`, `.git`, `dist`, env files, keys or build output. Nothing was written
  to the real repos. The temp folder was deleted afterwards.
- `node dist/cli.js` ran `init`, `profile`, `brief --paths`, `brief --diff`, `check` and
  `check --write-baseline` in each copy. Dependencies were not installed and the projects'
  own builds and tests were not run.

## Detected profile vs the real stack

| | Backend | Web |
| --- | --- | --- |
| Real stack | Express, Prisma on Postgres, BullMQ and Redis, Stripe, zod, JWT, S3 uploads, TypeScript, pnpm | Next.js 15 app in a `package/` subfolder, MUI, Redux Toolkit, React Query, zod, Stripe.js, TypeScript, pnpm |
| Detected tags | axios, backend, express, **frontend**, jwt, payments, postgres, prisma, queue, **react**, redis, sql, uploads, zod | axios, backend, frontend, motion, mui, next, react, react-query, redux, zod |
| Node version | from `.nvmrc`, correct | from `.nvmrc`, correct |

- Backend: correct except `frontend` and `react`. The API uses React only to render emails and
  PDFs on the server. Result: FE-* and UI-* rules show up in backend briefs. The guide now tells
  developers to remove wrong tags before `zs profile --confirm`.
- Web: correct. The nested app was found. `payments` was missing because only `stripe` (the
  server SDK) was mapped; fixed below.
- Security libraries such as `helmet` and `express-rate-limit` are not detected. No rule uses a
  tag for them today, so there is no effect yet.

## AGENTS.md

Both repos already had `AGENTS.md` and a `CLAUDE.md` that imports it. `init` appended a
32-line managed block and left the existing content unchanged. `CLAUDE.md` was not touched.
The backend block lists 10 AI rules and 12 mandatory rules.

## Brief

- A route file under the backend's routes folder, with no `--kind`: small change, 17 lines,
  about 2.5 KB. With `--kind endpoint`: medium, 17 lines. Under the 40-line limit.
- A web API route and a web UI component got the same 16-line brief.
- Relevance: the mandatory list (CODE-001/002, SEC-001..010, TEST-001) is right for an API route.
  It is noise for a UI component, because a Next.js app is tagged both `frontend` and `backend`
  and the SEC rules are not scoped by path or change kind.
- SEC-009 (rate limits on auth endpoints) and SEC-010 (uploads) appear for every route change.
- The full list overflowed 40 lines, so the brief fell back to one "Also applies" line with
  54-57 rule IDs (about 500 characters). P-001..P-020 are always in it. It is not useful as is.
- Risk paths: a file in a `middleware/` folder made the change large, as intended. An auth route
  named by feature inside the routes folder (not in an `auth/` folder) stayed small. A Next.js
  root `middleware.ts` file stayed small; fixed below.
- "Profile not confirmed" is printed twice: once on stderr, once in the brief header.

## Check

- Backend, observe mode: three findings (CODE-001, CODE-002, TEST-001), exit 0, under a second.
  The message said `command not found: npm run typecheck`, which reads as if npm were missing.
  The real cause was missing dependencies. Fixed below.
- Web: the checks ran `npm run …` at the repo root, which has no `package.json` because the app
  is in a subfolder. Each finding said only `npm error code ENOENT`. Fixed below.
- `--write-baseline` baselined the three "dependencies not installed" findings. A baseline key
  is per check, so a baselined check hides its later real failures too. The guide now says to
  install dependencies before writing a baseline.
- The output does not say which adoption mode is active, or that observe mode never fails.
- Both repos use pnpm; the checks use `npm run`. That works for plain scripts, but a team would
  expect `pnpm run`.

## `--diff`

The copies have no `.git`. `brief --diff` failed with a raw git error about an unknown
`--cached` option. Fixed below.

## Fixes made (each with a test)

1. `@stripe/stripe-js` maps to the `payments` tag (`src/detect.ts`; test in `test/detect.test.ts`).
2. Default risk paths include `**/middleware.{ts,js}`, so a root middleware file is a large
   change (`src/repo-files.ts`; test in `test/resolve.test.ts`).
3. `init` writes `npm --prefix <app> run <script>` when only a subfolder has a `package.json`
   (`src/cli.ts`; test in `test/cli.test.ts`).
4. `brief --diff` outside a git repo says `--diff needs a git repository: use --paths a,b instead.`
   (`src/cli.ts`; test in `test/cli.test.ts`).
5. A missing command now reads `command not found: <cmd> (are dependencies installed?)`
   (`src/check.ts`; test in `test/check.test.ts`).

## Follow-ups (not fixed)

1. Server-side React (emails, PDFs) tags a backend as `frontend`. Detection needs a rule such as
   "react with express/nest/fastify and no next/vite is not a frontend", or a profile override.
2. Brief relevance: scope SEC and API rules by `changes` or `paths` so UI changes in a Next.js
   app do not get backend rules; scope SEC-009 to auth paths and SEC-010 to upload code.
3. Replace the long "Also applies" line with a count, or drop principles from it.
4. Infer the change kind from the path (a routes folder or `app/api/**/route.ts` is an endpoint).
5. Risk paths miss auth files named by feature (for example `login.routes.ts` or
   `auth.controller.ts`); consider `**/*auth*.{ts,js}` after checking false positives.
6. Baseline per check hides later failures of that check. Consider keying by the failing
   output, or refusing to baseline "command not found".
7. Use the repo's package manager (pnpm, yarn) in generated checks.
8. Show the adoption mode in `zs check` output, and print "Profile not confirmed" once.
9. `policy.rules.<id>.level: off` also hides mandatory, non-waivable rules from briefs. It should
   be refused for them, as waivers are.
10. Installing from git needs a build step: `dist/` is not committed and there is no `prepare`
    script, so `npm i -D git+ssh://…` gives no working `zs` yet.
