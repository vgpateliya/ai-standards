import type { Resolution, Rule } from './types.js';

const MAX_LINES = 40;

export function renderBrief(res: Resolution): string {
  const small = res.path === 'small' && res.reasons.length === 1 && res.reasons[0] === 'small change';
  const head = [
    small ? 'Brief: small change' : `Brief: ${res.path} change (${res.reasons.join('; ')})`,
    `Tags: ${res.tags.length > 0 ? res.tags.join(', ') : 'none'}`,
  ];
  const tail = `Checks: ${res.checks.length > 0 ? res.checks.join(', ') : 'none'}`;

  const business = res.business.length > 0
    ? ['Business rules:', ...res.business.map((r) => `- ${r.id}: ${r.statement}`)] : [];
  const mandatory = res.rules.filter((r) => r.class === 'mandatory');
  const mandatoryLines = mandatory.length > 0
    ? ['Mandatory:', ...mandatory.map((r) => `- ${r.id} [${r.severity}] ${r.title} — ${r.do}`)] : [];

  const section = (title: string, rules: Rule[]): string[] =>
    rules.length > 0 ? [title, ...rules.map((r) => `- ${r.id} ${r.title}`)] : [];
  const recommended = res.rules.filter((r) => r.class === 'recommended');
  const contextual = res.rules.filter((r) => r.class === 'contextual');

  const full = [
    ...head, ...business, ...mandatoryLines,
    ...section('Recommended:', recommended), ...section('Contextual:', contextual), tail,
  ];
  if (full.length <= MAX_LINES) return full.join('\n');

  const others = [...recommended, ...contextual];
  const also = others.length > 0 ? [`Also applies: ${others.map((r) => r.id).join(', ')} (run zs explain <ID>)`] : [];
  return [...head, ...business, ...mandatoryLines, ...also, tail].join('\n');
}
