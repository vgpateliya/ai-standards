# Zignuts AI Standards Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the first usable version of the Zignuts standards system: a rule catalog, repo templates for business rules and policy, and a `zs` CLI (`init`, `profile`, `brief`, `check`, `generate`) for TypeScript/JavaScript repos, piloted on a copy of bd-buddy.

**Architecture:** Standards live as YAML data in `standards/` (principles, AI rules, rule catalog, templates). A small Node CLI detects a repo's profile from its manifests, resolves the rules that apply to a change, renders a short brief, generates the managed block of the repo's `AGENTS.md`, and runs the repo's own checks plus a business-rule traceability check against a ratchet baseline. Everything a repo owns lives in its `.standards/` folder.

**Tech Stack:** Node ≥ 20, TypeScript (ESM), `yaml`, `picomatch`, Vitest. Built with `tsc`.

**Spec:** "AI Engineering Standards Strategy" (claude.ai/artifact/FDamBNrVtoZ4MPoymRxQXZ), sections Approach, First proof, and Expected benefits.

## Global Constraints

- Node ≥ 20; package is ESM (`"type": "module"`); runtime dependencies are only `yaml` and `picomatch`.
- The CLI makes no network calls.
- Rule IDs match `^[A-Z]+-\d{3}$` and are unique across the catalog and a repo's business rules.
- A rule with `waivable: false` must have `class: mandatory`.
- `zs` never overwrites a file in `.standards/`; it only edits text between `<!-- zs:start -->` and `<!-- zs:end -->` in `AGENTS.md` and appends `@AGENTS.md` to `CLAUDE.md` when missing.
- A brief is at most 40 lines.
- Adoption modes: `observe` (exit 0), `guide` (exit 0, prints findings), `enforce` (exit 1 on a new, unwaived blocking finding).
- Rule and guide text is plain English, short sentences, no emoji.

## Review Focus

1. A repo with no `package.json` at its root (Python, or the app in a subfolder like `bdbuddy/package/`) must still detect apps one level down, or return `language: unknown` without crashing (Task 3).
2. Running `zs init` a second time must not overwrite an edited `profile.yaml`, `policy.yaml` or `domain.yaml` (Task 8).
3. Malformed YAML in any `.standards/` file must give one clear error naming the file, exit 1, no stack trace (Task 4).
4. Touched paths given as `./src/x.ts`, absolute paths, or Windows separators must resolve the same as `src/x.ts` (Task 5).
5. A check command that doesn't exist (e.g. the repo has no `typecheck` script) must become a finding, not a crash, and observe mode still exits 0 (Task 7).

---

## File Structure

```
package.json, tsconfig.json, vitest.config.ts, README.md
standards/
  principles.yaml            P-*   (~20)
  ai-rules.yaml              AI-*  (10)
  rules/security.yaml        SEC-* (10, all mandatory)
  rules/api.yaml             API-*, LIST-*
  rules/authz.yaml           AUTHZ-*
  rules/data.yaml            DB-*
  rules/code.yaml            CODE-*, TEST-*
  rules/frontend.yaml        FE-*, UI-*, SEO-*
  templates/policy.yaml, templates/domain.yaml
src/
  types.ts        all shared types (below)
  yaml-file.ts    readYamlFile / writeYamlFile with friendly errors
  catalog.ts      loadCatalog
  detect.ts       detectProfile + DEP_TAGS table
  repo-files.ts   paths and read/write of .standards/* files
  resolve.ts      normalizePaths, classifyChange, resolve
  brief.ts        renderBrief
  traceability.ts checkTraceability
  check.ts        runCheck, writeBaseline
  generate.ts     writeInstructions
  cli.ts          main(argv)
test/             one *.test.ts per src module, fixtures/ for repos
docs/GUIDE.md     the 1–2 page developer guide
```

## Shared types (`src/types.ts`, created in Task 1, extended by no later task)

