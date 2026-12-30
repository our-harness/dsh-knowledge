import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import test from 'node:test'
import { parseHTML } from 'linkedom'
import React, { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import ts from 'typescript'

test('file conversations switch independently, start empty and restore newly created sessions', async () => {
  const source = await readFile(new URL('../src/client.tsx', import.meta.url), 'utf8')
  const parsed = ts.createSourceFile('client.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const declaration = parsed.statements.find(statement => ts.isFunctionDeclaration(statement) && statement.name?.text === 'FileScopedConversation')
  assert.ok(declaration)
  const javascript = ts.transpile(declaration.getText(parsed), { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS })
  const saved = new Map()
  const storage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) }
  const calls = []
  const NativeSessionPane = props => {
    calls.push({ sessionId: props.sessionId, directSession: props.directSession })
    return React.createElement('div', { 'data-session': props.sessionId }, `会话 ${props.sessionId}`)
  }
  const EmbeddedDshConversation = props => React.createElement('div', { 'data-session': props.targetSessionId }, `会话 ${props.targetSessionId}`)
  const component = runInNewContext(`${javascript}\nFileScopedConversation`, {
    require: createRequire(import.meta.url), exports: {}, useState, NativeSessionPane, EmbeddedDshConversation,
    globalThis: { localStorage: storage },
  })
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>')
  const previous = { window: globalThis.window, document: globalThis.document, act: globalThis.IS_REACT_ACT_ENVIRONMENT }
  globalThis.window = window
  globalThis.document = window.document
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const root = createRoot(window.document.getElementById('root'))
  let created = 0
  const sessions = { create: async () => `created-${++created}` }
  const conversation = { createDrafts() {}, input: { for() {} } }
  const render = async (id, sourceSessionId, native = false) => {
    const file = { id, name: id, url: `/docs/${id}`, kind: 'text' }
    await act(async () => root.render(React.createElement(component, {
      key: JSON.stringify(['/api', id, sourceSessionId]), file, sourceSessionId, sessions,
      apiBase: '/api', cwd: '/work', fileUpload: undefined,
      conversation,
      SessionProvider: native ? undefined : () => null, renderSlot: native ? undefined : () => null,
    })))
  }
  try {
    await render('one', 'source-one')
    assert.equal(window.document.querySelector('[data-session]').getAttribute('data-session'), 'source-one')
    await render('two', undefined)
    assert.match(window.document.body.textContent, /当前文件暂无对话/)
    assert.equal(window.document.querySelector('[data-session]'), null)
    await act(async () => window.document.querySelector('button').click())
    assert.equal(window.document.querySelector('[data-session]').getAttribute('data-session'), 'created-1')
    await render('one', 'source-one')
    assert.equal(window.document.querySelector('[data-session]').getAttribute('data-session'), 'source-one')
    await render('two', undefined, true)
    assert.equal(window.document.querySelector('[data-session]').getAttribute('data-session'), 'created-1')
    assert.deepEqual(calls.at(-1), { sessionId: 'created-1', directSession: true })
    await render('three', undefined, true)
    assert.match(window.document.body.textContent, /当前文件暂无对话/)
    assert.equal(created, 1)
  } finally {
    await act(async () => root.unmount())
    globalThis.window = previous.window
    globalThis.document = previous.document
    globalThis.IS_REACT_ACT_ENVIRONMENT = previous.act
  }
})