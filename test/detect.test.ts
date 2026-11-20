import { describe, it, expect } from 'vitest';
import { fileURLToPath } from 'node:url';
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

  it('python repo returns language python and no apps', () => {
    const p = detectProfile(fx('repo-python'));
    expect(p.apps.length).toBe(0);
    expect(p.language).toBe('python');
  });
});
