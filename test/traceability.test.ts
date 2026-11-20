import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkTraceability } from '../src/traceability.js';
import type { Domain, DomainRule } from '../src/types.js';

const dom = (...rules: DomainRule[]): Domain => ({ entities: [], roles: [], rules });
const rule = (over: Partial<DomainRule>): DomainRule => ({
  id: 'BIZ-001', statement: 's', class: 'mandatory', status: 'confirmed', ...over,
});
const repo = (files: Record<string, string>): string => {
  const root = mkdtempSync(join(tmpdir(), 'zs-trace-'));
  for (const [f, c] of Object.entries(files)) {
    mkdirSync(join(root, f, '..'), { recursive: true });
    writeFileSync(join(root, f), c);
  }
  return root;
};

describe('checkTraceability', () => {
  it('traceability: verified when test file mentions the id and is reviewed', () => {
    const root = repo({ 't.test.ts': "it('BIZ-001 works')" });
    const d = dom(rule({ verified_by: [{ type: 'test', ref: 't.test.ts', reviewed: true }] }));
    expect(checkTraceability(root, d)).toEqual([]);
  });
  it('reports id-not-in-file', () => {
    const root = repo({ 't.test.ts': 'nothing' });
    const d = dom(rule({ verified_by: [{ type: 'test', ref: 't.test.ts', reviewed: true }] }));
    expect(checkTraceability(root, d)).toEqual([{ ruleId: 'BIZ-001', problem: 'id-not-in-file' }]);
  });
  it('reports not-reviewed', () => {
    const root = repo({ 't.test.ts': 'BIZ-001' });
    const d = dom(rule({ verified_by: [{ type: 'test', ref: 't.test.ts', reviewed: false }] }));
    expect(checkTraceability(root, d)).toEqual([{ ruleId: 'BIZ-001', problem: 'not-reviewed' }]);
  });
  it('reports missing-file and no-verification', () => {
    const root = repo({});
    const d = dom(
      rule({ verified_by: [{ type: 'policy', ref: 'nope.md', reviewed: true }] }),
      rule({ id: 'BIZ-002' }),
    );
    expect(checkTraceability(root, d)).toEqual([
      { ruleId: 'BIZ-001', problem: 'missing-file' },
      { ruleId: 'BIZ-002', problem: 'no-verification' },
    ]);
  });
  it('review entries need no file', () => {
    const d = dom(rule({ verified_by: [{ type: 'review', ref: 'PR-1', reviewed: true }] }));
    expect(checkTraceability(repo({}), d)).toEqual([]);
  });
  it('ignores draft and recommended rules', () => {
    const d = dom(rule({ status: 'draft' }), rule({ id: 'BIZ-002', class: 'recommended' }));
    expect(checkTraceability(repo({}), d)).toEqual([]);
  });
  it('a bad entry is missing-file and does not hide other rules', () => {
    const root = repo({ 'dir/x.txt': 'BIZ-003', 'ok.test.ts': 'BIZ-003' });
    const d = dom(
      rule({ verified_by: [{ type: 'test', ref: 'dir', reviewed: true }] }),
      rule({ id: 'BIZ-002', verified_by: [{ type: 'test', reviewed: true } as never, null as never] }),
      rule({ id: 'BIZ-003', verified_by: [{ type: 'test', ref: 'ok.test.ts', reviewed: false }] }),
    );
    expect(checkTraceability(root, d)).toEqual([
      { ruleId: 'BIZ-001', problem: 'missing-file' },
      { ruleId: 'BIZ-002', problem: 'missing-file' },
      { ruleId: 'BIZ-003', problem: 'not-reviewed' },
    ]);
  });
  it('a ref outside the repo is missing-file', () => {
    const outside = repo({ 'secret.txt': 'BIZ-001' });
    const root = repo({});
    const d = dom(
      rule({ verified_by: [{ type: 'policy', ref: join('..', basename(outside), 'secret.txt'), reviewed: true }] }),
      rule({ id: 'BIZ-002', verified_by: [{ type: 'policy', ref: join(outside, 'secret.txt'), reviewed: true }] }),
    );
    expect(checkTraceability(root, d)).toEqual([
      { ruleId: 'BIZ-001', problem: 'missing-file' },
      { ruleId: 'BIZ-002', problem: 'missing-file' },
    ]);
  });
});
