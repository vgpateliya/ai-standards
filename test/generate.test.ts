import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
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
});
