import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Catalog, Profile } from './types.js';

const START = '<!-- zs:start -->';
const END = '<!-- zs:end -->';
const MAX_MANDATORY = 25;

function buildBlock(catalog: Catalog, profile: Profile): string {
  const tags = new Set(profile.apps.flatMap((a) => a.tags));
  const ai = catalog.rules.filter((r) => r.level === 'ai').sort((a, b) => a.id.localeCompare(b.id));
  const mandatory = catalog.rules
    .filter((r) => r.class === 'mandatory' && r.level !== 'ai'
      && (!r.tags?.length || r.tags.some((t) => tags.has(t))))
    .sort((a, b) => a.id.localeCompare(b.id))
    .slice(0, MAX_MANDATORY);
  const line = (r: { id: string; title: string }) => `- ${r.id}: ${r.title}`;
  return [
    START,
    'This repo follows the Zignuts engineering standards. Keep changes small, safe, and traceable to a rule.',
    '',
    'AI rules:',
    ...ai.map(line),
    '',
    'Mandatory rules for this repo:',
    ...mandatory.map(line),
    '',
    'Before changing code, run `zs brief --paths <files>` (or `--diff`) and follow it. Run `zs check` before committing.',
    END,
  ].join('\n');
}

export function writeInstructions(root: string, catalog: Catalog, profile: Profile): { changed: boolean } {
  const block = buildBlock(catalog, profile);
  const file = join(root, 'AGENTS.md');
  const before = existsSync(file) ? readFileSync(file, 'utf8') : null;
  let after: string;
  if (before === null) {
    after = `${block}\n`;
  } else {
    const count = (m: string): number => before.split(m).length - 1;
    const s = before.indexOf(START);
    const e = before.indexOf(END);
    const nStart = count(START);
    const nEnd = count(END);
    if (nStart + nEnd > 0 && (nStart !== 1 || nEnd !== 1 || e < s)) {
      throw new Error('AGENTS.md has an unmatched or duplicated zs marker: fix it by hand, then run zs generate');
    }
    if (nStart === 1) {
      after = before.slice(0, s) + block + before.slice(e + END.length);
    } else {
      after = `${before}${before === '' || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n'}${block}\n`;
    }
  }
  let changed = false;
  if (after !== before) { writeFileSync(file, after, 'utf8'); changed = true; }

  const claude = join(root, 'CLAUDE.md');
  if (!existsSync(claude)) {
    writeFileSync(claude, '@AGENTS.md\n', 'utf8');
    changed = true;
  } else {
    const text = readFileSync(claude, 'utf8');
    if (!text.split('\n').some((l) => l.trim() === '@AGENTS.md')) {
      writeFileSync(claude, `${text}${text === '' || text.endsWith('\n') ? '' : '\n'}@AGENTS.md\n`, 'utf8');
      changed = true;
    }
  }
  return { changed };
}
