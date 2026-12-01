import test from 'node:test'
import assert from 'node:assert/strict'
import { addComment, addReply, removeComment, removeReply, updateComment } from './articleComments.ts'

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

test('article comments: replies reopen the thread as unread for others; only the author or an admin deletes one', () => {
  let list = addComment([], { quote: 'q', body: 'first' }, writer)
  const id = list[0].id
  list = updateComment(list, id, { read: true }, reviewer)
  assert.throws(() => addReply(list, id, { body: ' ' }, reviewer), /trống/)
  list = addReply(list, id, { body: 'Fixed in para 2' }, reviewer, 't3')
  assert.equal(list[0].replies?.[0].author, 'rev@x')
  assert.deepEqual(list[0].readBy, ['rev@x'])
  const rid = list[0].replies![0].id
  assert.throws(() => removeReply(list, id, rid, writer), /người viết/)
  assert.equal(removeReply(list, id, rid, admin)[0].replies?.length, 0)
})

test('article comments: a Request Revision note is a general comment without a passage', () => {
  const list = addComment([], { kind: 'revision', quote: 'ignored', body: 'Sapo needs a cost line' }, reviewer)
  assert.equal(list[0].kind, 'revision')
  assert.equal(list[0].quote, '')
  assert.equal(addComment([], { quote: 'q', body: 'b' }, writer)[0].kind, 'passage')
})
