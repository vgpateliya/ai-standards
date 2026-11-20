import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import { main } from '../src/cli.js';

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
});
