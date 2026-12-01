import test from 'node:test'
import assert from 'node:assert/strict'
import { approvedRefOf, exampleContent, pickExamples, updateApprovedIndex } from './approvedExamples.ts'

const art = (id: string, extra: any = {}) => ({ id, draft: '# T\n\nBody', approvedArticle: { by: 'r@x', at: `2026-12-0${id}` }, outlineStructure: { id: 'toplist' }, activityType: 'comparison-seo', ...extra })

test('approved index: added while approved and with text, removed when unapproved', () => {
  assert.equal(approvedRefOf({ id: 'x', draft: ' ', approvedArticle: { at: 'a' } }), null)
  let index = updateApprovedIndex([], art('1'))
  assert.deepEqual(index.map(i => i.id), ['1'])
  index = updateApprovedIndex(index, art('1', { approvedArticle: null }))
  assert.equal(index.length, 0)
})

test('examples: same structure first, else same type, newest first, never the current article', () => {
  const index = [art('1'), art('2', { outlineStructure: { id: 'pillar' } }), art('3'), art('4', { outlineStructure: { id: 'pillar' }, activityType: 'editorial-originality' })].map(a => approvedRefOf(a)!)
  assert.deepEqual(pickExamples(index, { id: '3', outlineStructure: { id: 'toplist' } }, 2).map(i => i.id), ['1'])
  assert.deepEqual(pickExamples(index, { id: 'n', outlineStructure: { id: 'toplist' } }, 2).map(i => i.id), ['3', '1'])
  assert.deepEqual(pickExamples(index, { id: 'n', outlineStructure: { id: 'compare' } }, 5).map(i => i.id), ['3', '2', '1'])
  assert.deepEqual(pickExamples(index, { id: 'n', activityType: 'editorial-originality' }, 2).map(i => i.id), ['4'])
})

test('example content: G2 sees headings only, G3 the text without image placeholders', () => {
  const a = { draft: '# Title\n\nIntro\n\n![x](image-placeholder://1)\n\n## Part\n\nText\n\n### Sub' }
  assert.equal(exampleContent(a, 3), '# Title\n## Part\n### Sub')
  assert.ok(!exampleContent(a, 4).includes('image-placeholder'))
  assert.ok(exampleContent(a, 4).includes('Intro'))
})
