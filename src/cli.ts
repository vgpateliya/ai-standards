#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join, relative, resolve as resolvePath } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { stringify } from 'yaml';
import { renderBrief } from './brief.js';
import { CatalogError, loadCatalog } from './catalog.js';
import { runCheck, writeBaseline } from './check.js';
import { detectProfile } from './detect.js';
import { writeInstructions } from './generate.js';
import {
  defaultPolicy, readBaseline, readDomain, readPolicy, readProfile, standardsDir, writeIfMissing,
} from './repo-files.js';
import { normalizePaths, resolve } from './resolve.js';
import type { Catalog, ChangeKind, Domain, Policy, Rule } from './types.js';
import { writeYamlFile } from './yaml-file.js';

export interface IO { out: (s: string) => void; err: (s: string) => void; cwd: string }

const KINDS: ChangeKind[] = ['endpoint', 'module', 'component', 'page', 'query', 'migration',
  'integration', 'bugfix', 'refactor', 'config', 'copy'];
const NO_STANDARDS = 'No .standards folder: run `zs init` first.';
const STANDARDS_PKG = fileURLToPath(new URL('../standards/', import.meta.url));
const PKG_ROOT = fileURLToPath(new URL('../', import.meta.url));
const COMMANDS = ['init', 'profile', 'brief', 'check', 'generate', 'explain'];

const USAGE = [
  'Usage: zs <command> [options]',
  '',
  'Commands:',
  '  init [--root <dir>]                          Detect the repo and write .standards files',
  '  profile [--confirm]                          Show or confirm the detected profile',
  '  brief (--paths a,b | --diff) [--kind <kind>] Print the rules for a change',
  '  check [--write-baseline]                     Run checks and report findings',
  '  generate                                     Rewrite the managed block in AGENTS.md',
  '  explain <ID>                                 Show a rule in full: why, what to do, how it is checked',
  '',
  'All commands accept --root <dir> (default: current directory).',
].join('\n');

function rootScripts(root: string): { scripts: Record<string, string>; dir: string } {
  const read = (dir: string): Record<string, string> | null => {
    const f = join(dir, 'package.json');
    if (!existsSync(f)) return null;
    try {
      return (JSON.parse(readFileSync(f, 'utf8')) as { scripts?: Record<string, string> }).scripts ?? {};
    } catch { return {}; }
  };
  const top = read(root);
  if (top) return { scripts: top, dir: '.' };
  for (const app of detectProfile(root).apps) {
    const s = read(join(root, app.path));
    if (s) return { scripts: s, dir: app.path };
  }
  return { scripts: {}, dir: '.' };
}

function initPolicy(root: string): Policy {
  const { scripts, dir } = rootScripts(root);
  const policy = defaultPolicy(scripts);
  if (dir === '.') return policy;
  const prefix = /^[\w./-]+$/.test(dir) ? dir : JSON.stringify(dir);
  for (const c of policy.checks) c.run = c.run.replace(/^npm run /, `npm --prefix ${prefix} run `);
  return policy;
}

export function gitPaths(root: string): string[] {
  const git = (args: string[]): { status: number; lines: string[]; stderr: string } => {
    const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    if (r.error) throw new Error(`git ${args[0]} could not run: ${r.error.message}`);
    return { status: r.status ?? 1, lines: r.stdout.split('\n').filter((l) => l.trim() !== ''), stderr: r.stderr };
  };
  const must = (args: string[]): string[] => {
    const r = git(args);
    if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr.trim().split('\n')[0]}`);
    return r.lines;
  };
  if (git(['rev-parse', '--is-inside-work-tree']).status !== 0) {
    throw new Error('--diff needs a git repository: use --paths a,b instead.');
  }
  const head = git(['diff', '--name-only', '--relative', 'HEAD']);
  const tracked = head.status === 0 ? head.lines : must(['diff', '--name-only', '--relative', '--cached']);
  return [...tracked, ...must(['ls-files', '--others', '--exclude-standard'])];
}

export function formatError(e: unknown): string {
  if (e instanceof CatalogError) return ['Standards catalog is invalid:', ...e.problems].join('\n');
  return e instanceof Error ? e.message : String(e);
}

function explainRule(r: Rule): string[] {
  const lines = [
    `${r.id}: ${r.title}`,
    `Class: ${r.class}`,
    `Level: ${r.level}`,
    `Severity: ${r.severity}`,
    `Waivable: ${r.waivable === false ? 'no' : 'yes'}`,
    `Tags: ${r.tags?.length ? r.tags.join(', ') : 'none (every repo)'}`,
    `Why: ${r.why}`,
    `Do: ${r.do}`,
  ];
  if (r.dont) lines.push(`Don't: ${r.dont}`);
  if (r.fix) lines.push(`Fix: ${r.fix}`);
  lines.push(`Enforce: ${r.enforce.by}${r.enforce.ref ? ` (${r.enforce.ref})` : ''}`);
  lines.push(`Source: ${relative(PKG_ROOT, r.source).split('\\').join('/')}`);
  return lines;
}

function explain(id: string, catalog: Catalog, domain: () => Domain | null): string[] | null {
  const rule = catalog.byId.get(id);
  if (rule) return explainRule(rule);
  const biz = domain()?.rules.find((r) => r.id === id);
  if (!biz) return null;
  const proof = biz.verified_by ?? [];
  return [
    `${biz.id}: ${biz.statement}`,
    `Class: ${biz.class}`,
    `Status: ${biz.status}`,
    `Paths: ${biz.paths?.length ? biz.paths.join(', ') : 'none (large changes only)'}`,
    ...(proof.length > 0
      ? ['Verified by:', ...proof.map((v) => `- ${v.type} ${v.ref} (${v.reviewed ? 'reviewed' : 'not reviewed'})`)]
      : ['Verified by: none']),
    'Source: .standards/domain.yaml',
  ];
}

