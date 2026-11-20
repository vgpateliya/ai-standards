import { existsSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { readYamlFile } from './yaml-file.js';
import type { Catalog, Rule } from './types.js';

export class CatalogError extends Error {
  constructor(public problems: string[]) {
    super(`Catalog has ${problems.length} problem(s):\n${problems.map((p) => `- ${p}`).join('\n')}`);
    this.name = 'CatalogError';
  }
}

const CLASSES = ['mandatory', 'recommended', 'contextual'];
const LEVELS = ['principle', 'ai', 'job', 'technology', 'library'];
const SEVERITIES = ['blocking', 'warning', 'info'];
const ENFORCE = ['eslint', 'semgrep', 'tsc', 'test', 'review', 'traceability', 'command'];
const CHANGES = ['endpoint', 'module', 'component', 'page', 'query', 'migration',
  'integration', 'bugfix', 'refactor', 'config', 'copy'];
const ID_RE = /^[A-Z]+-\d{3}$/;

function yamlFilesIn(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.yaml'))
    .map((e) => join(dir, e.name))
    .sort();
}

const isStr = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

export function loadCatalog(dir: string): Catalog {
  const files = [...yamlFilesIn(dir), ...yamlFilesIn(join(dir, 'rules'))];
  const problems: string[] = [];
  const rules: Rule[] = [];
  const byId = new Map<string, Rule>();

  for (const file of files) {
    const name = basename(file);
    const data = readYamlFile<unknown>(file);
    if (!Array.isArray(data)) {
      problems.push(`${name}: file must be a YAML list of rules`);
      continue;
    }
    data.forEach((raw, i) => {
      const r = (raw ?? {}) as Record<string, any>;
      const label = `${name}: ${isStr(r.id) ? r.id : `rule #${i + 1}`}`;
      const bad = (msg: string) => problems.push(`${label}: ${msg}`);

      if (!isStr(r.id)) bad('missing id');
      else if (!ID_RE.test(r.id)) bad(`id "${r.id}" must match ${ID_RE.source}`);
      if (!isStr(r.title)) bad('missing title');
      if (!isStr(r.class)) bad('missing class');
      else if (!CLASSES.includes(r.class)) bad(`invalid class "${r.class}"`);
      if (!isStr(r.level)) bad('missing level');
      else if (!LEVELS.includes(r.level)) bad(`invalid level "${r.level}"`);
      if (!isStr(r.severity)) bad('missing severity');
      else if (!SEVERITIES.includes(r.severity)) bad(`invalid severity "${r.severity}"`);
      if (!isStr(r.enforce?.by)) bad('missing enforce.by');
      else if (!ENFORCE.includes(r.enforce.by)) bad(`invalid enforce.by "${r.enforce.by}"`);
      if (!isStr(r.why)) bad('missing why');
      if (!isStr(r.do)) bad('missing do');
      if (r.changes !== undefined) {
        if (!Array.isArray(r.changes)) bad('changes must be a list');
        else for (const c of r.changes) if (!CHANGES.includes(c)) bad(`invalid change "${c}"`);
      }
      if (r.waivable === false && r.class !== 'mandatory') bad('waivable: false requires class: mandatory');

      if (isStr(r.id)) {
        const prior = byId.get(r.id);
        if (prior) bad(`duplicate id (also in ${basename(prior.source)})`);
      }

      const rule = { ...r, waivable: r.waivable ?? true, source: file } as Rule;
      rules.push(rule);
      if (isStr(r.id) && !byId.has(r.id)) byId.set(r.id, rule);
    });
  }

  if (problems.length > 0) throw new CatalogError(problems);
  return { rules, byId };
}
