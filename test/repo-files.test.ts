import { describe, it, expect } from 'vitest';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import {
  standardsDir, readPolicy, readDomain, readProfile, readBaseline,
  writeIfMissing, defaultPolicy, DEFAULT_RISK_PATHS,
} from '../src/repo-files.js';
import { YamlFileError } from '../src/yaml-file.js';

const tmp = () => mkdtempSync(join(tmpdir(), 'zs-rf-'));
const withStd = (files: Record<string, string>) => {
  const root = tmp();
  mkdirSync(standardsDir(root));
  for (const [n, c] of Object.entries(files)) writeFileSync(join(standardsDir(root), n), c);
  return root;
};

describe('writeIfMissing', () => {
  it('does not overwrite and creates parent folders', () => {
    const root = tmp();
    const f = join(root, 'a', 'b', 'x.txt');
    expect(writeIfMissing(f, 'one')).toBe(true);
    expect(writeIfMissing(f, 'two')).toBe(false);
    expect(readFileSync(f, 'utf8')).toBe('one');
  });
});

describe('defaultPolicy', () => {
  const now = new Date('2026-01-15T10:00:00Z');
  it('maps present scripts only', () => {
    const p = defaultPolicy({ lint: 'eslint .', test: 'vitest', build: 'tsc' }, now);
    expect(p.checks).toEqual([
      { id: 'lint', run: 'npm run lint', rules: ['CODE-002'] },
      { id: 'test', run: 'npm run test', rules: ['TEST-001'] },
    ]);
    expect(p.standards).toBe('0.1.0');
    expect(p.adoption).toBe('observe');
    expect(p.observeUntil).toBe('2026-02-14');
    expect(p.risk?.paths).toEqual(DEFAULT_RISK_PATHS);
  });
  it('maps typecheck to CODE-001', () => {
    expect(defaultPolicy({ typecheck: 'tsc' }, now).checks).toEqual([
      { id: 'typecheck', run: 'npm run typecheck', rules: ['CODE-001'] },
    ]);
  });
});

describe('readers', () => {
  it('readPolicy on malformed yaml throws YamlFileError naming policy.yaml', () => {
    const root = withStd({ 'policy.yaml': 'a: [unclosed' });
    expect(() => readPolicy(root)).toThrow(YamlFileError);
    expect(() => readPolicy(root)).toThrow(/policy\.yaml/);
  });
  it('readPolicy on missing file throws YamlFileError', () => {
    expect(() => readPolicy(tmp())).toThrow(YamlFileError);
  });
  it('readProfile reads profile.yaml', () => {
    const root = withStd({ 'profile.yaml': 'version: 1\nlanguage: typescript\napps: []\ndeclared: {}\nconfirmed: false\n' });
    expect(readProfile(root).language).toBe('typescript');
  });
  it('readDomain fills missing lists', () => {
    const root = withStd({ 'domain.yaml': 'glossary: {}\n' });
    expect(readDomain(root)).toMatchObject({ entities: [], roles: [], rules: [] });
  });
  it('readDomain tolerates an empty file', () => {
    const root = withStd({ 'domain.yaml': '' });
    expect(readDomain(root)).toMatchObject({ entities: [], roles: [], rules: [] });
  });
});

describe('readBaseline', () => {
  it('returns empty set when missing', () => {
    expect(readBaseline(tmp()).size).toBe(0);
  });
  it('reads findings', () => {
    const root = withStd({ 'baseline.json': '{"findings":["eslint:CODE-002","tsc:CODE-001"]}' });
    expect([...readBaseline(root)]).toEqual(['eslint:CODE-002', 'tsc:CODE-001']);
  });
  it('throws naming the file on malformed JSON', () => {
    const root = withStd({ 'baseline.json': '{nope' });
    expect(() => readBaseline(root)).toThrow(/baseline\.json/);
  });
});

describe('templates', () => {
  const tpl = (n: string) => readFileSync(fileURLToPath(new URL(`../standards/templates/${n}`, import.meta.url)), 'utf8');
  it('domain template parses to the empty shape', () => {
    expect(parse(tpl('domain.yaml'))).toEqual({ entities: [], roles: [], glossary: {}, rules: [] });
  });
  it('policy template is valid YAML and mentions zs init', () => {
    expect(() => parse(tpl('policy.yaml'))).not.toThrow();
    expect(tpl('policy.yaml')).toMatch(/zs init/);
  });
});
