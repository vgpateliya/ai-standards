import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { loadCatalog } from '../src/catalog.js';

const standardsDir = fileURLToPath(new URL('../standards', import.meta.url));

const TAGS = [
  'backend', 'frontend', 'express', 'nest', 'fastify', 'next', 'react', 'vue', 'nuxt',
  'react-native', 'expo', 'prisma', 'mongoose', 'postgres', 'mysql', 'sqlite', 'mongodb', 'sql',
  'supabase', 'zod', 'redux', 'zustand', 'react-query', 'axios', 'mui', 'tailwind', 'payments',
  'queue', 'redis', 'jwt', 'uploads', 'motion', 'public-seo', 'multi-tenant',
];

describe('standards content', () => {
  it('real catalog loads without problems', () => {
    const { rules } = loadCatalog(standardsDir);
    expect(rules.length).toBeGreaterThanOrEqual(70);
  });

  it('SEC-001..SEC-007 are non-waivable mandatory', () => {
    const { byId } = loadCatalog(standardsDir);
    for (let n = 1; n <= 7; n++) {
      const id = `SEC-00${n}`;
      const rule = byId.get(id);
      expect(rule, id).toBeDefined();
      expect(rule!.class, id).toBe('mandatory');
      expect(rule!.waivable, id).toBe(false);
    }
  });

  it('every AI rule is mandatory with level ai', () => {
    const { rules } = loadCatalog(standardsDir);
    const ai = rules.filter((r) => r.id.startsWith('AI-'));
    expect(ai.map((r) => r.id)).toEqual(
      Array.from({ length: 10 }, (_, i) => `AI-${String(i + 1).padStart(3, '0')}`),
    );
    for (const r of ai) {
      expect(r.class, r.id).toBe('mandatory');
      expect(r.level, r.id).toBe('ai');
    }
  });

  it('every rule has dont or fix, string-list tags and paths, and known tags', () => {
    const { rules } = loadCatalog(standardsDir);
    for (const r of rules) {
      expect(typeof (r.dont ?? r.fix), r.id).toBe('string');
      for (const field of ['tags', 'paths'] as const) {
        const v = r[field];
        if (v === undefined) continue;
        expect(Array.isArray(v), `${r.id} ${field}`).toBe(true);
        for (const s of v) expect(typeof s, `${r.id} ${field}`).toBe('string');
      }
      for (const t of r.tags ?? []) expect(TAGS, `${r.id} tag ${t}`).toContain(t);
      expect('source' in r && r.source.startsWith(standardsDir), r.id).toBe(true);
    }
  });
  it('AI-005 limits the ban on mocks to production code; API-003 maps 429', () => {
    const { byId } = loadCatalog(standardsDir);
    const ai5 = byId.get('AI-005')!;
    expect(ai5.title).toContain('in production code');
    expect(ai5.dont).toContain('in production code');
    expect(byId.get('API-003')!.do).toContain('429');
  });
});
