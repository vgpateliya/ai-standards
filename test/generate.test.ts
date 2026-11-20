import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Catalog, Rule } from '../src/types.js';
import { loadCatalog } from '../src/catalog.js';
import { writeInstructions } from '../src/generate.js';
import type { Profile } from '../src/types.js';

const catalog = loadCatalog(fileURLToPath(new URL('../standards/', import.meta.url)));
const profile: Profile = {
  version: 1, language: 'typescript', apps: [{ path: '.', tags: ['node'], frameworks: {} }],
  declared: {}, confirmed: false,
};
const tmp = () => mkdtempSync(join(tmpdir(), 'zs-gen-'));

describe('writeInstructions', () => {
  it('keeps text outside markers and is idempotent', () => {
    const root = tmp();
    writeFileSync(join(root, 'AGENTS.md'), 'Custom top\n\n<!-- zs:start -->\nold\n<!-- zs:end -->\n\nCustom bottom\n');
    const first = writeInstructions(root, catalog, profile);
    const text1 = readFileSync(join(root, 'AGENTS.md'), 'utf8');
    const second = writeInstructions(root, catalog, profile);
    const text2 = readFileSync(join(root, 'AGENTS.md'), 'utf8');
    expect(first.changed).toBe(true);
    expect(second.changed).toBe(false);
    expect(text2).toBe(text1);
    expect(text1).toContain('Custom top');
    expect(text1).toContain('Custom bottom');
    expect(text1).not.toContain('\nold\n');
    expect(text1).toContain('- AI-001:');
    expect(text1).toContain('zs brief --paths');
  });

  it('creates AGENTS.md and appends the block when markers are absent', () => {
    const root = tmp();
    writeInstructions(root, catalog, profile);
    expect(readFileSync(join(root, 'AGENTS.md'), 'utf8')).toContain('<!-- zs:end -->');
    const other = tmp();
    writeFileSync(join(other, 'AGENTS.md'), 'Mine\n');
    writeInstructions(other, catalog, profile);
    const t = readFileSync(join(other, 'AGENTS.md'), 'utf8');
    expect(t.startsWith('Mine\n')).toBe(true);
    expect(t).toContain('<!-- zs:start -->');
  });

  it('adds @AGENTS.md to CLAUDE.md once', () => {
    const root = tmp();
    writeFileSync(join(root, 'CLAUDE.md'), '# Notes\n');
    writeInstructions(root, catalog, profile);
    writeInstructions(root, catalog, profile);
    const t = readFileSync(join(root, 'CLAUDE.md'), 'utf8');
    expect(t.split('\n').filter((l) => l.trim() === '@AGENTS.md')).toHaveLength(1);
    expect(t).toContain('# Notes');
    const fresh = tmp();
    writeInstructions(fresh, catalog, profile);
    expect(readFileSync(join(fresh, 'CLAUDE.md'), 'utf8')).toContain('@AGENTS.md');
  });

  it('refuses malformed marker layouts and changes nothing', () => {
    const S = '<!-- zs:start -->';
    const E = '<!-- zs:end -->';
    const cases: Record<string, string> = {
      'lone start': `A\n${S}\nB\n`,
      'lone end': `A\n${E}\nB\n`,
      'end before start': `A\n${E}\nB\n${S}\nC\n`,
      'duplicated block': `${S}\nx\n${E}\nmid\n${S}\ny\n${E}\n`,
    };
    for (const [name, text] of Object.entries(cases)) {
      const root = tmp();
      writeFileSync(join(root, 'AGENTS.md'), text);
      expect(() => writeInstructions(root, catalog, profile), name).toThrow(/unmatched or duplicated zs marker/);
      expect(readFileSync(join(root, 'AGENTS.md'), 'utf8'), name).toBe(text);
    }
  });

  it('appends @AGENTS.md when CLAUDE.md has no trailing newline', () => {
    const root = tmp();
    writeFileSync(join(root, 'CLAUDE.md'), '# Notes');
    writeInstructions(root, catalog, profile);
    expect(readFileSync(join(root, 'CLAUDE.md'), 'utf8')).toBe('# Notes\n@AGENTS.md\n');
  });

  it('filters mandatory rules by tag, caps at 25, and excludes ai rules', () => {
    const mk = (id: string, extra: Partial<Rule>): Rule => ({
      id, title: `T ${id}`, class: 'mandatory', level: 'technology', severity: 'blocking',
      waivable: true, enforce: { by: 'review' }, why: 'w', do: 'd', source: 'x', ...extra,
    });
    const rules: Rule[] = [
      mk('AI-001', { level: 'ai' }),
      mk('ZZ-001', { tags: ['python'] }),
      mk('ZZ-002', { tags: ['node'] }),
      mk('ZZ-003', {}),
      mk('ZZ-004', { class: 'recommended' }),
      ...Array.from({ length: 30 }, (_, i) => mk(`MM-${String(i + 1).padStart(3, '0')}`, {})),
    ];
    const cat: Catalog = { rules, byId: new Map(rules.map((r) => [r.id, r])) };
    const root = tmp();
    writeInstructions(root, cat, profile);
    const text = readFileSync(join(root, 'AGENTS.md'), 'utf8');
    const [aiPart, mandPart] = text.split('Mandatory rules for this repo:');
    expect(aiPart).toContain('- AI-001: T AI-001');
    expect(mandPart).not.toContain('AI-001');
    expect(mandPart).not.toContain('ZZ-001');
    expect(mandPart).not.toContain('ZZ-004');
    expect(mandPart.match(/^- [A-Z]+-\d{3}:/gm)).toHaveLength(25);
    expect(mandPart).toContain('- MM-001:');
    expect(mandPart).not.toContain('MM-030');
  });

  const mk = (id: string, extra: Partial<Rule>): Rule => ({
    id, title: `T ${id}`, class: 'mandatory', level: 'technology', severity: 'blocking',
    waivable: true, enforce: { by: 'review' }, why: 'w', do: `Do ${id}.`, source: 'x', ...extra,
  });
  const block = (cat: Catalog, p: Profile = profile): string => {
    const root = tmp();
    writeInstructions(root, cat, p);
    return readFileSync(join(root, 'AGENTS.md'), 'utf8');
  };
  const catOf = (rules: Rule[]): Catalog => ({ rules, byId: new Map(rules.map((r) => [r.id, r])) });

  it('keeps non-waivable rules first so the cap never drops them', () => {
    const rules = [
      ...Array.from({ length: 30 }, (_, i) => mk(`MM-${String(i + 1).padStart(3, '0')}`, {})),
      mk('ZZ-999', { waivable: false }),
    ];
    const lines = block(catOf(rules)).split('Mandatory rules for this repo:\n')[1].split('\n');
    expect(lines[0]).toBe('- ZZ-999: T ZZ-999');
    expect(lines[1]).toBe('- MM-001: T MM-001');
    expect(lines.filter((l) => /^- [A-Z]+-\d{3}:/.test(l))).toHaveLength(25);
  });

  it('applies declared tags the same way as resolve', () => {
    const rules = [mk('MT-001', { tags: ['multi-tenant'] }), mk('SEO-001', { tags: ['public-seo'] })];
    const be = block(catOf(rules), { ...profile, declared: { multiTenant: true, publicSeo: true } });
    expect(be).toContain('- MT-001:');
    expect(be).not.toContain('SEO-001');
    const fe = block(catOf(rules), { ...profile, apps: [{ path: '.', tags: ['frontend'], frameworks: {} }],
      declared: { publicSeo: true } });
    expect(fe).toContain('- SEO-001:');
    expect(fe).not.toContain('MT-001');
  });

  it('writes AI rules with their do text and lists principles by title', () => {
    const rules = [
      mk('AI-001', { level: 'ai', title: 'No invented APIs' }),
      mk('P-001', { level: 'principle', class: 'recommended', title: 'Simplest approach first' }),
    ];
    const text = block(catOf(rules));
    expect(text).toContain('- AI-001: No invented APIs. Do AI-001.');
    expect(text).toMatch(/Principles:\n- P-001: Simplest approach first\n/);
  });

  it('real catalog: every principle and the AI-005 do text are in the block', () => {
    const text = block(catalog);
    for (const r of catalog.rules.filter((x) => x.level === 'principle')) {
      expect(text).toContain(`- ${r.id}: ${r.title}\n`);
    }
    const ai5 = catalog.byId.get('AI-005')!;
    expect(text).toContain(`- AI-005: ${ai5.title}. ${ai5.do}`);
  });
});
