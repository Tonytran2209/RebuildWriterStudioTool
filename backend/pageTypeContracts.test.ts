import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readOutlineStructures, validateOutlineStructure, requiredHeadingMatches, sectionTargetWords, isParentSection, outlineWordTarget, normalizeHeadingLevels, buildOutlineTask } from '../shared/outlineStructures.ts';
import { outlineReviewInstruction, outlineQualityChecks } from '../src/lib/outlineQuality.ts';
import type { Article } from '../src/types/index.ts';

test('real T3 playbook rejects the truncated historical outline and preserves body order', () => {
 const content = readFileSync(new URL('../storage-md/page-type-playbook/playbook-page-type-outlines.md', import.meta.url), 'utf8');
 const catalog = readOutlineStructures([{ id: 'md', name: 'playbook.md', category: 'rules', content }]);
 assert.deepEqual(catalog.errors, []);
 assert.equal(catalog.structures.length, 4);
 const structure = catalog.structures.find(s => s.id === 'fl-t3-comparison')!;
 const sections = structure.requiredHeadings.map(h => ({ ...h, heading: h.heading.replace(/\[X\]/g, 'Motion Graphics').replace(/\[Y\]/g, 'Character Animation').replace(/\[[NM]\]/g, '4').replace(/\[Project\]/g, 'Explainer Video') }));
 assert.deepEqual(validateOutlineStructure(sections, structure), []);
 const truncated = sections.slice(0, 3);
 const errors = validateOutlineStructure(truncated, structure).join('; ');
 assert.match(errors, /Differences/);
 assert.match(errors, /Which One/);
 assert.match(errors, /Partnering/);
 assert.match(errors, /FAQs/);
 assert.ok(validateOutlineStructure([...sections].reverse(), structure).length);
 assert.ok(validateOutlineStructure(sections.map(s => ({ ...s, level: 'h3' })), structure).length);
});
test('heading templates preserve literal punctuation and require nonempty slots', () => {
 assert.equal(requiredHeadingMatches('How Much Does Animation Cost?', 'How Much Does [X] Cost?'), true);
 assert.equal(requiredHeadingMatches('How Much Does Animation Cost!', 'How Much Does [X] Cost?'), false);
 assert.equal(requiredHeadingMatches('Definition extra', 'Definition'), false);
 assert.equal(requiredHeadingMatches('Understanding ', 'Understanding [X]'), false);
});
test('semantic review permits the configured closing and reads frozen introduction settings', () => {
 const instruction = outlineReviewInstruction({ outlineStructure: { id: 'comparison', name: 'Comparison', description: 'Compare', useWhen: 'Compare', outlineInstructions: 'Body only', draftInstructions: 'Never plan Conclusion', requiredHeadings: [], schemaVersion: 1, sourceId: 'md', sourceName: 'md', sourceHash: 'h' }, outline: [], draftFormat: { conclusionHeading: 'Where to Start' }, introductionBudget: { min: 90, max: 110, paragraphs: 2 } } as unknown as Article);
 assert.match(instruction, /CLOSING EXCEPTION.*Where to Start/);
 assert.match(instruction, /exactly 2 short paragraphs of 90–110/);
 assert.doesNotMatch(instruction, /still wins: one paragraph/);
 assert.match(instruction, /not again in reader-outcome/);
});

// Execute the pure budget function extracted from the actual server source without starting its app.
async function loadDraftBudget() {
 const { transpileModule } = await import('typescript');
 const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
 const start = source.indexOf('function batchDraftBudget(');
 const end = source.indexOf('function batchFieldBudgetChecks(', start);
 const js = transpileModule(source.slice(start, end), {}).outputText;
 return new Function('introductionBudget', 'DEFAULT_CONCLUSION_HEADING', 'sectionTargetWords', 'isParentSection', `${js}; return batchDraftBudget;`)(() => ({ min: 60, max: 85, acceptedMin: 60, acceptedMax: 85, paragraphs: 1 }), 'Conclusion', sectionTargetWords, isParentSection);
}
test('parent H2 budgets leave the body allocation for child H3 prose', async () => {
 const budget = await loadDraftBudget();
 const result = budget([{ id: 'p', heading: 'Understanding', level: 'h2' }, { id: 'c', heading: 'Definition', level: 'h3' }, { id: 'b', heading: 'Decision', level: 'h2' }], 1500);
 assert.equal(result.sections[0].maxWords, 65);
 assert.match(result.sections[0].instruction, /1-3 lead-in/);
 assert.ok(result.sections[1].minWords > result.sections[0].maxWords);
 assert.ok(result.sections[2].minWords > result.sections[0].maxWords);
});

