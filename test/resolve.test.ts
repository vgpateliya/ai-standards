import { describe, it, expect } from 'vitest';
import { fileURLToPath } from 'node:url';
import { normalizePaths, classifyChange, resolve, tagsInPlay } from '../src/resolve.js';
import { loadCatalog } from '../src/catalog.js';
import type { Catalog, Domain, Policy, Profile, Rule } from '../src/types.js';

const rule = (id: string, extra: Partial<Rule> = {}): Rule => ({
  id, title: id, class: 'recommended', level: 'job', severity: 'warning', waivable: true,
  enforce: { by: 'review' }, why: 'w', do: 'd', source: 'test', ...extra,
});
const catalogOf = (rules: Rule[]): Catalog => ({ rules, byId: new Map(rules.map((r) => [r.id, r])) });
const policy = (extra: Partial<Policy> = {}): Policy => ({
  standards: '1', adoption: 'guide', checks: [{ id: 'lint', run: 'npm run lint', rules: [] }], ...extra,
});
const domain: Domain = { entities: [], roles: [], rules: [] };
const profile = (extra: Partial<Profile> = {}): Profile => ({
  version: 1, language: 'typescript', confirmed: true, declared: {},
  apps: [
    { path: 'api', tags: ['backend', 'express'], frameworks: {} },
    { path: 'web', tags: ['frontend', 'react'], frameworks: {} },
  ], ...extra,
});

describe('normalizePaths', () => {
  it('normalizes ./, absolute and backslash paths', () => {
    expect(normalizePaths('/repo', ['./a/b.ts', '/repo/c/d.ts', 'e\\f.ts', '', 'a/b.ts', '/other/x.ts']))
      .toEqual(['a/b.ts', 'c/d.ts', 'e/f.ts', '/other/x.ts']);
  });
});

describe('classifyChange', () => {
  it('auth middleware change is large even with one file', () => {
    const r = classifyChange({ paths: ['src/middleware/auth.ts'] }, policy({ risk: { paths: ['**/middleware/**'] } }));
    expect(r.path).toBe('large');
    expect(r.reasons).toEqual(['touches src/middleware/auth.ts (risk)']);
  });
  it('uses default risk paths when policy has none', () => {
    expect(classifyChange({ paths: ['src/auth/x.ts'] }, policy()).path).toBe('large');
  });
  it('treats a root middleware file (Next.js style) as risky by default', () => {
    expect(classifyChange({ paths: ['src/middleware.ts'] }, policy()).path).toBe('large');
    expect(classifyChange({ paths: ['middleware.js'] }, policy()).path).toBe('large');
  });
  it('classifies by kind and file count', () => {
    expect(classifyChange({ paths: ['a.ts'], kind: 'module' }, policy())).toEqual({ path: 'large', reasons: ['kind module'] });
    expect(classifyChange({ paths: ['a.ts'], kind: 'endpoint' }, policy())).toEqual({ path: 'medium', reasons: ['kind endpoint'] });
    expect(classifyChange({ paths: ['a', 'b', 'c', 'd'] }, policy())).toEqual({ path: 'medium', reasons: ['4 files'] });
    expect(classifyChange({ paths: ['a.ts'] }, policy())).toEqual({ path: 'small', reasons: ['small change'] });
  });
});

