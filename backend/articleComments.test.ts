import test from 'node:test'
import assert from 'node:assert/strict'
import { addComment, removeComment, updateComment } from './articleComments.ts'

const writer = { email: 'writer@x', role: 'user' }, reviewer = { email: 'rev@x', role: 'reviewer' }, admin = { email: 'admin@x', role: 'admin' }

test('article comments: add, read, resolve, reopen, delete rights', () => {
  assert.throws(() => addComment([], { quote: ' ', body: 'x' }, writer), /bôi đen/)
  assert.throws(() => addComment([], { quote: 'q', body: '' }, writer), /trống/)
  let list = addComment(undefined, { quote: '  2D animation   builds ', prefix: 'a', suffix: 'b', body: 'Check this' }, writer, 't1')
  assert.equal(list[0].quote, '2D animation builds')
  assert.deepEqual(list[0].readBy, ['writer@x'])
  const id = list[0].id
  list = updateComment(list, id, { read: true }, reviewer)
  assert.deepEqual(list[0].readBy, ['writer@x', 'rev@x'])
  list = updateComment(list, id, { resolved: true }, reviewer, 't2')
  assert.equal(list[0].resolvedBy, 'rev@x')
  list = updateComment(list, id, { resolved: false }, writer)
  assert.equal(list[0].resolvedAt, null)
  assert.throws(() => updateComment(list, 'nope', { read: true }, writer), /không còn/)
  assert.throws(() => removeComment(list, id, reviewer), /người viết/)
  assert.equal(removeComment(list, id, admin).length, 0)
  assert.equal(removeComment(list, id, writer).length, 0)
})