```ts
export type RuleClass = 'mandatory' | 'recommended' | 'contextual';
export type RuleLevel = 'principle' | 'ai' | 'job' | 'technology' | 'library';
export type Severity = 'blocking' | 'warning' | 'info';
export type ChangeKind = 'endpoint' | 'module' | 'component' | 'page' | 'query' | 'migration'
  | 'integration' | 'bugfix' | 'refactor' | 'config' | 'copy';
export type EnforceBy = 'eslint' | 'semgrep' | 'tsc' | 'test' | 'review' | 'traceability' | 'command';

export interface Rule {
  id: string; title: string; class: RuleClass; level: RuleLevel; severity: Severity;
  waivable: boolean; tags?: string[]; changes?: ChangeKind[]; paths?: string[];
  enforce: { by: EnforceBy; ref?: string };
  why: string; do: string; dont?: string; fix?: string;
  source: string; // file the rule came from, set by the loader
}
export interface Catalog { rules: Rule[]; byId: Map<string, Rule> }

export interface AppProfile { path: string; tags: string[]; frameworks: Record<string, string> }
export interface Profile {
  version: 1; language: 'typescript' | 'javascript' | 'python' | 'unknown'; node?: string;
  apps: AppProfile[];
  declared: { architecture?: string; multiTenant?: boolean; publicSeo?: boolean;
    multiMarket?: boolean; region?: string; clientConventions?: string[] };
  confirmed: boolean;
}

export interface Verification { type: 'test' | 'policy' | 'review'; ref: string; reviewed: boolean; owner?: string }
export interface DomainRule {
  id: string; statement: string; class: 'mandatory' | 'recommended';
  status: 'draft' | 'confirmed'; paths?: string[]; verified_by?: Verification[];
}
export interface Domain {
  entities: { name: string; description?: string }[];
  roles: { name: string; can?: string[] }[];
  glossary?: Record<string, string>; rules: DomainRule[];
}

export interface Waiver { rule: string; reason: string; expires: string; approvedBy: string }
export interface Policy {
  standards: string; adoption: 'observe' | 'guide' | 'enforce'; observeUntil?: string;
  checks: { id: string; run: string; rules: string[] }[];
  rules?: Record<string, { level: 'required' | 'recommended' | 'optional' | 'off' }>;
  waivers?: Waiver[]; risk?: { paths: string[] };
}

export interface Change { paths: string[]; kind?: ChangeKind }
export type WorkflowPath = 'small' | 'medium' | 'large';
export interface Resolution {
  path: WorkflowPath; reasons: string[]; tags: string[];
  rules: Rule[]; business: DomainRule[]; checks: string[];
}

export interface Finding {
  key: string; // `${source}:${ruleId}` — baseline identity
  ruleId: string; source: string; message: string;
  blocking: boolean; baselined: boolean; waived: boolean;
}
export interface CheckReport { findings: Finding[]; errors: string[]; exitCode: 0 | 1 }
```

---

