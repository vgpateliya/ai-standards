import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Domain } from './types.js';

export interface TraceGap {
  ruleId: string;
  problem: 'no-verification' | 'missing-file' | 'id-not-in-file' | 'not-reviewed';
}

export function checkTraceability(root: string, domain: Domain): TraceGap[] {
  const gaps: TraceGap[] = [];
  for (const rule of domain.rules) {
    if (rule.status !== 'confirmed' || rule.class !== 'mandatory') continue;
    const entries = rule.verified_by ?? [];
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
      let passes = true;
      if (e.type === 'review') {
        anyReview = true;
      } else {
        anyFileBased = true;
        const file = join(root, e.ref);
        if (!existsSync(file)) {
          passes = false;
        } else {
          anyFileExists = true;
          if (readFileSync(file, 'utf8').includes(rule.id)) anyFileMentions = true;
          else passes = false;
        }
      }
      if (passes && e.reviewed) verified = true;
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
