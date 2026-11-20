import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { readYamlFile } from './yaml-file.js';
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

export const readPolicy = (root: string): Policy =>
  readYamlFile<Policy>(join(standardsDir(root), 'policy.yaml'));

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
