import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import test from 'node:test'
import { parseHTML } from 'linkedom'
import React, { act, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import ts from 'typescript'

test('new embedded conversation waits until the current file is attached', async () => {
  const source = await readFile(new URL('../src/client.tsx', import.meta.url), 'utf8')
  const parsed = ts.createSourceFile('client.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const declaration = parsed.statements.find(statement => ts.isFunctionDeclaration(statement) && statement.name?.text === 'EmbeddedDshConversation')
  assert.ok(declaration)
  const javascript = ts.transpile(declaration.getText(parsed), { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS })
  let finishAttachment, attachArgs
  const attached = new Promise(resolve => { finishAttachment = resolve })
  const saved = new Map()
  const component = runInNewContext(`${javascript}\nEmbeddedDshConversation`, {
    exports: {}, require: createRequire(import.meta.url), useEffect, useState, AbortController,
    globalThis: { localStorage: { getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, value) } },
    attachPreviewFile: (...args) => { attachArgs = args; return attached },
  })
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>')
  const previous = { window: globalThis.window, document: globalThis.document, act: globalThis.IS_REACT_ACT_ENVIRONMENT }
  globalThis.window = window
  globalThis.document = window.document
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const root = createRoot(window.document.getElementById('root'))
  const context = {}, service = {}, file = { id: 'one', name: 'one.txt', url: '/one', kind: 'text' }
  let released = 0
  const sessions = { retain: () => ({ ready: Promise.resolve({ ctx: context }), release: () => { released++ } }) }
  try {
    await act(async () => root.render(React.createElement(component, {
      sessions, targetSessionId: 'session-one', cwd: undefined,
      SessionProvider: ({ children }) => React.createElement('div', null, children),
      renderSlot: () => React.createElement('div', { 'data-composer': '' }, '可以发送'),
      attachment: { file, conversation: service },
    })))
    assert.match(window.document.body.textContent, /正在关联当前文件/)
    assert.equal(window.document.querySelector('[data-composer]'), null)
    assert.equal(attachArgs[0], service)
    assert.equal(attachArgs[1], 'session-one')
    assert.equal(attachArgs[2], context)
    assert.equal(attachArgs[3], file)
    await act(async () => { finishAttachment(); await attached })
    assert.ok(window.document.querySelector('[data-composer]'))
    assert.equal(saved.size, 0)
  } finally {
    await act(async () => root.unmount())
    assert.equal(released, 1)
    globalThis.window = previous.window
    globalThis.document = previous.document
    globalThis.IS_REACT_ACT_ENVIRONMENT = previous.act
  }
})