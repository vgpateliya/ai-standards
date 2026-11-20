export type RuleClass = 'mandatory' | 'recommended' | 'contextual';
export type RuleLevel = 'principle' | 'ai' | 'job' | 'technology' | 'library';
export type Severity = 'blocking' | 'warning' | 'info';
export type ChangeKind = 'endpoint' | 'module' | 'component' | 'page' | 'query' | 'migration'
  | 'integration' | 'bugfix' | 'refactor' | 'config' | 'copy';
export type EnforceBy = 'eslint' | 'semgrep' | 'tsc' | 'test' | 'review' | 'traceability' | 'command';

export interface Rule {
  id: string; title: string; class: RuleClass; level: RuleLevel; severity: Severity;
  waivable: boolean; tags?: string[]; changes?: ChangeKind[]; paths?: string[];
  enforce: { by: EnforceBy; ref?: string };
  why: string; do: string; dont?: string; fix?: string;
  source: string; // file the rule came from, set by the loader
}
export interface Catalog { rules: Rule[]; byId: Map<string, Rule> }

export interface AppProfile { path: string; tags: string[]; frameworks: Record<string, string> }
export interface Profile {
  version: 1; language: 'typescript' | 'javascript' | 'python' | 'unknown'; node?: string;
  apps: AppProfile[];
  declared: { architecture?: string; multiTenant?: boolean; publicSeo?: boolean;
    multiMarket?: boolean; region?: string; clientConventions?: string[] };
  confirmed: boolean;
}

export interface Verification { type: 'test' | 'policy' | 'review'; ref: string; reviewed: boolean; owner?: string }
export interface DomainRule {
  id: string; statement: string; class: 'mandatory' | 'recommended';
  status: 'draft' | 'confirmed'; paths?: string[]; verified_by?: Verification[];
}
export interface Domain {
  entities: { name: string; description?: string }[];
  roles: { name: string; can?: string[] }[];
  glossary?: Record<string, string>; rules: DomainRule[];
}

export interface Waiver { rule: string; reason: string; expires: string; approvedBy: string }
export interface Policy {
  standards: string; adoption: 'observe' | 'guide' | 'enforce'; observeUntil?: string;
  checks: { id: string; run: string; rules: string[] }[];
  rules?: Record<string, { level: 'required' | 'recommended' | 'optional' | 'off' }>;
  waivers?: Waiver[]; risk?: { paths: string[] };
}

export interface Change { paths: string[]; kind?: ChangeKind }
export type WorkflowPath = 'small' | 'medium' | 'large';
export interface Resolution {
  path: WorkflowPath; reasons: string[]; tags: string[];
  rules: Rule[]; business: DomainRule[]; checks: string[];
}

export interface Finding {
  key: string; // `${source}:${ruleId}` — baseline identity
  ruleId: string; source: string; message: string;
  blocking: boolean; baselined: boolean; waived: boolean;
}
export interface CheckReport { findings: Finding[]; errors: string[]; exitCode: 0 | 1 }
