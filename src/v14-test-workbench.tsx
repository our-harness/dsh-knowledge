/**
 * 直接全屏挂载 interact.html 原型页面（100% 保留原型视觉、布局、图标、弹窗与交互流程，
 * 并通过 web/interact-bridge.js 无缝对接真实后端 REST API 与 SSE 实时推送）。
 */
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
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
  const frameRef = useRef<HTMLIFrameElement>(null)
  const [frameDocument, setFrameDocument] = useState<Document>()
  const [previewDoc, setPreviewDoc] = useState<V14Doc>()
  const [chatBounds, setChatBounds] = useState<{ left: number; top: number; width: number; height: number }>()

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frameRef.current?.contentWindow || event.origin !== window.location.origin) return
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
      if (data.action === 'preview-changed') {
        setPreviewDoc(data.docId ? {
          id: data.docId,
          title: data.title || data.docId,
          originalFilename: data.originalFilename || data.title || data.docId,
          format: (data.format || 'md').toLowerCase(),
          ...(data.sourceSessionId ? { sourceSessionId: data.sourceSessionId } : {}),
        } : undefined)
      } else if (data.action === 'open-wiki') {
        props.onOpenWiki()
      } else if (data.action === 'open-settings') {
        props.onOpenConfig?.()
      } else if (data.action === 'exit-legacy') {
        props.onExit()
      } else if (data.action === 'open-editor' && data.docId && props.onOpenEditor) {
        props.onOpenEditor({
          id: data.docId,
          title: data.title || data.docId,
          originalFilename: data.originalFilename || data.title || data.docId,
          format: (data.format || 'md').toLowerCase(),
        })
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [props])

  useEffect(() => {
    if (!frameDocument || !props.renderChatPane) return undefined
    const chat = frameDocument.querySelector<HTMLElement>('#chat')
    const header = chat?.querySelector<HTMLElement>('.subhead')
    if (!chat || !header) return undefined
    const updateBounds = () => {
      const rect = chat.getBoundingClientRect()
      const headerRect = header.getBoundingClientRect()
      const top = Math.max(rect.top, headerRect.bottom)
      const inset = frameDocument.defaultView?.matchMedia('(min-width: 981px)').matches ? 5 : 0
      const next = rect.width > inset && rect.height > 0 && top < rect.bottom
        ? { left: rect.left + inset, top, width: rect.width - inset, height: rect.bottom - top }
        : undefined
      setChatBounds(previous => previous?.left === next?.left && previous?.top === next?.top && previous?.width === next?.width && previous?.height === next?.height ? previous : next)
    }
    const resizeObserver = new ResizeObserver(updateBounds)
    resizeObserver.observe(chat)
    resizeObserver.observe(header)
    const mutationObserver = new MutationObserver(updateBounds)
    mutationObserver.observe(frameDocument.querySelector('.workspace') ?? chat, { attributes: true, attributeFilter: ['class', 'style'] })
    mutationObserver.observe(chat, { attributes: true, attributeFilter: ['class', 'hidden', 'style'] })
    frameDocument.defaultView?.addEventListener('resize', updateBounds)
    updateBounds()
    return () => {
      resizeObserver.disconnect()
      mutationObserver.disconnect()
      frameDocument.defaultView?.removeEventListener('resize', updateBounds)
    }
  }, [frameDocument, Boolean(props.renderChatPane)])

  return (
    <div style={{ width: '100%', height: '100%', position: 'relative', overflow: 'hidden', background: '#ffffff' }}>
      <iframe
        ref={frameRef}
        title="DSH 知识库 · 资料库"
        src={interactUrl}
        style={{ width: '100%', height: '100%', border: 0, display: 'block', background: '#ffffff' }}
        onLoad={event => {
          setPreviewDoc(undefined)
          setFrameDocument(event.currentTarget.contentDocument ?? undefined)
          if (props.renderChatPane) event.currentTarget.contentWindow?.postMessage({ type: 'dsh-interact-host', action: 'enable-chat' }, window.location.origin)
        }}
      />
      {props.renderChatPane && previewDoc && (
        <div className="dsh-knowledge-preview-chat" style={{ position: 'absolute', display: 'flex', flexDirection: 'column', overflow: 'hidden', background: '#fff', ...(chatBounds ?? { left: 0, top: 0, width: 0, height: 0 }), visibility: chatBounds ? 'visible' : 'hidden' }}>
          {props.renderChatPane(previewDoc)}
        </div>
      )}
    </div>
  )
}
