import { describe, it, expect } from 'vitest';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { detectProfile } from '../src/detect.js';

const fx = (n: string) => fileURLToPath(new URL(`./fixtures/${n}`, import.meta.url));

describe('detectProfile', () => {
  it('detects express + prisma backend', () => {
    const p = detectProfile(fx('repo-express-prisma'));
    expect(p.apps).toHaveLength(1);
    expect(p.apps[0].path).toBe('.');
    expect(p.apps[0].tags).toEqual(expect.arrayContaining(['backend', 'express', 'prisma', 'postgres', 'zod']));
    expect(p.apps[0].frameworks.express).toBe('^4.19.0');
    expect(p.language).toBe('typescript');
    expect(p.node).toBe('>=20');
    expect(p.confirmed).toBe(false);
    expect(p.declared).toEqual({});
  });

  it('finds a nested app when root has no package.json', () => {
    const p = detectProfile(fx('repo-nested-next'));
    expect(p.apps).toHaveLength(1);
    expect(p.apps[0].path).toBe('package');
    expect(p.apps[0].tags).toEqual(expect.arrayContaining(['frontend', 'next', 'mui']));
    expect(p.language).toBe('javascript');
  });

  it('tags a frontend that uses the Stripe.js client as payments', () => {
    const root = mkdtempSync(join(tmpdir(), 'zs-detect-'));
    writeFileSync(join(root, 'package.json'),
      JSON.stringify({ dependencies: { react: '^19.0.0', '@stripe/stripe-js': '^4.0.0' } }));
    expect(detectProfile(root).apps[0].tags).toContain('payments');
  });

  it('python repo returns language python and no apps', () => {
    const p = detectProfile(fx('repo-python'));
    expect(p.apps.length).toBe(0);
    expect(p.language).toBe('python');
  });
});

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'zs-detect-'));
  for (const [f, c] of Object.entries(files)) {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    writeFileSync(join(root, f), c);
  }
  return root;
}
const pkg = (deps: Record<string, string>, extra: object = {}) => JSON.stringify({ dependencies: deps, ...extra });

describe('detectProfile edge cases', () => {
  it('throws an error naming a malformed package.json', () => {
    const root = repo({ 'package.json': '{ nope' });
    expect(() => detectProfile(root)).toThrow(/package\.json/);
  });

  it('reads .nvmrc and strips the leading v', () => {
    const root = repo({ 'package.json': pkg({}), '.nvmrc': 'v20.11.0\n' });
    expect(detectProfile(root).node).toBe('20.11.0');
  });

  it('skips node_modules and dot-folders in the one-level scan', () => {
    const root = repo({
      'node_modules/x/package.json': pkg({}), 'node_modules/package.json': pkg({}),
      '.hidden/package.json': pkg({}), 'app/package.json': pkg({ vue: '^3.0.0' }),
    });
    expect(detectProfile(root).apps.map((a) => a.path)).toEqual(['app']);
  });

  it('returns two nested apps sorted by path', () => {
    const root = repo({ 'web/package.json': pkg({ react: '^18' }), 'api/package.json': pkg({ express: '^4' }) });
    expect(detectProfile(root).apps.map((a) => a.path)).toEqual(['api', 'web']);
  });

  it('expands npm workspaces alongside the root app', () => {
    const root = repo({
      'package.json': pkg({}, { workspaces: ['apps/*'] }),
      'apps/web/package.json': pkg({ next: '^14' }),
      'apps/api/package.json': pkg({ express: '^4' }),
    });
    const apps = detectProfile(root).apps;
    expect(apps.map((a) => a.path)).toEqual(['.', 'apps/api', 'apps/web']);
    expect(apps[1].tags).toEqual(expect.arrayContaining(['backend', 'express']));
    expect(apps[2].tags).toEqual(expect.arrayContaining(['frontend', 'next']));
  });

  it('expands pnpm-workspace.yaml packages', () => {
    const root = repo({
      'package.json': pkg({}),
      'pnpm-workspace.yaml': "packages:\n  - 'packages/*'\n",
      'packages/ui/package.json': pkg({ react: '^18' }),
    });
    expect(detectProfile(root).apps.map((a) => a.path)).toEqual(['.', 'packages/ui']);
  });
});
