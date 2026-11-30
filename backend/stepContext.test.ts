import assert from 'node:assert/strict'
import test from 'node:test'
import { selectRelevantContent, withoutStructureCatalog } from './stepContext.ts'

const section = (heading: string, body: string) => `## ${heading}\n${body} ${'filler text '.repeat(250)}`

test('KB excerpts keep the evidence-rule section next to the sections that match the topic', () => {
  const content = [
    section('Evidence boundary', 'EVIDENCE-RULE only cite named clients with approval.'),
    section('Tanuvu public health', 'TANUVU animation for vaccine education.'),
    section('NYU patient education', 'NYU animation patient education video.'),
    section('Dental clinic', 'DENTAL unrelated story.'),
  ].join('\n\n')
  const kept = selectRelevantContent({ content }, 'patient education animation video')
  assert.match(kept, /EVIDENCE-RULE/)
  assert.match(kept, /NYU animation/)
  assert.doesNotMatch(kept, /DENTAL/)
})

test('a short document is sent whole', () => {
  assert.equal(selectRelevantContent({ content: 'short KB' }, 'anything here'), 'short KB')
})

test('approved claims (the fact sheet) are sent whole, other Evidence is excerpted', async () => {
  const { sentWhole } = await import('./stepContext.ts');
  assert.equal(sentWhole({ role: 'KNOWLEDGE_BASE', document: { knowledgeMetadata: { type: 'approved_claim' } } }), true);
  assert.equal(sentWhole({ role: 'KNOWLEDGE_BASE', document: { knowledgeMetadata: { type: 'client_insight' } } }), false);
  assert.equal(sentWhole({ role: 'BRAND_CONTEXT', document: {} }), true);
});

test('G2/G3 drop the page-type catalog: a catalog-only file is skipped, other text is kept', () => {
  const block = '```outline-structures\n{"structures":[]}\n```'
  assert.equal(withoutStructureCatalog(`# Page types\n\n${block}\n`), '')
  assert.equal(withoutStructureCatalog(`# Rules\n\nKeep this.\n\n${block}`), '# Rules\n\nKeep this.')
  assert.equal(withoutStructureCatalog('# Rules\nNo catalog.'), '# Rules\nNo catalog.')
})
