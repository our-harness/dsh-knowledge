import assert from 'node:assert/strict'
import test from 'node:test'
import { attachPreviewFile } from '../lib/file-conversation-attachment.js'

test('attachPreviewFile adds current document content to the target session draft', async t => {
  const previousFetch = globalThis.fetch
  t.after(() => { globalThis.fetch = previousFetch })
  globalThis.fetch = async (url, options) => {
    assert.equal(url, '/docs/one/text')
    assert.equal(options.credentials, 'include')
    return new Response(JSON.stringify({ body: '文件正文' }), { headers: { 'content-type': 'application/json' } })
  }
  const context = {}, calls = []
  const service = {
    createDrafts(sessionId, files, uploadImages) {
      calls.push({ sessionId, file: files[0], uploadImages })
      return [{ id: 'draft-one' }]
    },
    input: { for(value) { assert.equal(value, context); return { addAttachments(ids) { calls.push(ids); return true } } } },
    releaseDraftAttachments() { assert.fail('successful drafts must not be released') },
  }
  await attachPreviewFile(service, 'session-one', context, { id: 'one', name: '报告', url: '/docs/one/text', kind: 'text' }, new AbortController().signal)
  assert.equal(calls[0].sessionId, 'session-one')
  assert.equal(calls[0].file.name, '报告.md')
  assert.equal(await calls[0].file.text(), '文件正文')
  assert.equal(calls[0].uploadImages, true)
  assert.deepEqual(calls[1], ['draft-one'])
})

test('attachPreviewFile releases drafts when the session cannot accept them', async t => {
  const previousFetch = globalThis.fetch
  t.after(() => { globalThis.fetch = previousFetch })
  globalThis.fetch = async () => new Response('body')
  const drafts = [{ id: 'draft-one' }]
  let released
  const service = {
    createDrafts: () => drafts,
    input: { for: () => ({ addAttachments: () => false }) },
    releaseDraftAttachments: value => { released = value },
  }
  await assert.rejects(attachPreviewFile(service, 'session', {}, { id: 'one', name: 'a.txt', url: '/file', kind: 'binary' }, new AbortController().signal), /会话正忙/)
  assert.equal(released, drafts)
})

test('switching files associates the current file and restores missing drafts without duplicates', async t => {
  const previousFetch = globalThis.fetch
  t.after(() => { globalThis.fetch = previousFetch })
  const fetched = [], contexts = new Map(), drafts = new Map()
  globalThis.fetch = async url => { fetched.push(url); return new Response(`content of ${url}`) }
  const service = {
    input: { for(context) {
      if (!contexts.has(context)) contexts.set(context, [])
      return {
        state: { getSnapshot: () => ({ attachmentIds: contexts.get(context) }) },
        addAttachments(ids) { contexts.get(context).push(...ids); return true },
      }
    } },
    createDrafts(sessionId, files) {
      const draft = { id: `draft-${drafts.size + 1}`, sessionId, file: files[0] }
      drafts.set(draft.id, draft)
      return [draft]
    },
    resolveDraftAttachments: ids => ids.map(id => drafts.get(id)).filter(Boolean),
    releaseDraftAttachments() {},
  }
  const firstContext = {}, secondContext = {}, signal = new AbortController().signal
  const first = { id: 'one', name: 'one.txt', url: '/one', kind: 'text' }
  const second = { id: 'two', name: 'two.txt', url: '/two', kind: 'text' }
  await attachPreviewFile(service, 'session-one', firstContext, first, signal)
  await attachPreviewFile(service, 'session-two', secondContext, second, signal)
  await attachPreviewFile(service, 'session-one', firstContext, first, signal)
  assert.deepEqual(fetched, ['/one', '/two'])
  assert.equal(drafts.get(contexts.get(firstContext)[0]).file.name, 'one.txt')
  assert.equal(drafts.get(contexts.get(secondContext)[0]).file.name, 'two.txt')
  contexts.set(firstContext, [])
  await attachPreviewFile(service, 'session-one', firstContext, first, signal)
  assert.deepEqual(fetched, ['/one', '/two', '/one'])
  assert.equal(drafts.get(contexts.get(firstContext)[0]).file.name, 'one.txt')
})

test('an aborted file switch never adds a stale attachment', async t => {
  const previousFetch = globalThis.fetch
  t.after(() => { globalThis.fetch = previousFetch })
  let finish
  globalThis.fetch = () => new Promise(resolve => { finish = resolve })
  let added = false
  const service = {
    input: { for: () => ({ addAttachments() { added = true; return true } }) },
    createDrafts: () => [{ id: 'stale' }],
    releaseDraftAttachments() {},
  }
  const controller = new AbortController()
  const pending = attachPreviewFile(service, 'old-session', {}, { id: 'old', name: 'old.txt', url: '/old', kind: 'text' }, controller.signal)
  controller.abort()
  finish(new Response('old content'))
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(added, false)
})