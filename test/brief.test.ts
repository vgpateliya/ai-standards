import { describe, expect, it } from 'vitest';
import { renderBrief } from '../src/brief.js';
import type { Resolution, Rule } from '../src/types.js';

const mk = (i: number, cls: Rule['class']): Rule => ({
  id: `X-${String(i).padStart(3, '0')}`, title: `Title ${i}`, class: cls, level: 'technology',
  severity: 'blocking', waivable: true, enforce: { by: 'review' }, why: 'w', do: `Do ${i}`, source: 's',
});
const base = (rules: Rule[]): Resolution => ({
  path: 'large', reasons: ['kind module', 'touches auth'], tags: ['backend'], rules, business: [], checks: ['lint'],
});

describe('renderBrief', () => {
  it('brief stays within 40 lines with 100 rules and keeps every mandatory rule', () => {
    const rules = [
      ...Array.from({ length: 10 }, (_, i) => mk(i, 'mandatory')),
      ...Array.from({ length: 90 }, (_, i) => mk(100 + i, i % 2 ? 'recommended' : 'contextual')),
    ];
    const out = renderBrief(base(rules));
    expect(out.split('\n').length).toBeLessThanOrEqual(40);
    for (let i = 0; i < 10; i++) expect(out).toContain(`X-${String(i).padStart(3, '0')} [blocking]`);
    expect(out).toMatch(/^Also applies: X-1\d\d(, X-1\d\d)+ \(run zs explain <ID>\)$/m);
    expect(out.split('\n').at(-1)).toBe('Checks: lint');
  });
  it('keeps every mandatory rule even when over 40 lines', () => {
    const rules = Array.from({ length: 60 }, (_, i) => mk(i, 'mandatory'));
    const out = renderBrief(base(rules));
    for (const r of rules) expect(out).toContain(r.id);
  });
  it('brief lists business rules first', () => {
    const res = base([mk(1, 'mandatory'), mk(2, 'recommended')]);
    res.business = [{ id: 'BIZ-001', statement: 'Refunds need approval', class: 'mandatory', status: 'confirmed' }];
    const lines = renderBrief(res).split('\n');
    expect(lines[0]).toBe('Brief: large change (kind module; touches auth)');
    expect(lines[1]).toBe('Tags: backend');
    expect(lines[2]).toBe('Business rules:');
    expect(lines[3]).toBe('- BIZ-001: Refunds need approval');
    expect(lines[4]).toBe('Mandatory:');
    expect(lines[5]).toBe('- X-001 [blocking] Title 1 — Do 1');
    expect(lines[6]).toBe('Recommended:');
    expect(lines[7]).toBe('- X-002 Title 2');
  });
  it('renders none for empty tags and checks', () => {
    const out = renderBrief({ ...base([]), tags: [], checks: [] });
    expect(out).toBe('Brief: large change (kind module; touches auth)\nTags: none\nChecks: none');
  });
  it('says small change once', () => {
    const out = renderBrief({ ...base([]), path: 'small', reasons: ['small change'] });
    expect(out.split('\n')[0]).toBe('Brief: small change');
  });
});
