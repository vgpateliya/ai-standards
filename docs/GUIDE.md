# Zignuts standards: developer guide

`zs` gives your AI assistant the right Zignuts rules for each change and checks the result.
You keep working as usual. This page is all you need to use it.

## 1. Set up a repo (once, about 15 minutes)

```sh
npm i -D git+ssh://git@github.com/<org>/zignuts-ai-standards.git
npx zs init
```

`<org>` is set once the repo is on the Zignuts GitHub. Until then, run `npm run build` in a local
clone of zignuts-ai-standards, then `npm i -D /path/to/zignuts-ai-standards` in your project.
`pnpm add -D` works the same way.

`zs init` detects your stack and writes:

- `.standards/profile.yaml`: languages, apps and tags, such as `backend`, `next` or `prisma`.
- `.standards/policy.yaml`: adoption mode, checks to run, risky paths and waivers.
- `.standards/domain.yaml`: an empty template for your business rules.
- A managed block in `AGENTS.md`, and `@AGENTS.md` in `CLAUDE.md`. Claude Code, Cursor and Copilot read these.
  `zs` only edits text between its markers, and never overwrites files in `.standards/`.

Review `.standards/profile.yaml`. Remove wrong tags; for example, a backend that uses React only
for email templates should not keep `frontend`. Under `declared`, add what detection cannot see:

```yaml
declared:
  architecture: modular monolith
  multiTenant: true        # adds tenant-scoping rules
  publicSeo: true          # adds SEO rules for public pages
  region: EU               # this and the rest are recorded for reviewers
  clientConventions:
    - Dates are stored in UTC
```

Check the `checks` in `policy.yaml` run your real type check, lint and test commands. Then run
`npx zs profile --confirm` and commit `.standards/`, `AGENTS.md` and `CLAUDE.md`.

## 2. Add business rules

Ask your AI to draft `.standards/domain.yaml` from the code, tests, policies and tickets. It fills
in entities, roles and rules. Every rule starts as `status: draft`.

A developer who knows the product reads each rule and sets `status: confirmed` when it is right.
Only confirmed rules reach the AI and the checks.

```yaml
rules:
  - id: ORD-001
    statement: An order cannot be cancelled after it has shipped.
    class: mandatory
    status: confirmed
    paths: [src/orders/**]
    verified_by:
      - type: test
        ref: test/orders/cancel.test.ts
        reviewed: true
```

Each confirmed mandatory rule needs proof. Link a test or policy file that mentions the rule ID,
for example in the test name. A test written by AI counts only after a person reviews it and sets
`reviewed: true`.

## 3. Work as usual

Ask your AI for the change as you do today. The `AGENTS.md` block tells it to run a brief first:

```sh
npx zs brief --diff                          # rules for the files you changed
npx zs brief --paths src/routes/orders.ts    # rules for files you are about to change
npx zs brief --paths src/orders/index.ts --kind module
```

The brief says the size of the change and lists the rules that apply, mandatory rules first.

- Small: one to three files. The AI follows the listed rules.
- Medium: an endpoint, component, page or query, or more than three files. The AI states a short plan first.
- Large: a module, integration or migration. Write a plan and have a teammate review it before coding.
  Large changes also list every confirmed business rule that has no `paths`.

Any file under a risky path in `policy.yaml` (auth, middleware, migrations, permissions) makes the
change large, even for one line. `--diff` needs a git repo; otherwise use `--paths`.

## 4. Read a failure

Run `npx zs check` before you commit. It runs the checks in `policy.yaml` and the business-rule
traceability check:

```
New:
- CODE-002 [blocking] lint: src/orders/service.ts 12:5 error 'x' is unused
- ORD-001 [blocking] traceability: ORD-001: not-reviewed
Baselined: 0
Waived: 0
```

Each line is a rule ID, its severity, the check that found it and the first line of its output.
Run the check's command to see the full output. To read a rule, open `standards/` in this repo
and search for the ID. Each rule says why it exists, what to do and what not to do.

Traceability problems: `no-verification` (add `verified_by`), `missing-file` (fix the `ref`
path), `id-not-in-file` (mention the rule ID in that file), `not-reviewed` (review it, then set
`reviewed: true`). `command not found` usually means dependencies are not installed.

## 5. When a rule doesn't fit

Rules come in three classes. Mandatory rules always apply. Recommended rules apply unless you have
a reason. Contextual rules apply only to some stacks or changes. Severity is `blocking`,
`warning` or `info`.

If a rule is wrong for this repo for now, add a waiver to `.standards/policy.yaml`:

```yaml
waivers:
  - rule: CODE-002
    reason: Legacy reports module, rewrite planned in Q1
    expires: "2027-03-31"
    approvedBy: tech-lead-name
```

A waiver needs a reason, an end date and an approver. When it expires, `zs check` reports it.
SEC-001 to SEC-007 can never be waived. To hide a recommended rule from briefs, set
`rules: { P-002: { level: off } }`. Never do this for a mandatory rule.

If a rule is wrong for everyone, tell its owner (see the README in this repo) so it gets fixed.

## 6. Stay current

`policy.yaml` has an adoption mode:

- `observe`: report only, never fails. The default for 30 days after `zs init` (`observeUntil`).
- `guide`: prints findings, never fails. Used automatically once observe ends.
- `enforce`: exit code 1 on a new, unwaived blocking finding. Use it in CI.

Existing problems should not block new work. Install dependencies, run `npx zs check
--write-baseline` once and commit `.standards/baseline.json`. Only new findings count after that.
The baseline is per check: a baselined lint failure hides later lint failures too. Fix those
checks soon, then write the baseline again.

To upgrade, install the new package version, set `standards:` in `policy.yaml` to it, run
`npx zs generate` to refresh `AGENTS.md`, then run `npx zs check`.
