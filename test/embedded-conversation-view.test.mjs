import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import test from 'node:test'
import ts from 'typescript'

test('embedded conversation renders the host active view without overriding its data source', async () => {
  const source = await readFile(new URL('../src/client.tsx', import.meta.url), 'utf8')
  const parsed = ts.createSourceFile('client.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const declaration = parsed.statements.find(statement => ts.isFunctionDeclaration(statement) && statement.name?.text === 'EmbeddedConversationChatView')
  assert.ok(declaration)
  const javascript = ts.transpile(declaration.getText(parsed), { target: ts.ScriptTarget.ES2022 })
  const renderEmbedded = runInNewContext(`${javascript}\nEmbeddedConversationChatView`)

  const hostSource = await readFile(new URL('../node_modules/@deepseek-ai/dsh-client-ui-conversation/lib/client.js', import.meta.url), 'utf8')
  const start = hostSource.indexOf('\t\tfunction DefaultConversationViews(')
  const end = hostSource.indexOf('\n\t\t}', start)
  assert.ok(start >= 0 && end > start)
  const hostContext = {
    react: { useEffect() {} },
    react_jsx_runtime: { jsx: (_type, props) => props.children },
    ConversationRoot_module_css_default: { viewArea: 'view-area' },
    resolveActiveView: (tabs, selected) => tabs.find(tab => tab.id === selected) ?? tabs.find(tab => tab.id === 'chat'),
    conversationPhase: () => 'active',
  }
  const renderHost = runInNewContext(`${hostSource.slice(start, end + 4)}\nDefaultConversationViews`, hostContext)
  for (const activeView of ['chat', 'other']) {
    const calls = []
    const content = renderEmbedded({ renderSlot: (slot, props) => {
      assert.equal(slot, 'conversation.session')
      return renderHost({
        ...props,
        useSession: selector => selector({ blank: false }),
        useConversation: selector => selector({}),
        useConversationViews: selector => selector([{ id: 'chat' }, { id: 'other' }]),
        inputActions: {},
        useStore: selector => selector({ view: activeView }),
        actions: {},
        renderSlot: (_name, _props, options) => {
          calls.push(options.only)
          return options.only === activeView ? '会话内容' : null
        },
        useInspectCall: selector => selector(undefined),
      })
    } })
    assert.deepEqual(calls, [activeView])
    assert.equal(content, '会话内容')
  }
})