describe('resolve', () => {
  it("frontend rules don't load for a backend-only change", () => {
    const cat = catalogOf([rule('SEC-001'), rule('FE-001', { tags: ['frontend'] }), rule('API-001', { tags: ['backend'] })]);
    const r = resolve(cat, profile(), domain, policy(), { paths: ['api/src/x.ts'] });
    expect(r.rules.map((x) => x.id)).toEqual(['API-001', 'SEC-001']);
    expect(r.tags).toEqual(['backend', 'express']);
    expect(r.checks).toEqual(['lint']);
  });
  it('rule set to off in policy is excluded', () => {
    const cat = catalogOf([rule('SEC-001'), rule('SEC-002')]);
    const r = resolve(cat, profile(), domain, policy({ rules: { 'SEC-002': { level: 'off' } } }), { paths: ['api/x.ts'] });
    expect(r.rules.map((x) => x.id)).toEqual(['SEC-001']);
  });
  it('keeps a non-waivable rule even when policy sets it off', () => {
    const cat = catalogOf([rule('SEC-001', { class: 'mandatory', waivable: false }), rule('SEC-002')]);
    const r = resolve(cat, profile(), domain,
      policy({ rules: { 'SEC-001': { level: 'off' }, 'SEC-002': { level: 'off' } } }), { paths: ['api/x.ts'] });
    expect(r.rules.map((x) => x.id)).toEqual(['SEC-001']);
  });
  it('excludes principle-level rules from the resolution', () => {
    const cat = catalogOf([rule('P-001', { level: 'principle' }), rule('A-001')]);
    expect(resolve(cat, profile(), domain, policy(), { paths: ['api/x.ts'] }).rules.map((x) => x.id)).toEqual(['A-001']);
  });
  it('sorts by class then id, excludes ai level, filters by kind and paths', () => {
    const cat = catalogOf([
      rule('B-001', { class: 'contextual' }), rule('A-002'), rule('A-001', { class: 'mandatory' }),
      rule('AI-001', { level: 'ai', class: 'mandatory' }),
      rule('K-001', { changes: ['endpoint'] }), rule('P-001', { paths: ['**/*.sql'] }),
    ]);
    const r = resolve(cat, profile(), domain, policy(), { paths: ['api/x.ts'], kind: 'page' });
    expect(r.rules.map((x) => x.id)).toEqual(['A-001', 'A-002', 'B-001']);
    const r2 = resolve(cat, profile(), domain, policy(), { paths: ['api/db/x.sql'], kind: 'endpoint' });
    expect(r2.rules.map((x) => x.id)).toEqual(['A-001', 'A-002', 'K-001', 'P-001', 'B-001']);
  });
  it('declared tags and fallback to all apps', () => {
    const cat = catalogOf([rule('S-001', { tags: ['public-seo'] }), rule('M-001', { tags: ['multi-tenant'] })]);
    const p = profile({ declared: { publicSeo: true, multiTenant: true } });
    const be = resolve(cat, p, domain, policy(), { paths: ['api/x.ts'] });
    expect(be.rules.map((x) => x.id)).toEqual(['M-001']);
    const fe = resolve(cat, p, domain, policy(), { paths: ['web/x.ts'] });
    expect(fe.rules.map((x) => x.id)).toEqual(['M-001', 'S-001']);
    const none = resolve(cat, p, domain, policy(), { paths: [] });
    expect(none.tags).toEqual(['backend', 'express', 'frontend', 'multi-tenant', 'public-seo', 'react']);
  });
  it('confirmed business rule with matching path is included; draft is not', () => {
    const d: Domain = { entities: [], roles: [], rules: [
      { id: 'BR-001', statement: 's', class: 'mandatory', status: 'confirmed', paths: ['api/orders/**'] },
      { id: 'BR-002', statement: 's', class: 'mandatory', status: 'draft', paths: ['api/orders/**'] },
      { id: 'BR-003', statement: 's', class: 'mandatory', status: 'confirmed' },
      { id: 'BR-004', statement: 's', class: 'mandatory', status: 'confirmed', paths: ['web/**'] },
    ] };
    const small = resolve(catalogOf([]), profile(), d, policy(), { paths: ['api/orders/x.ts'] });
    expect(small.business.map((x) => x.id)).toEqual(['BR-001']);
    const large = resolve(catalogOf([]), profile(), d, policy(), { paths: ['api/orders/x.ts'], kind: 'module' });
    expect(large.business.map((x) => x.id)).toEqual(['BR-001', 'BR-003']);
  });
  it('backend-only change on an express app returns SEC-001 and no FE- rules (real catalog)', () => {
    const cat = loadCatalog(fileURLToPath(new URL('../standards', import.meta.url)));
    const p = profile({ apps: [{ path: '.', tags: ['backend', 'express'], frameworks: {} }] });
    const ids = resolve(cat, p, domain, policy(), { paths: ['src/routes/x.ts'] }).rules.map((x) => x.id);
    expect(ids).toContain('SEC-001');
    expect(ids.some((i) => i.startsWith('FE-'))).toBe(false);
  });
});

describe('tagsInPlay', () => {
  it('adds public-seo only with a frontend app and multi-tenant for any app', () => {
    const p = profile({ declared: { publicSeo: true, multiTenant: true } });
    expect(tagsInPlay(p)).toEqual(['backend', 'express', 'frontend', 'multi-tenant', 'public-seo', 'react']);
    expect(tagsInPlay(p, [p.apps[0]])).toEqual(['backend', 'express', 'multi-tenant']);
    expect(tagsInPlay(profile())).toEqual(['backend', 'express', 'frontend', 'react']);
    expect(tagsInPlay(p, [])).toEqual([]);
  });
});
