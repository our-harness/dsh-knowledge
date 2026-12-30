import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import test from 'node:test'

test('preview chat reports the selected document only to the trusted host', async () => {
  const source = await readFile(new URL('../web/interact-bridge.js', import.meta.url), 'utf8')
  const start = source.indexOf('  let hostChatEnabled = false')
  const end = source.indexOf('  // 启动加载真实数据', start)
  assert.ok(start >= 0 && end > start)
  const messages = []
  const listeners = new Map()
  const headings = []
  const parent = { postMessage: (message, origin) => messages.push({ ...message, origin }) }
  const chatName = { hidden: false, parentElement: { insertAdjacentHTML: (_position, html) => headings.push(html) } }
  const hiddenAreas = new Map(['#messages', '.composeArea'].map(selector => [selector, { setAttribute(name, value) { this[name] = value } }]))
  let document = { id: 'one', name: 'Report', original: 'report.docx', fmt: 'DOCX', sourceSessionId: 'session-one' }
  let syncCount = 0
  const context = {
    window: { parent, location: { origin: 'https://example.test' }, addEventListener: (name, handler) => listeners.set(name, handler) },
    pane: () => document,
    spark: '<svg aria-hidden="true"><path fill="#14A6EA"></path></svg>',
    $: selector => selector === '#chatName' ? chatName : hiddenAreas.get(selector),
    syncLibraryPanels: () => { syncCount++ },
  }
  runInNewContext(source.slice(start, end), context)
  context.syncLibraryPanels()
  assert.equal(messages.length, 0)
  const receive = listeners.get('message')
  const handshake = { source: parent, origin: 'https://example.test', data: { type: 'dsh-interact-host', action: 'enable-chat' } }
  receive({ ...handshake, origin: 'https://other.test' })
  receive({ ...handshake, source: {} })
  assert.equal(messages.length, 0)
  receive(handshake)
  receive(handshake)
  assert.equal(chatName.hidden, true)
  assert.equal(headings.length, 1)
  assert.match(headings[0], /<svg.*#14A6EA/)
  assert.match(headings[0], /资料对话/)
  for (const area of hiddenAreas.values()) {
    assert.equal(area.inert, true)
    assert.equal(area['aria-hidden'], 'true')
  }
  assert.deepEqual(messages[0], {
    type: 'dsh-interact-action', action: 'preview-changed', docId: 'one', title: 'Report',
    originalFilename: 'report.docx', format: 'DOCX', sourceSessionId: 'session-one', origin: 'https://example.test',
  })
  document = { id: 'two', name: 'Notes', fmt: 'MD' }
  context.syncLibraryPanels()
  assert.equal(messages.at(-1).docId, 'two')
  assert.equal(messages.at(-1).sourceSessionId, '')
  document = undefined
  context.syncLibraryPanels()
  assert.equal(messages.at(-1).docId, '')
  assert.equal(syncCount, 3)
})