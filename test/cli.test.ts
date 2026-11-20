import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import { main, formatError, gitPaths } from '../src/cli.js';
import { CatalogError } from '../src/catalog.js';

const fixture = fileURLToPath(new URL('./fixtures/repo-express-prisma', import.meta.url));
let root: string;
let out: string[];
let err: string[];
const run = (...argv: string[]) => main(argv, { out: (s) => out.push(s), err: (s) => err.push(s), cwd: root });

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'zs-cli-'));
  cpSync(fixture, root, { recursive: true });
  out = []; err = [];
});

describe('cli', () => {
  it('init then init again keeps edited files', async () => {
    expect(await run('init')).toBe(0);
    expect(out.join('\n')).toContain('created');
    const file = join(root, '.standards', 'profile.yaml');
    writeFileSync(file, `${readFileSync(file, 'utf8')}# edited\n`);
    out = [];
    expect(await run('init')).toBe(0);
    expect(readFileSync(file, 'utf8')).toContain('# edited');
    expect(out.join('\n')).toContain('kept');
    expect(out.join('\n')).toContain('zs profile --confirm');
  });

  it('brief prints a brief for given paths', async () => {
    await run('init');
    out = []; err = [];
    expect(await run('brief', '--paths', 'src/routes/a.ts')).toBe(0);
    expect(out.join('\n')).toContain('SEC-001');
    expect(err.join('\n')).toContain('Profile not confirmed');
    expect(out.join('\n')).not.toContain('not confirmed');
  });

  it('check in observe mode exits 0', async () => {
    const pkg = join(root, 'package.json');
    const json = JSON.parse(readFileSync(pkg, 'utf8'));
    json.scripts = { typecheck: 'exit 2' };
    writeFileSync(pkg, JSON.stringify(json));
    await run('init');
    out = [];
    expect(await run('check')).toBe(0);
    expect(out.join('\n')).toContain('New:');
    expect(out.join('\n')).toContain('CODE-001');
  });

  it('prints a one-line error for malformed policy.yaml and exits 1', async () => {
    await run('init');
    writeFileSync(join(root, '.standards', 'policy.yaml'), 'a: [unclosed\n');
    err = [];
    expect(await run('check')).toBe(1);
    const text = err.join('\n').trim();
    expect(text.split('\n')).toHaveLength(1);
    expect(text).toContain('policy.yaml');
    expect(text).not.toContain('    at ');
  });

  it('requires init first', async () => {
    expect(await run('brief', '--paths', 'a.ts')).toBe(1);
    expect(err.join('')).toContain('No .standards folder: run `zs init` first.');
  });

  it('profile --confirm sets confirmed', async () => {
    await run('init');
    out = [];
    expect(await run('profile', '--confirm')).toBe(0);
    expect(out.join('\n')).toContain('Profile confirmed.');
    expect(readFileSync(join(root, '.standards', 'profile.yaml'), 'utf8')).toContain('confirmed: true');
  });

  it('prints usage for --help and unknown commands', async () => {
    expect(await run('--help')).toBe(0);
    expect(out.join('\n')).toContain('init');
    expect(await run('nope')).toBe(1);
    expect(err.join('\n')).toContain('Usage');
  });

  const failingScript = () => {
    const pkg = join(root, 'package.json');
    const json = JSON.parse(readFileSync(pkg, 'utf8'));
    json.scripts = { typecheck: 'exit 2' };
    writeFileSync(pkg, JSON.stringify(json));
  };
  const setEnforce = () => {
    const f = join(root, '.standards', 'policy.yaml');
    writeFileSync(f, readFileSync(f, 'utf8').replace('adoption: observe', 'adoption: enforce'));
  };

  it('init writes AGENTS.md, CLAUDE.md, policy.yaml and domain.yaml', async () => {
    await run('init');
    for (const f of ['AGENTS.md', 'CLAUDE.md', '.standards/policy.yaml', '.standards/domain.yaml', '.standards/profile.yaml']) {
      expect(existsSync(join(root, f)), f).toBe(true);
    }
    expect(readFileSync(join(root, 'CLAUDE.md'), 'utf8')).toContain('@AGENTS.md');
  });

  it('enforce mode exits 1 on a new blocking failure', async () => {
    failingScript();
    await run('init');
    setEnforce();
    out = [];
    expect(await run('check')).toBe(1);
    expect(out.join('\n')).toContain('CODE-001 [blocking]');
  });

  it('--write-baseline writes the baseline so enforce then exits 0', async () => {
    failingScript();
    await run('init');
    setEnforce();
    out = [];
    expect(await run('check', '--write-baseline')).toBe(0);
    expect(out.join('\n')).toMatch(/Baseline written: [1-9]\d* findings/);
    expect(existsSync(join(root, '.standards', 'baseline.json'))).toBe(true);
    out = [];
    expect(await run('check')).toBe(0);
    expect(out.join('\n')).toMatch(/Baselined: [1-9]/);
  });

  it('generate rewrites the managed block through the CLI', async () => {
    await run('init');
    const f = join(root, 'AGENTS.md');
    writeFileSync(f, readFileSync(f, 'utf8').replace(/- AI-001:.*\n/, ''));
    expect(await run('generate')).toBe(0);
    expect(readFileSync(f, 'utf8')).toContain('- AI-001:');
  });

  it('brief rejects an invalid --kind and a missing --paths/--diff', async () => {
    await run('init');
    err = [];
    expect(await run('brief', '--paths', 'a.ts', '--kind', 'bogus')).toBe(1);
    expect(err.join('\n')).toContain('Invalid --kind');
    err = [];
    expect(await run('brief')).toBe(1);
    expect(err.join('\n')).toContain('--paths');
  });

  it('formats a catalog error as a header plus one problem per line', () => {
    const e = new CatalogError(['a.yaml: bad id', 'b.yaml: dup']);
    expect(formatError(e)).toBe('Standards catalog is invalid:\na.yaml: bad id\nb.yaml: dup');
  });

  it('init points checks at the app folder when only a subfolder has package.json', async () => {
    root = mkdtempSync(join(tmpdir(), 'zs-nested-'));
    mkdirSync(join(root, 'package'));
    writeFileSync(join(root, 'package', 'package.json'),
      JSON.stringify({ name: 'web', scripts: { lint: 'eslint .', test: 'vitest run' } }));
    expect(await run('init')).toBe(0);
    const policy = readFileSync(join(root, '.standards', 'policy.yaml'), 'utf8');
    expect(policy).toContain('run: npm --prefix package run lint');
    expect(policy).toContain('run: npm --prefix package run test');
  });

  it('brief --diff outside a git repo says to use --paths', async () => {
    await run('init');
    out = []; err = [];
    expect(await run('brief', '--diff')).toBe(1);
    expect(err.join('\n')).toBe('--diff needs a git repository: use --paths a,b instead.');
  });

  describe('--diff with git', () => {
    const git = (cwd: string, ...args: string[]) =>
      execFileSync('git', args, { cwd, stdio: 'pipe' });
    const repo = () => {
      const top = mkdtempSync(join(tmpdir(), 'zs-git-'));
      git(top, 'init', '-q');
      git(top, 'config', 'user.email', 't@example.com');
      git(top, 'config', 'user.name', 't');
      return top;
    };

    it('uses root-relative paths when --root is a subfolder', async () => {
      const top = repo();
      const sub = join(top, 'pkg');
      mkdirSync(join(sub, 'src'), { recursive: true });
      writeFileSync(join(sub, 'package.json'), '{"name":"x"}');
      writeFileSync(join(sub, 'src', 'a.ts'), 'a');
      git(top, 'add', '.');
      git(top, 'commit', '-qm', 'init');
      writeFileSync(join(sub, 'src', 'a.ts'), 'changed');
      writeFileSync(join(sub, 'src', 'b.ts'), 'new');
      root = sub;
      expect(gitPaths(sub).sort()).toEqual(['src/a.ts', 'src/b.ts']);
      await run('init');
      out = [];
      expect(await run('brief', '--diff')).toBe(0);
      const text = out.join('\n');
      expect(text).toContain('Brief:');
    });

    it('works in a repo with no commits', async () => {
      const top = repo();
      writeFileSync(join(top, 'package.json'), '{"name":"x"}');
      writeFileSync(join(top, 'staged.ts'), 's');
      git(top, 'add', 'staged.ts');
      writeFileSync(join(top, 'loose.ts'), 'l');
      root = top;
      expect(gitPaths(top).sort()).toEqual(['loose.ts', 'package.json', 'staged.ts']);
      await run('init');
      out = []; err = [];
      expect(await run('brief', '--diff')).toBe(0);
      expect(err.join('\n')).not.toContain('failed');
    });
  });

  const writePolicy = (text: string) => writeFileSync(join(root, '.standards', 'policy.yaml'), text);

  it('check prints the rule, real severity, last output lines and the re-run command', async () => {
    await run('init');
    writePolicy([
      'standards: 0.1.0', 'adoption: guide', 'checks:',
      '  - id: t', '    run: "for i in 1 2 3 4 5 6 7; do echo l$i; done; exit 3"', '    rules: [CODE-001, P-001]', '',
    ].join('\n'));
    out = [];
    expect(await run('check')).toBe(0);
    const text = out.join('\n');
    const block = (id: string, sev: string) => [`- ${id} [${sev}] t`,
      '    l3', '    l4', '    l5', '    l6', '    l7',
      '    re-run: for i in 1 2 3 4 5 6 7; do echo l$i; done; exit 3'].join('\n');
    expect(text).toContain(block('CODE-001', 'blocking'));
    expect(text).toContain(block('P-001', 'info'));
  });

  it('check rejects an empty policy.yaml with one line naming the file', async () => {
    await run('init');
    writePolicy('');
    err = [];
    expect(await run('check')).toBe(1);
    expect(err).toHaveLength(1);
    expect(err[0]).toMatch(/policy\.yaml: .*mapping/);
  });

  it('explain prints a catalog rule without a .standards folder', async () => {
    expect(await run('explain', 'SEC-001')).toBe(0);
    const text = out.join('\n');
    expect(text.split('\n')[0]).toMatch(/^SEC-001: \S/);
    for (const s of ['Class: mandatory', 'Level: ', 'Severity: blocking', 'Waivable: no', 'Tags: ',
      'Why: ', 'Do: ', 'Enforce: ', 'Source: standards/rules/security.yaml']) {
      expect(text).toContain(s);
    }
    expect(text).toMatch(/\n(Don't|Fix): /);
  });

  it('explain prints a business rule from domain.yaml', async () => {
    await run('init');
    writeFileSync(join(root, '.standards', 'domain.yaml'), [
      'rules:', '  - id: ORD-001', '    statement: Shipped orders cannot be cancelled.', '    class: mandatory',
      '    status: confirmed', '    paths: [src/orders/**]', '    verified_by:',
      '      - { type: test, ref: test/orders.test.ts, reviewed: true }', ''].join('\n'));
    out = [];
    expect(await run('explain', 'ORD-001')).toBe(0);
    expect(out.join('\n')).toBe([
      'ORD-001: Shipped orders cannot be cancelled.', 'Class: mandatory', 'Status: confirmed',
      'Paths: src/orders/**', 'Verified by:', '- test test/orders.test.ts (reviewed)',
      'Source: .standards/domain.yaml'].join('\n'));
  });

  it('explain rejects an unknown or missing ID', async () => {
    expect(await run('explain', 'NOPE-001')).toBe(1);
    expect(err.join('\n')).toContain('Unknown rule: NOPE-001');
    err = [];
    expect(await run('explain')).toBe(1);
    expect(err.join('\n')).toContain('explain needs a rule ID');
    out = [];
    await run('--help');
    expect(out.join('\n')).toContain('explain <ID>');
  });
});
