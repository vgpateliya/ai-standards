import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { standardsDir } from './repo-files.js';
import { checkTraceability } from './traceability.js';
import type { Catalog, CheckReport, Domain, Finding, Policy } from './types.js';

export interface ExecResult { code: number; output: string }
export interface CheckOptions {
  catalog: Catalog; policy: Policy; domain: Domain; baseline: Set<string>; now: Date;
  exec?: (cmd: string, cwd: string) => ExecResult;
}

const defaultExec = (cmd: string, cwd: string): ExecResult => {
  const r = spawnSync(cmd, { cwd, shell: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const captured = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  if (r.error) {
    if ((r.error as NodeJS.ErrnoException).code === 'ENOENT') return { code: 127, output: '' };
    return { code: r.status ?? 1, output: `${captured}\n${r.error.message}` };
  }
  return { code: r.status ?? 1, output: captured };
};

const ID_RE = /^[A-Z]+-\d{3}$/;

/** Last n useful lines of a check's output: drops blank lines and npm's `> pkg@x script` banner. */
const failureText = (text: string, code: number, n: number): string => {
  const lines = text.split('\n').filter((l) => l.trim() !== '' && !l.startsWith('> ')).slice(-n);
  return lines.length > 0 ? lines.join('\n') : `exited with code ${code} and no output`;
};

export function runCheck(root: string, opts: CheckOptions): CheckReport {
  const { catalog, policy, domain, baseline, now } = opts;
  const exec = opts.exec ?? defaultExec;
  const today = now.toISOString().slice(0, 10);
  const errors: string[] = [];
  const domainById = new Map(domain.rules.map((r) => [r.id, r]));

  const seen = new Set<string>();
  for (const r of domain.rules) {
    if (typeof r.id !== 'string' || !ID_RE.test(r.id)) {
      errors.push(`business rule id ${JSON.stringify(r.id ?? null)} must look like ABC-001`);
    } else if (seen.has(r.id)) {
      errors.push(`business rule ${r.id} is duplicated`);
    }
    seen.add(r.id);
    if (catalog.byId.has(r.id)) errors.push(`business rule ${r.id} collides with a catalog rule`);
  }

  let adoption = policy.adoption;
  if (adoption === 'observe' && policy.observeUntil && policy.observeUntil < today) {
    errors.push(`observe period ended on ${policy.observeUntil}`);
    adoption = 'guide';
  }

  for (const [id, o] of Object.entries(policy.rules ?? {})) {
    if (o?.level === 'off' && catalog.byId.get(id)?.waivable === false) {
      errors.push(`rule ${id} can't be turned off`);
    }
  }

  const waived = new Set<string>();
  for (const w of policy.waivers ?? []) {
    const rule = catalog.byId.get(w.rule);
    if (rule && !rule.waivable) errors.push(`waiver not allowed for ${w.rule}`);
    else if (w.expires < today) errors.push(`waiver expired for ${w.rule}`);
    else waived.add(w.rule);
  }

  const findings: Finding[] = [];
  const add = (key: string, ruleId: string, source: string, message: string, blocking: boolean): void => {
    // A baseline never hides a rule that can't be waived.
    const baselined = baseline.has(key) && catalog.byId.get(ruleId)?.waivable !== false;
    findings.push({ key, ruleId, source, message, blocking, baselined, waived: waived.has(ruleId) });
  };
  const isBlocking = (id: string, checkId: string): boolean => {
    const c = catalog.byId.get(id);
    if (c) return c.severity === 'blocking';
    const d = domainById.get(id);
    if (d) return d.class === 'mandatory';
    errors.push(`unknown rule ${id} in check ${checkId}`);
    return false;
  };

  for (const check of policy.checks) {
    const res = exec(check.run, root);
    if (res.code === 0) continue;
    const message = res.code === 127
      ? `command not found: ${check.run} (are dependencies installed?)` : failureText(res.output, res.code, 20);
    for (const id of check.rules) {
      add(`${check.id}:${id}`, id, check.id, message, isBlocking(id, check.id));
    }
  }

  try {
    for (const gap of checkTraceability(root, domain)) {
      add(`traceability:${gap.ruleId}`, gap.ruleId, 'traceability',
        `${gap.ruleId}: ${gap.problem}`, isBlocking(gap.ruleId, 'traceability'));
    }
  } catch (e) {
    errors.push(`traceability failed: ${(e as Error).message}`);
  }

  // In enforce mode a config mistake fails the run, so a typo can't switch checks off quietly.
  const fails = adoption === 'enforce'
    && (errors.length > 0 || findings.some((f) => f.blocking && !f.baselined && !f.waived));
  return { findings, errors, exitCode: fails ? 1 : 0 };
}

export function writeBaseline(root: string, report: CheckReport): void {
  const keys = [...new Set(report.findings.map((f) => f.key))].sort();
  mkdirSync(standardsDir(root), { recursive: true });
  writeFileSync(join(standardsDir(root), 'baseline.json'),
    `${JSON.stringify({ findings: keys }, null, 2)}\n`, 'utf8');
}
