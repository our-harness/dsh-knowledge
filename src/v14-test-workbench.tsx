/**
 * 直接全屏挂载 interact.html 原型页面（100% 保留原型视觉、布局、图标、弹窗与交互流程，
 * 并通过 web/interact-bridge.js 无缝对接真实后端 REST API 与 SSE 实时推送）。
 */
import { useEffect, useState, type ReactElement, type ReactNode } from 'react'
import { withBrowserBasePath } from './base-path.js'

export interface V14Doc {
  id: string
  title: string
  originalFilename: string
  format: string
  sourceSessionId?: string
}

export function V14TestWorkbench(props: {
  apiBase: string
  onExit: () => void
  onOpenWiki: () => void
  onOpenConfig?: (() => void) | undefined
  onOpenEditor?: ((doc: V14Doc) => void) | undefined
  renderChatPane?: ((doc: V14Doc | undefined, overrideSessionId?: string) => ReactNode) | undefined
}): ReactElement {
  const interactUrl = withBrowserBasePath('/knowledge/interact.html')
  const [chatOpen, setChatOpen] = useState(true)
  const [activeDoc, setActiveDoc] = useState<V14Doc | undefined>(undefined)

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as {
        type?: string
        action?: string
        docId?: string
        title?: string
        originalFilename?: string
        format?: string
        sourceSessionId?: string
      } | null
      if (!data || data.type !== 'dsh-interact-action') return
      if (data.action === 'open-wiki') {
        props.onOpenWiki()
      } else if (data.action === 'open-settings') {
        props.onOpenConfig?.()
      } else if (data.action === 'exit-legacy') {
        props.onExit()
      } else if (data.action === 'toggle-chat') {
        if (data.docId) {
          setActiveDoc({
            id: data.docId,
            title: data.title || data.docId,
            originalFilename: data.originalFilename || data.title || data.docId,
            format: (data.format || 'md').toLowerCase(),
            ...(data.sourceSessionId ? { sourceSessionId: data.sourceSessionId } : {}),
          })
        }
        setChatOpen(prev => !prev)
      } else if (data.action === 'select-doc' && data.docId) {
        setActiveDoc({
          id: data.docId,
          title: data.title || data.docId,
          originalFilename: data.originalFilename || data.title || data.docId,
          format: (data.format || 'md').toLowerCase(),
          ...(data.sourceSessionId ? { sourceSessionId: data.sourceSessionId } : {}),
        })
      } else if (data.action === 'open-editor' && data.docId && props.onOpenEditor) {
        props.onOpenEditor({
          id: data.docId,
          title: data.title || data.docId,
          originalFilename: data.originalFilename || data.title || data.docId,
          format: (data.format || 'md').toLowerCase(),
          ...(data.sourceSessionId ? { sourceSessionId: data.sourceSessionId } : {}),
        })
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [props])

  const hasChat = props.renderChatPane !== undefined

  return (
    <div style={{ width: '100%', height: '100%', position: 'relative', display: 'flex', overflow: 'hidden', background: 'var(--dsh-bg, #ffffff)' }}>
      <div style={{ flex: 1, minWidth: 0, height: '100%', position: 'relative', overflow: 'hidden' }}>
        <iframe
          title="DSH 知识库 · 资料库"
          src={interactUrl}
          style={{ width: '100%', height: '100%', border: 0, display: 'block', background: '#ffffff' }}
        />
        {hasChat && !chatOpen && (
          <button
            type="button"
            onClick={() => setChatOpen(true)}
            title="展开 AI 对话侧栏"
            style={{
              position: 'absolute',
              right: 14,
              bottom: 18,
              zIndex: 20,
              padding: '7px 13px',
              borderRadius: 999,
              border: '1px solid var(--dsh-border, #d8e2e6)',
              background: 'var(--dsh-bg, #ffffff)',
              color: 'var(--dsh-fg, #0f172a)',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
              boxShadow: '0 6px 18px rgba(15, 23, 42, 0.12)',
            }}
          >
            AI 对话
          </button>
        )}
      </div>
      {hasChat && chatOpen && (
        <div
          className="dsh-v14-chat-side"
          style={{
            width: 390,
            minWidth: 320,
            maxWidth: '42%',
            flex: 'none',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            borderLeft: '1px solid var(--dsh-border, #e5e7eb)',
            background: 'var(--dsh-bg, #ffffff)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              height: 40,
              flex: 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '0 12px',
              borderBottom: '1px solid var(--dsh-border, #e5e7eb)',
              fontSize: 12.5,
              fontWeight: 600,
            }}
          >
            <span>AI 对话</span>
            <button
              type="button"
              onClick={() => setChatOpen(false)}
              title="收起 AI 对话侧栏"
              style={{
                border: '1px solid var(--dsh-border, #e5e7eb)',
                background: 'transparent',
                color: 'inherit',
                borderRadius: 6,
                padding: '2px 8px',
                fontSize: 11.5,
                cursor: 'pointer',
              }}
            >
              收起
            </button>
          </div>
          <div style={{ flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden' }}>
            {props.renderChatPane?.(activeDoc)}
          </div>
        </div>
      )}
    </div>
  )
}
