import { readFileSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import type { Domain } from './types.js';

export interface TraceGap {
  ruleId: string;
  problem: 'no-verification' | 'missing-file' | 'id-not-in-file' | 'not-reviewed';
}

/** Reads a file inside root, or returns null for a bad ref, a folder, an unreadable file or a path outside root. */
function readInRoot(root: string, ref: unknown): string | null {
  if (typeof ref !== 'string' || ref.trim() === '') return null;
  const file = resolve(root, ref);
  const rel = relative(resolve(root), file);
  if (rel === '' || isAbsolute(rel) || rel.split(sep)[0] === '..') return null;
  try {
    if (!statSync(file).isFile()) return null;
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

export function checkTraceability(root: string, domain: Domain): TraceGap[] {
  const gaps: TraceGap[] = [];
  for (const rule of domain.rules) {
    if (rule.status !== 'confirmed' || rule.class !== 'mandatory') continue;
    const entries = Array.isArray(rule.verified_by) ? rule.verified_by : [];
    if (entries.length === 0) {
      gaps.push({ ruleId: rule.id, problem: 'no-verification' });
      continue;
    }
    let verified = false;
    let anyReview = false;
    let anyFileExists = false;
    let anyFileMentions = false;
    let anyFileBased = false;
    for (const e of entries) {
      if (e?.type === 'review') {
        anyReview = true;
        if (e.reviewed) verified = true;
        continue;
      }
      anyFileBased = true;
      const text = readInRoot(root, e?.ref);
      if (text === null) continue; // missing-file for this entry
      anyFileExists = true;
      if (!text.includes(rule.id)) continue;
      anyFileMentions = true;
      if (e.reviewed) verified = true;
    }
    if (verified) continue;
    let problem: TraceGap['problem'];
    if (anyFileBased && !anyReview && !anyFileExists) problem = 'missing-file';
    else if (anyFileBased && !anyReview && !anyFileMentions) problem = 'id-not-in-file';
    else problem = 'not-reviewed';
    gaps.push({ ruleId: rule.id, problem });
  }
  return gaps;
}