test('outline size comes from the AI: no section quota in the prompt, length from planned targetWords', async () => {
 const task = buildOutlineTask({ spec: {}, direction: {}, structure: null });
 assert.match(task, /SECTION COUNT AND DEPTH/);
 assert.match(task, /"level":"h2"\|"h3"\|"h4","targetWords":number/);
 assert.doesNotMatch(task, /Create approximately|never fewer than/);
 const outline = [
  { id: 'a', heading: 'Understanding X', level: 'h2', targetWords: 40 },
  { id: 'b', heading: 'Definition', level: 'h3', targetWords: 150 },
  { id: 'c', heading: 'Example', level: 'h4', targetWords: 100 },
  { id: 'd', heading: 'FAQs', level: 'h2', targetWords: 300 },
 ];
 // body 590 + intro midpoint 73 (60–85), closing 7% → about 713 words; no 1,500-word default.
 assert.equal(outlineWordTarget(outline, { min: 60, max: 85 }, 7), Math.round((590 + 73) / 0.93));
 assert.equal(isParentSection(outline, 1), true);
 assert.equal(isParentSection(outline, 2), false);
 assert.equal(sectionTargetWords([{ level: 'h2' }, { level: 'h3' }], 0), 40);
 const budget = (await loadDraftBudget())(outline, outlineWordTarget(outline, { min: 60, max: 85 }, 7));
 assert.ok(budget.sections[3].minWords > budget.sections[2].minWords, 'a 300-word section gets more than a 100-word one');
 assert.equal(budget.sections[1].maxWords, 65, 'an H3 with H4 children is a lead-in');
});
test('heading levels never skip: H4 after H2 becomes H3, the first section is H2', () => {
 const levels = normalizeHeadingLevels([{ level: 'h3' }, { level: 'h4' }, { level: 'h2' }, { level: 'h4' }]).map(s => s.level);
 assert.deepEqual(levels, ['h2', 'h3', 'h2', 'h3']);
});
test('outline QC reads H4 headings in the draft and accepts H2 → H3 → H4', () => {
 const article = { outlineStructure: { id: 's', name: 'S', description: '', useWhen: '', outlineInstructions: '', draftInstructions: '', requiredHeadings: [], schemaVersion: 1, sourceId: 'md', sourceName: 'md', sourceHash: 'h' }, outline: [{ id: '1', heading: 'Parent', level: 'h2', notes: '' }, { id: '2', heading: 'Child', level: 'h3', notes: '' }, { id: '3', heading: 'Grandchild', level: 'h4', notes: '' }] } as unknown as Article;
 const checks = outlineQualityChecks(article, '# T\n\n## Parent\n\nx\n\n### Child\n\nx\n\n#### Grandchild\n\nx');
 assert.ok(checks.every(check => check.status === 'pass'), JSON.stringify(checks));
});
test('G1/G2 self-review has room for one check per Standards item and never accepts a cut-off reply', () => {
 const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
 const start = source.indexOf('const runGateSelfReview');
 const body = source.slice(start, source.indexOf('const runCompetitorAnalysis', start) > start ? source.indexOf('const runCompetitorAnalysis', start) : start + 8000);
 assert.match(source, /const GATE_REVIEW_MAX_TOKENS = 12000/);
 assert.match(body, /GATE_REVIEW_MAX_TOKENS, gateReviewJsonSchema, "recovery", \{[^}]*requireCompleteJson: true/);
 assert.doesNotMatch(body, /true, 3000, gateReviewJsonSchema/);
 assert.match(body, /if \(!isCompleteJsonObject\(response\.content\)\) break/);
});
