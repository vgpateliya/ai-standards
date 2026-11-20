import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runCheck, writeBaseline } from '../src/check.js';
import { readBaseline } from '../src/repo-files.js';
import type { Catalog, Domain, Policy, Rule } from '../src/types.js';

const mk = (id: string, over: Partial<Rule> = {}): Rule => ({
  id, title: id, class: 'mandatory', level: 'job', severity: 'blocking', waivable: true,
  enforce: { by: 'command' }, why: 'w', do: 'd', source: 's', ...over,
});
const rules = [
  mk('CODE-001'), mk('CODE-002', { severity: 'warning', class: 'recommended' }),
  mk('SEC-001', { waivable: false }),
];
const catalog: Catalog = { rules, byId: new Map(rules.map((r) => [r.id, r])) };
const domain: Domain = { entities: [], roles: [], rules: [] };
const NOW = new Date('2026-06-15T10:00:00Z');
const policy = (over: Partial<Policy> = {}): Policy => ({
  standards: '0.1.0', adoption: 'enforce',
  checks: [{ id: 'lint', run: 'npm run lint', rules: ['CODE-001', 'CODE-002'] }], ...over,
});
const root = (): string => mkdtempSync(join(tmpdir(), 'zs-check-'));
const fail = (output = 'boom') => () => ({ code: 1, output });
const base = { catalog, domain, baseline: new Set<string>(), now: NOW };