async function run(argv: string[], io: IO): Promise<number> {
  const [command, ...rest] = argv;
  if (!command || command === '--help' || command === '-h' || command === 'help') {
    io.out(USAGE);
    return 0;
  }
  if (!COMMANDS.includes(command)) {
    io.err(`Unknown command: ${command}\n${USAGE}`);
    return 1;
  }
  const { values, positionals } = parseArgs({
    args: rest,
    options: {
      root: { type: 'string' }, confirm: { type: 'boolean' }, paths: { type: 'string' },
      diff: { type: 'boolean' }, kind: { type: 'string' }, 'write-baseline': { type: 'boolean' },
      help: { type: 'boolean' },
    },
    allowPositionals: command === 'explain',
  });
  if (values.help) { io.out(USAGE); return 0; }
  const root = resolvePath(io.cwd, values.root ?? '.');
  const catalog = (): ReturnType<typeof loadCatalog> => loadCatalog(STANDARDS_PKG);

  if (command === 'init') {
    const sd = standardsDir(root);
    const profile = detectProfile(root);
    const files: [string, string][] = [
      ['profile.yaml', stringify(profile)],
      ['policy.yaml', stringify(initPolicy(root))],
      ['domain.yaml', readFileSync(join(STANDARDS_PKG, 'templates', 'domain.yaml'), 'utf8')],
    ];
    for (const [name, content] of files) {
      io.out(`${writeIfMissing(join(sd, name), content) ? 'created' : 'kept'} .standards/${name}`);
    }
    const { changed } = writeInstructions(root, catalog(), readProfile(root));
    io.out(`${changed ? 'updated' : 'kept'} AGENTS.md`);
    io.out('Next: review .standards/profile.yaml, then run `zs profile --confirm`.');
    return 0;
  }

  if (command === 'explain') {
    const id = positionals[0]?.trim().toUpperCase();
    if (!id) { io.err(`explain needs a rule ID, for example \`zs explain SEC-001\`.\n${USAGE}`); return 1; }
    const lines = explain(id, catalog(), () => (existsSync(standardsDir(root)) ? readDomain(root) : null));
    if (!lines) { io.err(`Unknown rule: ${id}`); return 1; }
    io.out(lines.join('\n'));
    return 0;
  }

  if (!existsSync(standardsDir(root))) { io.err(NO_STANDARDS); return 1; }

  if (command === 'profile') {
    const profile = readProfile(root);
    if (values.confirm) {
      writeYamlFile(join(standardsDir(root), 'profile.yaml'), { ...profile, confirmed: true });
      io.out('Profile confirmed.');
    } else {
      io.out(stringify(profile).trimEnd());
    }
    return 0;
  }

  if (command === 'generate') {
    const { changed } = writeInstructions(root, catalog(), readProfile(root));
    io.out(changed ? 'AGENTS.md updated.' : 'AGENTS.md already up to date.');
    return 0;
  }

  if (command === 'brief') {
    if (!values.paths && !values.diff) {
      io.err(`brief needs --paths a,b or --diff.\n${USAGE}`);
      return 1;
    }
    if (values.kind && !KINDS.includes(values.kind as ChangeKind)) {
      io.err(`Invalid --kind "${values.kind}". Use one of: ${KINDS.join(', ')}.`);
      return 1;
    }
    const raw = values.paths ? values.paths.split(',').map((p) => p.trim()).filter(Boolean) : gitPaths(root);
    const paths = normalizePaths(root, raw);
    const profile = readProfile(root);
    if (!profile.confirmed) {
      io.err('Profile not confirmed: review .standards/profile.yaml, then run `zs profile --confirm`.');
    }
    const res = resolve(catalog(), profile, readDomain(root), readPolicy(root),
      { paths, kind: values.kind as ChangeKind | undefined });
    io.out(renderBrief(res));
    return 0;
  }

  // check
  const cat = catalog();
  const policy = readPolicy(root);
  const domain = readDomain(root);
  const baseline = readBaseline(root);
  const report = runCheck(root, { catalog: cat, policy, domain, baseline, now: new Date() });
  if (values['write-baseline']) {
    writeBaseline(root, report);
    io.out(`Baseline written: ${new Set(report.findings.map((f) => f.key)).size} findings`);
    return 0;
  }
  const fresh = report.findings.filter((f) => !f.baselined && !f.waived);
  const runs = new Map(policy.checks.map((c) => [c.id, c.run]));
  io.out('New:');
  for (const f of fresh) {
    const severity = cat.byId.get(f.ruleId)?.severity ?? (f.blocking ? 'blocking' : 'warning');
    io.out(`- ${f.ruleId} [${severity}] ${f.source}`);
    for (const l of f.message.split('\n').slice(-5)) io.out(`    ${l}`);
    const rerun = runs.get(f.source);
    if (rerun !== undefined) io.out(`    re-run: ${rerun}`);
  }
  io.out(`Baselined: ${report.findings.filter((f) => f.baselined).length}`);
  io.out(`Waived: ${report.findings.filter((f) => f.waived).length}`);
  for (const e of report.errors) io.out(`Error: ${e}`);
  return report.exitCode;
}

export async function main(argv: string[], io?: Partial<IO>): Promise<number> {
  const full: IO = {
    out: io?.out ?? ((s) => process.stdout.write(`${s}\n`)),
    err: io?.err ?? ((s) => process.stderr.write(`${s}\n`)),
    cwd: io?.cwd ?? process.cwd(),
  };
  try {
    return await run(argv, full);
  } catch (e) {
    full.err(formatError(e));
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
