import type { Article, QualityGateCheck } from '../types/index.ts';
import { outlineStructurePrompt, validateOutlineStructure } from '../../shared/outlineStructures.ts';
import { introductionInstruction } from './introductionPolicy.ts';
import { conclusionHeadingOf } from './draftFormat.ts';

export function outlineReviewInstruction(article: Partial<Article>): string {
  if (!article.outlineStructure) return 'Evaluate the approved outline and Article Spec; no selected MD structure is recorded. Do not assume a generic comparison format.';
  return [
    'OUTLINE STRUCTURE REVIEW CONTRACT:',
    outlineStructurePrompt(article.outlineStructure, 'draft'),
    `APPROVED HEADING HIERARCHY: ${JSON.stringify((article.outline ?? []).map(({ heading, level }) => ({ heading, level })))}`,
    'Within reader-outcome, assess the argument sequence and reader guidance against this selected form. Do not demand sections or comparison devices belonging to another form. Narrative, Q&A, pattern and myth-busting layouts are not automatically comparison articles.',
    introductionInstruction(article.introductionBudget),
    `CLOSING EXCEPTION: the platform appends exactly one final H2 named "${conclusionHeadingOf(article)}". It is allowed outside the approved body outline. A prohibition on planning a conclusion applies to outline generation only; never fail the final draft for this appended closing.`,
    'Editorial-only lead-in sentence-count deviations are warnings unless a specific material reader harm is established. Report a structure finding once in checklist-compliance, not again in reader-outcome. Reader-outcome judges the useful reader decision and argument.',
    'Use actual supported content to assess applicability. Do not invent cases, evidence, headings or an H3 quota. For a material structure violation, identify the section, violated MD instruction and a specific correction; advisory preferences must not block completion.',
  ].join('\n');
}
export function outlineQualityChecks(article: Partial<Article>, draft: string): QualityGateCheck[] {
  if (!article.outlineStructure) return [];
  const errors = validateOutlineStructure(article.outline ?? [], article.outlineStructure);
  // H3 needs an H2 above it and H4 an H3 above it (no level skipped).
  let depth = 1;
  for (const section of article.outline ?? []) {
    const level = section.level === "h4" ? 4 : section.level === "h3" ? 3 : 2;
    if (level > depth + 1) errors.push(`${section.level.toUpperCase()} needs a preceding H${level - 1} parent: ${section.heading}`);
    depth = level;
  }
  const normalize = (s: string) => s.replace(/[*_`]/g, '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  const headings = [...draft.replace(/^```[^\n]*\n[\s\S]*?^```\s*$/gm, '').matchAll(/^(#{2,4})\s+(.+?)\s*#*\s*$/gm)].map(match => ({ heading: match[2], level: `h${match[1].length}` }));
  let cursor = 0;
  const fidelity: string[] = [];
  for (const expected of article.outline ?? []) {
    const offset = headings.slice(cursor).findIndex(h => normalize(h.heading) === normalize(expected.heading) && h.level === expected.level);
    if (offset < 0) fidelity.push(`Missing, reordered or wrong level: ${expected.level.toUpperCase()} ${expected.heading}`);
    else cursor += offset + 1;
  }
  const approved = new Set((article.outline ?? []).map(s => `${s.level}:${normalize(s.heading)}`));
  for (const h of headings) if (!approved.has(`${h.level}:${normalize(h.heading)}`) && !(h.level === 'h2' && normalize(h.heading) === normalize(conclusionHeadingOf(article)))) fidelity.push(`Unplanned heading: ${h.heading}`);
  return [
    { id: 'outline-structure', label: 'Selected MD structure requirements', kind: 'deterministic', status: errors.length ? 'fail' : 'pass', reason: errors.join('; ') || `Approved outline satisfies explicit required headings for ${article.outlineStructure.name}. Narrative layout is evaluated in reader-outcome.`, recommendedAction: errors.length ? 'Correct or regenerate the outline for the selected MD structure before rewriting the draft.' : undefined, autoFixAllowed: false },
    { id: 'outline-fidelity', label: 'Draft follows approved heading hierarchy', kind: 'deterministic', status: fidelity.length ? 'fail' : 'pass', reason: fidelity.join('; ') || 'Draft preserves approved headings, levels and order.', recommendedAction: fidelity.length ? 'Restore the approved heading hierarchy; preserve the selected structure and supported prose.' : undefined, autoFixAllowed: true },
  ];
}