describe('runCheck', () => {
  it('failing check maps to its rules', () => {
    const output = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join('\n') + '\n\n';
    const r = runCheck(root(), { ...base, policy: policy(), exec: fail(output) });
    expect(r.findings.map((f) => f.key)).toEqual(['lint:CODE-001', 'lint:CODE-002']);
    expect(r.findings[0]).toMatchObject({ ruleId: 'CODE-001', source: 'lint', blocking: true });
    expect(r.findings[1].blocking).toBe(false);
    expect(r.findings[0].message.split('\n')).toHaveLength(20);
    expect(r.findings[0].message.endsWith('line 30')).toBe(true);
    expect(r.exitCode).toBe(1);
  });
  it('passing check yields no findings', () => {
    const r = runCheck(root(), { ...base, policy: policy(), exec: () => ({ code: 0, output: '' }) });
    expect(r).toEqual({ findings: [], errors: [], exitCode: 0 });
  });
  it('missing command becomes a finding, observe exits 0', () => {
    const p = policy({ adoption: 'observe', observeUntil: '2026-07-01' });
    const r = runCheck(root(), { ...base, policy: p, exec: () => ({ code: 127, output: 'sh: nope' }) });
    expect(r.findings[0].message).toBe('command not found: npm run lint (are dependencies installed?)');
    expect(r.exitCode).toBe(0);
    expect(r.errors).toEqual([]);
  });
  it('enforce exits 1 on a new blocking finding and 0 when baselined', () => {
    const p = policy({ checks: [{ id: 'lint', run: 'x', rules: ['CODE-001'] }] });
    expect(runCheck(root(), { ...base, policy: p, exec: fail() }).exitCode).toBe(1);
    const r = runCheck(root(), { ...base, policy: p, exec: fail(), baseline: new Set(['lint:CODE-001']) });
    expect(r.findings[0].baselined).toBe(true);
    expect(r.exitCode).toBe(0);
  });
  it('guide exits 0 even with blocking findings', () => {
    const r = runCheck(root(), { ...base, policy: policy({ adoption: 'guide' }), exec: fail() });
    expect(r.findings.length).toBeGreaterThan(0);
    expect(r.exitCode).toBe(0);
  });
  it('waiver on SEC-001 is rejected', () => {
    const p = policy({
      checks: [{ id: 'sec', run: 'x', rules: ['SEC-001'] }],
      waivers: [{ rule: 'SEC-001', reason: 'r', expires: '2027-01-01', approvedBy: 'a' }],
    });
    const r = runCheck(root(), { ...base, policy: p, exec: fail() });
    expect(r.errors).toEqual(['waiver not allowed for SEC-001']);
    expect(r.findings[0].waived).toBe(false);
    expect(r.exitCode).toBe(1);
  });
  it('reports an error when policy turns off a non-waivable rule', () => {
    const p = policy({ rules: { 'SEC-001': { level: 'off' }, 'CODE-002': { level: 'off' } } });
    const r = runCheck(root(), { ...base, policy: p, exec: () => ({ code: 0, output: '' }) });
    expect(r.errors).toEqual(["rule SEC-001 can't be turned off"]);
  });
  it('valid waiver applies, including on its expiry day', () => {
    const p = policy({
      checks: [{ id: 'lint', run: 'x', rules: ['CODE-001'] }],
      waivers: [{ rule: 'CODE-001', reason: 'r', expires: '2026-06-15', approvedBy: 'a' }],
    });
    const r = runCheck(root(), { ...base, policy: p, exec: fail() });
    expect(r.findings[0].waived).toBe(true);
    expect(r.exitCode).toBe(0);
  });
  it('expired waiver is reported once and not applied', () => {
    const p = policy({
      checks: [{ id: 'lint', run: 'x', rules: ['CODE-001'] }],
      waivers: [{ rule: 'CODE-001', reason: 'r', expires: '2026-06-14', approvedBy: 'a' }],
    });
    const r = runCheck(root(), { ...base, policy: p, exec: fail() });
    expect(r.errors).toEqual(['waiver expired for CODE-001']);
    expect(r.findings[0].waived).toBe(false);
    expect(r.exitCode).toBe(1);
  });
  it('unknown rule id adds an error; enforce exits 1, guide exits 0', () => {
    const p = policy({ checks: [{ id: 'x', run: 'x', rules: ['NOPE-001'] }] });
    const r = runCheck(root(), { ...base, policy: p, exec: fail() });
    expect(r.errors).toEqual(['unknown rule NOPE-001 in check x']);
    expect(r.findings[0].blocking).toBe(false);
    expect(r.exitCode).toBe(1);
    const g = runCheck(root(), { ...base, policy: { ...p, adoption: 'guide' }, exec: fail() });
    expect(g.errors).toEqual(['unknown rule NOPE-001 in check x']);
    expect(g.exitCode).toBe(0);
  });
  it('any config error fails enforce even when no check fails', () => {
    const ok = () => ({ code: 0, output: '' });
    const offSec = policy({ rules: { 'SEC-001': { level: 'off' } } });
    expect(runCheck(root(), { ...base, policy: offSec, exec: ok }).exitCode).toBe(1);
    const waiveSec = policy({ waivers: [{ rule: 'SEC-001', reason: 'r', expires: '2027-01-01', approvedBy: 'a' }] });
    expect(runCheck(root(), { ...base, policy: waiveSec, exec: ok }).exitCode).toBe(1);
    const expired = policy({ waivers: [{ rule: 'CODE-002', reason: 'r', expires: '2026-01-01', approvedBy: 'a' }] });
    expect(runCheck(root(), { ...base, policy: expired, exec: ok }).exitCode).toBe(1);
    expect(runCheck(root(), { ...base, policy: { ...expired, adoption: 'guide' }, exec: ok }).exitCode).toBe(0);
    const d: Domain = { ...domain, rules: [{ id: 'CODE-001', statement: 's', class: 'mandatory', status: 'draft' }] };
    expect(runCheck(root(), { ...base, domain: d, policy: policy(), exec: ok }).exitCode).toBe(1);
  });
  it('invalid and duplicate business rule ids are errors', () => {
    const d: Domain = { ...domain, rules: [
      { id: 'ord-1', statement: 's', class: 'mandatory', status: 'draft' },
      { id: 'ORD-001', statement: 's', class: 'mandatory', status: 'draft' },
      { id: 'ORD-001', statement: 't', class: 'recommended', status: 'draft' }] };
    const r = runCheck(root(), { ...base, domain: d, policy: policy({ checks: [] }) });
    expect(r.errors).toEqual([
      'business rule id "ord-1" must look like ABC-001', 'business rule ORD-001 is duplicated']);
    expect(r.exitCode).toBe(1);
    expect(runCheck(root(), { ...base, domain: d, policy: policy({ checks: [], adoption: 'guide' }) }).exitCode).toBe(0);
  });
  it('a baseline never hides a non-waivable rule', () => {
    const p = policy({ checks: [{ id: 'sec', run: 'x', rules: ['SEC-001', 'CODE-001'] }] });
    const r = runCheck(root(), { ...base, policy: p, exec: fail(),
      baseline: new Set(['sec:SEC-001', 'sec:CODE-001']) });
    expect(r.findings.map((f) => [f.ruleId, f.baselined])).toEqual([['SEC-001', false], ['CODE-001', true]]);
    expect(r.exitCode).toBe(1);
  });
  it('drops the npm banner and blank lines from the message', () => {
    const output = '\n> pkg@1.0.0 lint\n> eslint .\n\nsrc/a.ts 1:1 error bad\n\n1 problem\n';
    const r = runCheck(root(), { ...base, policy: policy(), exec: fail(output) });
    expect(r.findings[0].message).toBe('src/a.ts 1:1 error bad\n1 problem');
  });
  it('says the exit code when a failing check prints nothing useful', () => {
    const r = runCheck(root(), { ...base, policy: policy(), exec: () => ({ code: 2, output: '\n> pkg@1.0.0 lint\n> exit 2\n' }) });
    expect(r.findings[0].message).toBe('exited with code 2 and no output');
  });
  it('domain rule ids are known; mandatory ones block', () => {
    const d: Domain = { ...domain, rules: [
      { id: 'BIZ-001', statement: 's', class: 'mandatory', status: 'draft' },
      { id: 'BIZ-002', statement: 's', class: 'recommended', status: 'draft' }] };
    const p = policy({ checks: [{ id: 't', run: 'x', rules: ['BIZ-001', 'BIZ-002'] }] });
    const r = runCheck(root(), { ...base, domain: d, policy: p, exec: fail() });
    expect(r.errors).toEqual([]);
    expect(r.findings.map((f) => f.blocking)).toEqual([true, false]);
  });
  it('domain id colliding with a catalog rule is an error', () => {
    const d: Domain = { ...domain, rules: [
      { id: 'CODE-001', statement: 's', class: 'mandatory', status: 'draft' }] };
    const r = runCheck(root(), { ...base, domain: d, policy: policy({ checks: [] }) });
    expect(r.errors).toEqual(['business rule CODE-001 collides with a catalog rule']);
  });
  it('observe period ended is reported and treated as guide', () => {
    const p = policy({ adoption: 'observe', observeUntil: '2026-06-14' });
    const r = runCheck(root(), { ...base, policy: p, exec: fail() });
    expect(r.errors).toEqual(['observe period ended on 2026-06-14']);
    expect(r.exitCode).toBe(0);
  });
  it('adds traceability findings', () => {
    const d: Domain = { ...domain, rules: [
      { id: 'BIZ-001', statement: 's', class: 'mandatory', status: 'confirmed' }] };
    const r = runCheck(root(), { ...base, domain: d, policy: policy({ checks: [] }) });
    expect(r.findings).toEqual([{
      key: 'traceability:BIZ-001', ruleId: 'BIZ-001', source: 'traceability',
      message: 'BIZ-001: no-verification', blocking: true, baselined: false, waived: false }]);
    expect(r.exitCode).toBe(1);
  });
  it('a traceability ref that is a folder is a missing-file finding, not an error', () => {
    const dir = root();
    const d: Domain = { ...domain, rules: [{ id: 'BIZ-001', statement: 's', class: 'mandatory',
      status: 'confirmed', verified_by: [{ type: 'test', ref: '.', reviewed: true }] }] };
    const r = runCheck(dir, { ...base, domain: d, policy: policy(), exec: fail() });
    expect(r.errors).toEqual([]);
    expect(r.findings.map((f) => f.message).at(-1)).toBe('BIZ-001: missing-file');
    expect(r.findings.length).toBe(3);
  });
  it('default exec runs shell commands', () => {
    const p = policy({ checks: [
      { id: 'ok', run: 'true', rules: ['CODE-001'] }, { id: 'bad', run: 'exit 3', rules: ['CODE-002'] }] });
    const r = runCheck(root(), { ...base, policy: p });
    expect(r.findings.map((f) => f.key)).toEqual(['bad:CODE-002']);
  });
});

describe('default exec with large output', () => {
  it('does not report command not found when output exceeds 1 MB', () => {
    const run = `node -e "process.stdout.write('x'.repeat(2*1024*1024)); process.exitCode=2"`;
    const p = policy({ checks: [{ id: 'big', run, rules: ['CODE-001'] }] });
    const r = runCheck(root(), { ...base, policy: p });
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0].message).not.toContain('command not found');
    expect(r.exitCode).toBe(1);
  });
});

describe('writeBaseline', () => {
  it('baseline round-trips through writeBaseline/readBaseline', () => {
    const dir = root();
    const p = policy();
    const rep = runCheck(dir, { ...base, policy: p, exec: fail() });
    writeBaseline(dir, rep);
    expect([...readBaseline(dir)]).toEqual(['lint:CODE-001', 'lint:CODE-002']);
  });
});