### Task 1: Project scaffold, YAML helpers and catalog loader

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`, `src/types.ts`, `src/yaml-file.ts`, `src/catalog.ts`
- Test: `test/catalog.test.ts`, `test/fixtures/catalog-*/`

**Interfaces:**
- Produces: `readYamlFile<T>(file: string): T` (throws `YamlFileError` whose message is `"<file>: <reason>"`), `writeYamlFile(file: string, data: unknown): void`, `loadCatalog(dir: string): Catalog` (reads `*.yaml` in `dir` and `dir/rules/`, each file a YAML list of rules; throws `CatalogError` with `problems: string[]` listing every problem at once).

- [ ] **Step 1:** `package.json` with `name: "@zignuts/standards"`, `version: "0.1.0"`, `type: "module"`, `bin: { "zs": "dist/cli.js" }`, `files: ["dist", "standards"]`, `engines.node: ">=20"`, scripts `build` (`tsc`), `test` (`vitest run`), `typecheck` (`tsc --noEmit`). `tsconfig.json`: `module`/`moduleResolution` `NodeNext`, `target ES2022`, `strict`, `outDir dist`, `rootDir src`. Install deps.
- [ ] **Step 2: Write failing tests** in `test/catalog.test.ts`:
  - `loads valid rules and indexes by id` — fixture with 2 rules → `rules.length === 2`, `byId.get('SEC-001').source` ends with `security.yaml`.
  - `reports every problem at once` — fixture with a duplicate ID, a bad ID `sec-1`, a missing `why`, and `waivable: false` on a `recommended` rule → `CatalogError.problems.length === 4`.
  - `names the file on malformed YAML` — fixture with broken YAML → error message contains the file name.
- [ ] **Step 3:** Run `npx vitest run test/catalog.test.ts` → FAIL.
- [ ] **Step 4:** Implement `src/types.ts` (exactly as above), `src/yaml-file.ts`, `src/catalog.ts`. Defaults when a field is absent: `waivable: true`.
- [ ] **Step 5:** Run the tests → PASS. `npm run typecheck` → no errors.
- [ ] **Step 6:** Commit `feat: scaffold package and rule catalog loader`.

### Task 2: Standards content

**Files:**
- Create: `standards/principles.yaml`, `standards/ai-rules.yaml`, `standards/rules/{security,api,authz,data,code,frontend}.yaml`
- Test: `test/standards-content.test.ts`

**Interfaces:**
- Consumes: `loadCatalog`.
- Produces: the real catalog at `standards/`, used by every later task's integration tests.

Content requirements (write each rule with `why`, `do`, and `dont` or `fix`; keep each field to one or two sentences):

| File | Prefix | Count | Notes |
| --- | --- | --- | --- |
| principles.yaml | P- | ~20 | level `principle`, class `recommended`, no tags: simplest approach first, values as data (no repeated literals), one source of truth, config-driven lists, lookup maps over if/else chains, generic over data types, options object for 3+ params, split functions with >2 flags, validate at boundaries, one error type, every list paginated, measure before optimizing, stateless servers, idempotent writes, timeouts on external calls, deny by default, cheap-now items by profile, names say intent, pure logic apart from I/O, regression test per bug fix |
| ai-rules.yaml | AI- | 10 | level `ai`, class `mandatory`: the ten operating rules from the spec |
| security.yaml | SEC- | 10 | class `mandatory`, `waivable: false` for SEC-001..SEC-007: auth on every non-public route; authorization per resource; tenant scoping on every query; no secrets in code or logs; parameterized queries only; validate all input at the boundary; no sensitive data in responses or logs. SEC-008..010 waivable with security-owner approval: security headers, rate limits on auth endpoints, upload MIME/size allowlist |
| api.yaml | API-, LIST- | ~10 | tags `backend`: response envelope, error codes, status mapping, versioning; LIST: max page size, sort whitelist, filter syntax, cursor vs offset |
| authz.yaml | AUTHZ- | ~5 | permissions as `resource:action`, roles as data, one policy per module, same policy for API and UI, guard map for routes |
| data.yaml | DB- | ~8 | tags `prisma`/`mongoose`/`sql` as fits: index for filter/sort/FK columns, no unbounded queries, select needed fields, no N+1, transactions for multi-writes, two-step destructive migrations, Prisma `$transaction`, Mongoose `lean()` for reads |
| code.yaml | CODE-, TEST- | ~10 | `CODE-001` type check passes, `CODE-002` lint passes, `TEST-001` test suite passes (Task 4's default checks map to these three IDs); then strict TS, no `any`, constants module, env read only via validated config, no `console.log`, max function/file size; TEST: regression test per bug, factories not shared fixtures, integration test per endpoint |
| frontend.yaml | FE-, UI-, SEO- | ~12 | tags `frontend`/`react`/`next`/`mui`/`tailwind`: server-state in query cache, URL for shareable UI state, loading/empty/error/disabled states, tokens only for colours and spacing, reduced motion, SEO metadata helper (tag `next`, `publicSeo`-only via tag `public-seo`), image component, font loader |

- [ ] **Step 1: Write failing test** `test/standards-content.test.ts`:
  - `real catalog loads without problems` — `loadCatalog('standards')` doesn't throw; `rules.length >= 70`.
  - `SEC-001..SEC-007 are non-waivable mandatory` — each has `class === 'mandatory'` and `waivable === false`.
  - `every AI rule is mandatory with level ai` — 10 rules.
- [ ] **Step 2:** Run → FAIL (files missing).
- [ ] **Step 3:** Write the YAML files.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: add principles, AI rules and first rule catalog`.

### Task 3: Profile detection

**Files:**
- Create: `src/detect.ts`
- Test: `test/detect.test.ts`, fixtures `test/fixtures/repo-express-prisma/`, `repo-nested-next/` (no root package.json, app in `package/`), `repo-python/`

**Interfaces:**
- Produces: `detectProfile(root: string): Profile` (`confirmed: false`, `declared: {}`); exported `DEP_TAGS: Record<string, string[]>`.

