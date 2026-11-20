import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { readYamlFile, YamlFileError } from './yaml-file.js';
import type { Domain, Policy, Profile } from './types.js';

export const DEFAULT_RISK_PATHS: string[] = [
  '**/auth/**', '**/middleware/**', '**/migrations/**',
  '**/prisma/schema.prisma', '**/permissions/**', '**/rbac/**', '**/middleware.{ts,js}',
];

const SCRIPT_RULES: [script: string, rule: string][] = [
  ['typecheck', 'CODE-001'], ['lint', 'CODE-002'], ['test', 'TEST-001'],
];

export const standardsDir = (root: string): string => join(root, '.standards');

export const readProfile = (root: string): Profile =>
  readYamlFile<Profile>(join(standardsDir(root), 'profile.yaml'));

const ADOPTION = ['observe', 'guide', 'enforce'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isStr = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

/** Checks the fields `zs` relies on, so a typo fails loudly instead of failing open. */
export function validatePolicy(data: unknown, file: string): Policy {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new YamlFileError(file, 'policy must be a YAML mapping (is the file empty?)');
  }
  const p = data as Record<string, any>;
  const problems: string[] = [];
  if (!ADOPTION.includes(p.adoption)) {
    problems.push(`adoption must be one of ${ADOPTION.join(', ')} (got ${JSON.stringify(p.adoption ?? null)})`);
  }
  if (p.observeUntil !== undefined && p.observeUntil !== null
    && !(typeof p.observeUntil === 'string' && DATE_RE.test(p.observeUntil))) {
    problems.push('observeUntil must be a date YYYY-MM-DD');
  }
  const checks = p.checks ?? [];
  if (!Array.isArray(checks)) {
    problems.push('checks must be a list');
  } else {
    checks.forEach((c: any, i: number) => {
      for (const f of ['id', 'run']) if (!isStr(c?.[f])) problems.push(`checks[${i}].${f} must be a string`);
      if (!Array.isArray(c?.rules) || !c.rules.every(isStr)) {
        problems.push(`checks[${i}].rules must be a list of rule IDs`);
      }
    });
  }
  const waivers = p.waivers ?? [];
  if (!Array.isArray(waivers)) {
    problems.push('waivers must be a list');
  } else {
    waivers.forEach((w: any, i: number) => {
      for (const f of ['rule', 'reason', 'approvedBy']) {
        if (!isStr(w?.[f])) problems.push(`waivers[${i}].${f} must be a string`);
      }
      if (!(typeof w?.expires === 'string' && DATE_RE.test(w.expires))) {
        problems.push(`waivers[${i}].expires must be a date YYYY-MM-DD`);
      }
    });
  }
  if (problems.length > 0) throw new YamlFileError(file, problems.join('; '));
  return { ...p, checks } as Policy;
}

export function readPolicy(root: string): Policy {
  const file = join(standardsDir(root), 'policy.yaml');
  return validatePolicy(readYamlFile<unknown>(file), file);
}

export function readDomain(root: string): Domain {
  const d = readYamlFile<Partial<Domain> | null>(join(standardsDir(root), 'domain.yaml')) ?? {};
  return { ...d, entities: d.entities ?? [], roles: d.roles ?? [], rules: d.rules ?? [] };
}

export function readBaseline(root: string): Set<string> {
  const file = join(standardsDir(root), 'baseline.json');
  if (!existsSync(file)) return new Set();
  try {
    const data = JSON.parse(readFileSync(file, 'utf8')) as { findings?: string[] };
    return new Set(data.findings ?? []);
  } catch (e) {
    throw new Error(`${file}: invalid baseline (${(e as Error).message})`);
  }
}

export function writeIfMissing(file: string, content: string): boolean {
  if (existsSync(file)) return false;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content, 'utf8');
  return true;
}

export function defaultPolicy(scripts: Record<string, string>, now: Date = new Date()): Policy {
  const until = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  return {
    standards: '0.1.0',
    adoption: 'observe',
    observeUntil: until.toISOString().slice(0, 10),
    checks: SCRIPT_RULES.filter(([s]) => s in scripts)
      .map(([s, rule]) => ({ id: s, run: `npm run ${s}`, rules: [rule] })),
    risk: { paths: [...DEFAULT_RISK_PATHS] },
  };
}
