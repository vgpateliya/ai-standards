import picomatch from 'picomatch';
import { isAbsolute, relative, sep } from 'node:path';
import { DEFAULT_RISK_PATHS } from './repo-files.js';
import type {
  AppProfile, Catalog, Change, Domain, DomainRule, Policy, Profile, Resolution, Rule, RuleClass, WorkflowPath,
} from './types.js';

const OPTS = { dot: true };
const matchesAny = (globs: string[], path: string): boolean => picomatch(globs, OPTS)(path);

export function normalizePaths(root: string, paths: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of paths) {
    let p = raw.replace(/\\/g, '/');
    const rootSlash = root.replace(/\\/g, '/');
    if (isAbsolute(raw) || isAbsolute(p)) {
      const rel = relative(rootSlash, p).split(sep).join('/');
      if (!rel.startsWith('..')) p = rel;
    }
    while (p.startsWith('./')) p = p.slice(2);
    if (p === '' || seen.has(p)) continue;
    seen.add(p);
    out.push(p);
  }
  return out;
}

export function classifyChange(change: Change, policy: Policy): { path: WorkflowPath; reasons: string[] } {
  const risk = policy.risk?.paths ?? DEFAULT_RISK_PATHS;
  const hit = change.paths.find((p) => matchesAny(risk, p));
  if (hit !== undefined) return { path: 'large', reasons: [`touches ${hit} (risk)`] };
  const kind = change.kind;
  if (kind === 'module' || kind === 'integration' || kind === 'migration') {
    return { path: 'large', reasons: [`kind ${kind}`] };
  }
  if (kind === 'endpoint' || kind === 'component' || kind === 'page' || kind === 'query') {
    return { path: 'medium', reasons: [`kind ${kind}`] };
  }
  if (change.paths.length > 3) return { path: 'medium', reasons: [`${change.paths.length} files`] };
  return { path: 'small', reasons: ['small change'] };
}

/** Tags of the given apps plus declared tags: public-seo only with a frontend app, multi-tenant with any app. */
export function tagsInPlay(profile: Profile, apps: AppProfile[] = profile.apps): string[] {
  const tags = new Set<string>();
  for (const a of apps) a.tags.forEach((t) => tags.add(t));
  if (profile.declared?.publicSeo && apps.some((a) => a.tags.includes('frontend'))) tags.add('public-seo');
  if (profile.declared?.multiTenant && apps.length > 0) tags.add('multi-tenant');
  return [...tags].sort();
}

const ORDER: Record<RuleClass, number> = { mandatory: 0, recommended: 1, contextual: 2 };

export function resolve(
  catalog: Catalog, profile: Profile, domain: Domain, policy: Policy, change: Change,
): Resolution {
  const { path, reasons } = classifyChange(change, policy);
  const touched = change.paths;

  const matched = profile.apps.filter((a) =>
    a.path === '.' || touched.some((p) => p === a.path || p.startsWith(`${a.path}/`)));
  const apps = matched.length > 0 ? matched : profile.apps;

  const tags = tagsInPlay(profile, apps);
  const tagSet = new Set(tags);

  const applies = (r: Rule): boolean => {
    if (policy.rules?.[r.id]?.level === 'off' && r.waivable !== false) return false;
    if (r.level === 'ai' || r.level === 'principle') return false; // both live in AGENTS.md
    if (r.tags && r.tags.length > 0 && !r.tags.some((t) => tagSet.has(t))) return false;
    if (r.changes && r.changes.length > 0 && change.kind && !r.changes.includes(change.kind)) return false;
    if (r.paths && r.paths.length > 0 && !touched.some((p) => matchesAny(r.paths!, p))) return false;
    return true;
  };
  const rules = catalog.rules.filter(applies).sort(
    (a, b) => ORDER[a.class] - ORDER[b.class] || a.id.localeCompare(b.id));

  const business: DomainRule[] = domain.rules.filter((r) => {
    if (r.status !== 'confirmed') return false;
    if (r.paths && r.paths.length > 0) return touched.some((p) => matchesAny(r.paths!, p));
    return path === 'large';
  });

  return {
    path, reasons, tags, rules, business, checks: policy.checks.map((c) => c.id),
  };
}