Detection: read `package.json` at `root`; if absent, read every `*/package.json` one level down (skip `node_modules`, dot-folders). Each found manifest is one app (`path` relative, `'.'` for root). Tags = union of `DEP_TAGS` hits over dependencies + devDependencies, plus `backend` or `frontend` as mapped. `frameworks` = version ranges of `next`, `react`, `express`, `@nestjs/core`, `vue`, `nuxt`, `@prisma/client`, `mongoose`. If `prisma/schema.prisma` exists in the app, add its `provider` (`postgresql` → `postgres`, `mysql`, `sqlite`, `mongodb`) as a tag. `language`: `typescript` if `typescript` is a dependency or `tsconfig.json` exists, else `javascript` when any manifest exists, `python` if `pyproject.toml`/`requirements.txt` exists, else `unknown`. `node` from `.nvmrc` or `engines.node`.

`DEP_TAGS` must cover at least: express, @nestjs/core, fastify, next, react, vue, nuxt, react-native, expo, @prisma/client, mongoose, pg, mysql2, @supabase/supabase-js, zod, @reduxjs/toolkit, zustand, @tanstack/react-query, axios, @mui/material, tailwindcss, stripe, bullmq, ioredis, redis, jsonwebtoken, jose, multer, framer-motion, motion, gsap.

- [ ] **Step 1: Write failing tests:**
  - `detects express + prisma backend` → one app `'.'`, tags include `backend`, `express`, `prisma`, `postgres`, `zod`; `language === 'typescript'`.
  - `finds a nested app when root has no package.json` (Review Focus 1) → app path `package`, tags include `frontend`, `next`, `mui`.
  - `python repo returns language python and no apps` → `apps.length === 0`, no throw.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: detect repo profile from manifests`.

### Task 4: Repo files (`.standards/`)

**Files:**
- Create: `src/repo-files.ts`, `standards/templates/policy.yaml`, `standards/templates/domain.yaml`
- Test: `test/repo-files.test.ts`

**Interfaces:**
- Consumes: `readYamlFile`, `writeYamlFile`, types.
- Produces: `standardsDir(root): string` (`<root>/.standards`); `readProfile(root): Profile`; `readPolicy(root): Policy`; `readDomain(root): Domain`; `readBaseline(root): Set<string>` (empty set if `baseline.json` missing); `writeIfMissing(file: string, content: string): boolean` (returns false and writes nothing if the file exists); `defaultPolicy(scripts: Record<string,string>): Policy` — `adoption: 'observe'`, `observeUntil` = today + 30 days (ISO date), one check per present script among `typecheck`, `lint`, `test` with `run: "npm run <script>"` and rules `CODE-001`, `CODE-002`, `TEST-001` respectively; `risk.paths` defaults `['**/auth/**', '**/middleware/**', '**/migrations/**', '**/prisma/schema.prisma', '**/permissions/**', '**/rbac/**']`.

The domain template ships commented examples (`ORD-001` style) and an empty `rules: []`.

- [ ] **Step 1: Write failing tests:** `writeIfMissing does not overwrite` (Review Focus 2); `defaultPolicy maps present scripts only`; `readPolicy on malformed yaml throws YamlFileError naming policy.yaml` (Review Focus 3).
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat: read and write repo standards files`.

### Task 5: Resolver

**Files:**
- Create: `src/resolve.ts`
- Test: `test/resolve.test.ts`

**Interfaces:**
- Consumes: types, `picomatch`.
- Produces: `normalizePaths(root: string, paths: string[]): string[]` (POSIX, relative to root, no leading `./`); `classifyChange(change: Change, policy: Policy): { path: WorkflowPath; reasons: string[] }`; `resolve(catalog: Catalog, profile: Profile, domain: Domain, policy: Policy, change: Change): Resolution`.

Rules:
- `classifyChange`: any path matching `policy.risk.paths` → `large` (reason names the path); kind `module`/`integration`/`migration` → `large`; kind `endpoint`/`component`/`page`/`query` or more than 3 paths → `medium`; else `small`.
- Tags in play = union of tags of apps whose `path` is `'.'` or a prefix of a touched path, plus `public-seo` when `declared.publicSeo`, `multi-tenant` when `declared.multiTenant`.
- A catalog rule applies when: policy level isn't `off`; (no `tags`, or a tag in play); (no `changes`, no `change.kind`, or kind listed); (no `paths`, or a touched path matches). `ai`-level rules are excluded (they live in AGENTS.md).
- Business rules: `status: confirmed`, and (paths match a touched path, or the rule has no paths and the workflow path is `large`).
- Sort: class order mandatory → recommended → contextual, then ID. `checks` = `policy.checks` ids.

