import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import test from 'node:test'
import ts from 'typescript'

async function fixture({ viewerFails = false, responseType = 'application/octet-stream', fetchFile } = {}) {
  const source = await readFile(new URL('../web/interact-bridge.js', import.meta.url), 'utf8')
  const start = source.indexOf('  preview = async function realPreview()')
  const end = source.indexOf('\n  let editViewMode', start)
  assert.ok(start >= 0 && end > start)
  const requests = [], rendered = [], destroyed = [], scrolls = []
  const doc = { style: {}, innerHTML: '', replaceChildren(child) { this.child = child } }
  const elements = { '#doc': doc, '#dock': { innerHTML: '' }, '#stage': { classList: { remove() {} } }, '#docFind': {}, '#find': {} }
  let current
  const runtime = { render(input) { rendered.push(input); return { destroy: () => destroyed.push(input.name) } } }
  const context = {
    preview: null, previewSequence: 0, activeOfficeViewer: null, editingDocId: '',
    pane: () => current, origPreview() {}, resolveApiBase: async () => '/api',
    apiJson: async () => ({ body: 'document text', items: [] }), splitTextToPages: text => [[text]], HEADERS: {},
    loadOfficeViewer: async () => { if (viewerFails) throw new Error('unavailable'); return runtime },
    fetch: async url => {
      requests.push(url)
      if (fetchFile) return fetchFile(url)
      return new Response('file bytes', { headers: { 'content-type': responseType } })
    },
    document: { createElement: () => ({ style: {} }) },
    viewer: { scrollTo(options) { scrolls.push({ ...options }) } },
    $: selector => elements[selector], Date,
    esc: value => value, renderHead() {}, btn: (action, label) => `<button data-do="${action}">${label}</button>`,
  }
  runInNewContext(source.slice(start, end), context)
  return { context, doc, requests, rendered, destroyed, scrolls, select: value => { current = value } }
}

for (const format of ['PPT', 'PPTX', 'DOC', 'DOCX', 'XLSX', 'PDF', 'PNG', 'MP3', 'MP4', 'TXT', 'HTML', 'MD']) {
  test(`${format} preview renders the original file with the shared viewer`, async () => {
    const view = await fixture()
    view.select({ id: 'one', name: 'Report', original: `report.${format.toLowerCase()}`, fmt: format })
    await view.context.preview()
    assert.deepEqual(view.requests, ['/api/docs/one/file'])
    assert.equal(view.rendered[0].name, `report.${format.toLowerCase()}`)
    assert.equal(await view.rendered[0].data.text(), 'file bytes')
    assert.equal(view.doc.child, view.rendered[0].container)
    assert.deepEqual(view.scrolls[0], { top: 0, left: 0, behavior: 'instant' })
    view.select(undefined)
    await view.context.preview()
    assert.deepEqual(view.destroyed, [`report.${format.toLowerCase()}`])
  })
}

test('markdown-only web clips use the same viewer with a markdown filename', async () => {
  const view = await fixture({ responseType: 'text/markdown; charset=utf-8' })
  view.select({ id: 'one', name: '网页剪藏', original: 'article.html', fmt: 'WEB' })
  await view.context.preview()
  assert.equal(view.rendered[0].name, 'article.html.md')
  assert.deepEqual(view.requests, ['/api/docs/one/file'])
})

test('viewer failure shows retry without switching to extracted text', async () => {
  const view = await fixture({ viewerFails: true })
  const document = { id: 'one', name: 'report.pptx', fmt: 'PPTX' }
  view.select(document)
  await view.context.preview()
  assert.match(view.doc.innerHTML, /文件预览不可用/)
  assert.match(view.doc.innerHTML, /realRetryPreview/)
  assert.equal(document._showText, undefined)
  assert.ok(!view.requests.some(url => url.includes('office-preview')))
})

