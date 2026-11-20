# @zignuts/standards

The Zignuts engineering standards as data, plus `zs`, a small CLI that applies them to a project.
`zs` detects a repo's stack, gives AI assistants a short brief of the rules that apply to each
change, and checks the result. Developers start with [docs/GUIDE.md](docs/GUIDE.md).

## Folder map

```
standards/
  principles.yaml        P-*     engineering principles for every stack
  ai-rules.yaml          AI-*    how AI assistants must work
  rules/security.yaml    SEC-*   security, all mandatory
  rules/api.yaml         API-*, LIST-*  API design, list endpoints
  rules/authz.yaml       AUTHZ-* authorization structure
  rules/data.yaml        DB-*    data and queries
  rules/code.yaml        CODE-*, TEST-*  code quality and tests
  rules/frontend.yaml    FE-*, UI-*, SEO-*  frontend, UI and SEO
  templates/             domain.yaml and a commented policy.yaml example
src/                     the zs CLI (cli.ts is the entry point)
test/                    one test file per module, fixtures/ for sample repos
docs/GUIDE.md            the developer guide
```

## Add or change a rule

Rules live in the YAML file for their area. Each file is a list of rules:

```yaml
- id: API-007
  title: Short name of the rule
  class: recommended
  level: job
  severity: warning
  waivable: true
  tags: [backend]
  changes: [endpoint]
  enforce: { by: review }
  why: One sentence on the harm the rule prevents.
  do: What to do, in plain words.
  dont: What not to do.
```

Fields:

- `id`: the file's prefix plus three digits, for example `SEC-011`. IDs are never reused or renumbered.
  Repos use their own prefixes for business rules, such as `ORD-`, and must not use the ones above.
- `class`: `mandatory` (always applies), `recommended` (applies unless there is a reason not to)
  or `contextual` (applies only to some stacks or changes).
- `level`: where the rule sits. `principle` (any stack), `ai` (how assistants work), `job`
  (a kind of work, such as an endpoint), `technology` (a framework, such as Next.js) or `library`.
- `severity`: `blocking` (must be fixed), `warning` (should be fixed) or `info` (advice).
- `waivable`: `false` means no repo can waive it. Only mandatory rules can be non-waivable.
- `tags`: optional. The rule applies only when the repo has one of these tags, such as
  `backend`, `next` or `prisma`. Tags come from `DEP_TAGS` in `src/detect.ts`.
- `changes`: optional change kinds: endpoint, module, component, page, query, migration,
  integration, bugfix, refactor, config, copy. `paths`: optional globs for the files it covers.
- `enforce.by`: how it is checked: `eslint`, `semgrep`, `tsc`, `test`, `review`,
  `traceability` or `command`, with an optional `ref` such as the ESLint rule name.
- `why`, `do` and `dont` (or `fix`): plain English, short sentences, no emoji.

Every rule change is a pull request reviewed by the owner of that area:

| Area | Owner |
| --- | --- |
| `security.yaml`, `authz.yaml` | Security owner |
| `api.yaml`, `data.yaml` | Backend lead |
| `frontend.yaml` | Frontend lead |
| `principles.yaml`, `ai-rules.yaml`, `code.yaml` | Standards maintainers |

The tests must pass before merge. They load the whole catalog and fail on a bad field, a
duplicate ID, an unknown tag or a non-waivable rule that is not mandatory. If you add a new tag,
add it to `DEP_TAGS` and to the tag list in `test/standards-content.test.ts`.

After a change, bump `version` in `package.json` so repos can upgrade on purpose.

## Develop

Node 20 or later.

```sh
npm install
npm test             # vitest run
npm run typecheck    # tsc --noEmit
npm run build        # compiles src/ to dist/; needed before using zs from a local path
node dist/cli.js --help
```

On machines with little memory, run tests with `npx vitest run --maxWorkers=1`.