- [ ] **Step 1: Write failing tests:**
  - `normalizes ./, absolute and backslash paths` (Review Focus 4).
  - `auth middleware change is large even with one file`.
  - `frontend rules don't load for a backend-only change` — profile with apps `api` (backend) and `web` (frontend); touching `api/src/x.ts` excludes FE-* rules.
  - `rule set to off in policy is excluded`.
  - `confirmed business rule with matching path is included; draft is not`.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat: resolve applicable rules for a change`.

### Task 6: Brief renderer and traceability check

**Files:**
- Create: `src/brief.ts`, `src/traceability.ts`
- Test: `test/brief.test.ts`, `test/traceability.test.ts`

**Interfaces:**
- Produces: `renderBrief(res: Resolution, profile: Profile): string`; `checkTraceability(root: string, domain: Domain): { ruleId: string; problem: 'no-verification' | 'missing-file' | 'id-not-in-file' | 'not-reviewed' }[]`.

Brief layout: line 1 `Brief: <path> change (<reasons joined>)`; line 2 tags; then `Business rules` (each `- ID: statement`), `Mandatory` (each `- ID [severity] title — do`), `Recommended` (each `- ID title`), `Checks: …`. If the total exceeds 40 lines, mandatory and business rules stay in full and the rest collapse into one `Also applies: ID, ID, …` line.

Traceability: only `confirmed` + `mandatory` business rules are checked. A `test` or `policy` ref must exist relative to `root` and its text must contain the rule ID; a `review` ref needs no file. A rule is verified when at least one entry passes all checks and has `reviewed: true`; otherwise report the first problem found.

- [ ] **Step 1: Write failing tests:**
  - `brief stays within 40 lines with 100 rules and keeps every mandatory rule`.
  - `brief lists business rules first`.
  - `traceability: verified when test file mentions the id and is reviewed`; `reports id-not-in-file`; `reports not-reviewed`; `ignores draft rules`.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat: render briefs and check business-rule traceability`.

### Task 7: Check runner, baseline and waivers

**Files:**
- Create: `src/check.ts`
- Test: `test/check.test.ts`

**Interfaces:**
- Consumes: `checkTraceability`, types.
- Produces: `runCheck(root: string, opts: { catalog: Catalog; policy: Policy; domain: Domain; baseline: Set<string>; now: Date; exec?: (cmd: string, cwd: string) => { code: number; output: string } }): CheckReport`; `writeBaseline(root: string, report: CheckReport): void` (writes `.standards/baseline.json` as `{ "findings": [keys sorted] }`).

Behaviour:
- Each `policy.checks` entry runs once via `exec` (default: `child_process.spawnSync` with `shell: true`, cwd `root`). Non-zero exit → one finding per listed rule (`source` = check id, `message` = last 20 lines of output). A command that can't start or exits 127 → finding with message `command not found: <run>` (Review Focus 5).
- Each traceability problem → finding with `source: 'traceability'`.
- `blocking` = rule's severity is `blocking` (business rules count as blocking when mandatory).
- `baselined` = key in baseline. `waived` = an unexpired waiver for the rule exists; a waiver on a non-waivable rule is ignored and adds an error `waiver not allowed for <id>`; an expired waiver adds an error `waiver expired for <id>`. Domain IDs that collide with catalog IDs add an error.
- Exit code: `enforce` → 1 if any finding is blocking, not baselined and not waived; `guide`/`observe` → 0. If `adoption: observe` and `observeUntil` is before `now`, add error `observe period ended on <date>` and treat as `guide`.

- [ ] **Step 1: Write failing tests:** `failing check maps to its rules`; `missing command becomes a finding, observe exits 0`; `enforce exits 1 on a new blocking finding and 0 when baselined`; `waiver on SEC-001 is rejected`; `expired waiver is reported and not applied`; `baseline round-trips through writeBaseline/readBaseline`.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat: run checks with baseline and waivers`.

### Task 8: Instruction file generation and CLI

**Files:**
- Create: `src/generate.ts`, `src/cli.ts`
- Test: `test/generate.test.ts`, `test/cli.test.ts`

**Interfaces:**
- Consumes: everything above.
- Produces: `writeInstructions(root: string, catalog: Catalog, profile: Profile): { changed: boolean }`; `main(argv: string[], io?: { out: (s: string) => void; err: (s: string) => void; cwd: string }): Promise<number>`; the `zs` binary (`#!/usr/bin/env node` on `dist/cli.js`).