test('a late file response cannot replace the newly selected file', async () => {
  let finish, started
  const requestStarted = new Promise(resolve => { started = resolve })
  const view = await fixture({ fetchFile: url => url.endsWith('/old/file')
    ? new Promise(resolve => { finish = resolve; started() })
    : Promise.resolve(new Response('new file')) })
  view.select({ id: 'old', name: 'old.pptx', fmt: 'PPTX' })
  const pending = view.context.preview()
  await requestStarted
  view.select({ id: 'new', name: 'new.txt', fmt: 'TXT' })
  await view.context.preview()
  finish(new Response('old bytes'))
  await pending
  assert.equal(view.rendered.length, 1)
  assert.equal(view.rendered[0].name, 'new.txt')
})

test('preview toolbar hides edit and layout switches but retains editing controls', async () => {
  const source = await readFile(new URL('../web/interact-bridge.js', import.meta.url), 'utf8')
  const start = source.indexOf('  renderHead = function realRenderHead()')
  const end = source.indexOf('\n\n  // 在行内更多菜单', start)
  assert.ok(start >= 0 && end > start)
  let current, buttons = ''
  const context = {
    renderHead: null, origRenderHead() {}, pane: () => current, editingDocId: '',
    $: () => ({ insertAdjacentHTML: (_position, html) => { buttons += html } }),
    isImg: format => format === 'PNG', media: format => format === 'MP4',
    btn: (action, title) => `${action}:${title};`,
  }
  runInNewContext(source.slice(start, end), context)
  for (const format of ['PPTX', 'DOCX', 'PDF', 'HTML', 'MD', 'PNG', 'MP4']) {
    current = { id: 'one', fmt: format }; buttons = ''
    context.renderHead()
    assert.doesNotMatch(buttons, /realToggleText|提取正文|版式预览|查看源码|realUniverEdit|realInlineEdit/)
  }
  context.editingDocId = 'one'; buttons = ''
  context.renderHead()
  assert.match(buttons, /realCancelEdit/)
  assert.match(buttons, /realSaveEdit/)
})

test('entering the editor cancels and destroys the previous file preview', async () => {
  const source = await readFile(new URL('../web/interact-bridge.js', import.meta.url), 'utf8')
  const start = source.indexOf('  function enterInlineEdit(d)')
  const end = source.indexOf('\n\n  // 资料信息弹窗', start)
  assert.ok(start >= 0 && end > start)
  let destroyed = 0, edited
  const context = {
    previewSequence: 4, activeOfficeViewer: { destroy: () => { destroyed++ } },
    current: 'one', editingDocId: '', editViewMode: '', closePop() {}, list() {},
    renderInlineEditor: value => { edited = value },
  }
  const enter = runInNewContext(`${source.slice(start, end)}\nenterInlineEdit`, context)
  const document = { id: 'one', fmt: 'MD' }
  enter(document)
  assert.equal(context.previewSequence, 5)
  assert.equal(destroyed, 1)
  assert.equal(context.activeOfficeViewer, null)
  assert.equal(edited, document)
})

test('PDF worker is resolved relative to the viewer script with the asset version', async () => {
  const source = await readFile(new URL('../src/web-open-file.ts', import.meta.url), 'utf8')
  const parsed = ts.createSourceFile('web-open-file.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const worker = parsed.statements.find(statement => ts.isFunctionDeclaration(statement) && statement.name?.text === 'pdfWorkerSrc')
  const scriptUrl = parsed.statements.find(statement => ts.isVariableStatement(statement) && statement.declarationList.declarations.some(declaration => declaration.name.getText(parsed) === 'viewerScriptUrl'))
  assert.ok(worker && scriptUrl)
  const code = ts.transpile(`let workerUrl; ${scriptUrl.getText(parsed)} ${worker.getText(parsed)}; pdfWorkerSrc()`, { target: ts.ScriptTarget.ES2022 })
  const result = runInNewContext(code, {
    document: { currentScript: { src: 'https://example.test/team/knowledge/open-file.js?v=123' } },
    window: { location: { href: 'https://example.test/team/knowledge/interact.html' } },
    __PDF_WORKER_FILE__: 'open-file-worker.mjs', URL,
  })
  assert.equal(result, 'https://example.test/team/knowledge/open-file-worker.mjs?v=123')
})