`writeInstructions`: managed block between `<!-- zs:start -->` and `<!-- zs:end -->` in `AGENTS.md` (created if missing; block appended if markers absent; text outside markers untouched). Block content: a one-line purpose, the 10 AI rules (`- AI-001: title`), the mandatory catalog rules whose tags match the profile (`- ID: title`, max 25), and: "Before changing code, run `zs brief --paths <files>` (or `--diff`) and follow it. Run `zs check` before committing." Ensure `CLAUDE.md` contains a line `@AGENTS.md` (create the file or append the line).

CLI commands (via `node:util` `parseArgs`); the standards directory is resolved from the package itself (`new URL('../standards/', import.meta.url)`):
- `zs init [--root <dir>]`: detect, write `.standards/profile.yaml`, `policy.yaml` (from `defaultPolicy`), `domain.yaml` (template) with `writeIfMissing`, then `writeInstructions`. Prints each file as `created` or `kept`, then "Next: review .standards/profile.yaml, then run `zs profile --confirm`."
- `zs profile [--confirm]`: prints the profile; `--confirm` sets `confirmed: true`.
- `zs brief (--paths a,b | --diff) [--kind <kind>]`: `--diff` uses `git diff --name-only HEAD` plus untracked files from `git ls-files --others --exclude-standard`. Warns on stderr when the profile isn't confirmed.
- `zs check [--write-baseline]`: prints findings grouped by status (new, baselined, waived), errors, and returns the report's exit code. `--write-baseline` writes the baseline and exits 0.
- `zs generate`: rewrites the managed block.
- Any YAML or catalog error → one line on stderr, exit 1 (no stack trace).

- [ ] **Step 1: Write failing tests:**
  - `generate keeps text outside markers and is idempotent` — run twice, file identical, custom text preserved.
  - `generate adds @AGENTS.md to CLAUDE.md once`.
  - `cli init then init again keeps edited files` (Review Focus 2) — copy `repo-express-prisma` fixture to a temp dir, run `init`, edit `profile.yaml`, run `init` again → edited content kept, output says `kept`.
  - `cli brief prints a brief for given paths` — contains `SEC-001`.
  - `cli check in observe mode exits 0` with a fake failing script.
  - `cli prints one-line error for malformed policy.yaml and exits 1` (Review Focus 3).
- [ ] **Step 2–4:** FAIL → implement → PASS. `npm run build` succeeds and `node dist/cli.js --help` prints the command list.
- [ ] **Step 5:** Commit `feat: add zs CLI and AGENTS.md generation`.

### Task 9: Developer guide, README and pilot dry run

**Files:**
- Create: `docs/GUIDE.md`, `README.md`, `docs/pilot/bd-buddy-dry-run.md`

**Interfaces:**
- Consumes: the built CLI.

- [ ] **Step 1:** Write `docs/GUIDE.md`, at most ~120 lines, six sections matching the spec's "What developers get": Set up, Add business rules, Work as usual, Read a failure, When a rule doesn't fit, Stay current. Install command for now: `npm i -D git+ssh://<repo-url>` with a note that the URL is set once the repo is on the Zignuts GitHub; local use: `npx --prefix <path-to-zignuts-ai-standards> zs …`.
- [ ] **Step 2:** Write `README.md`: what the repo is, folder map, how to add a rule (fields, ID prefixes, review by the domain owner), how to run tests.
- [ ] **Step 3: Pilot dry run.** Copy `~/vimal/bd-buddy/bdbuddy_BE` and `~/vimal/bd-buddy/bdbuddy` to a temp directory with `rsync -a --exclude node_modules --exclude .git --exclude dist --exclude .env`, run `zs init`, `zs brief --paths src/routes/<a real route file>`, `zs check` (observe) in each copy. Never write to the real bd-buddy repos.
- [ ] **Step 4:** Record in `docs/pilot/bd-buddy-dry-run.md`: detected profile, brief output, check output, and any detection or rule gaps found. Fix gaps in `DEP_TAGS` or rules that the dry run reveals, with a test for each fix.
- [ ] **Step 5:** Run the full suite `npm test` and `npm run typecheck` → all pass.
- [ ] **Step 6:** Commit `docs: add developer guide, README and bd-buddy dry run`.
