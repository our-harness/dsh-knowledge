export interface PreviewConversationFile {
  id: string
  name: string
  url: string
  kind: 'text' | 'binary'
}

export interface PreviewConversationService {
  input: { for(context: unknown): { addAttachments(ids: readonly string[]): boolean; state?: { getSnapshot(): { attachmentIds: readonly string[] } } } }
  createDrafts(sessionId: string, files: readonly File[], uploadImages: boolean): readonly { id: string }[]
  releaseDraftAttachments(attachments: readonly { id: string }[]): void
  resolveDraftAttachments?(ids: readonly string[]): readonly { id: string }[]
}

const attachedDrafts = new WeakMap<PreviewConversationService, Map<string, string>>()

export async function attachPreviewFile(
  service: PreviewConversationService,
  sessionId: string,
  context: unknown,
  file: PreviewConversationFile,
  signal: AbortSignal,
): Promise<void> {
  const key = JSON.stringify([sessionId, file.id])
  const input = service.input.for(context)
  const previous = attachedDrafts.get(service)?.get(key)
  if (previous && input.state?.getSnapshot().attachmentIds.includes(previous) && service.resolveDraftAttachments?.([previous]).some(draft => draft.id === previous)) return
  const response = await fetch(file.url, {
    credentials: 'include', cache: 'no-store', signal,
    headers: { 'x-dsh-knowledge-client': 'management-web', accept: '*/*' },
  })
  if (!response.ok) throw new Error(`读取文件失败（HTTP ${response.status}）`)
  const limit = 8 * 1024 * 1024
  const size = Number(response.headers.get('content-length') ?? 0)
  if (Number.isFinite(size) && size > limit) throw new Error('文件超过 8 MB，无法自动关联')
  const blob = file.kind === 'text'
    ? new Blob([await response.text().then(raw => {
        try {
          const parsed = JSON.parse(raw) as { body?: unknown }
          return typeof parsed.body === 'string' ? parsed.body : raw
        } catch { return raw }
      })], { type: 'text/markdown;charset=utf-8' })
    : await response.blob()
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
  if (blob.size > limit) throw new Error('文件超过 8 MB，无法自动关联')
  const name = file.kind === 'text' && !/\.[a-z0-9]+$/iu.test(file.name) ? `${file.name}.md` : file.name
  const drafts = service.createDrafts(sessionId, [new File([blob], name, { type: blob.type })], true)
  try {
    if (!input.addAttachments(drafts.map(draft => draft.id))) throw new Error('会话正忙，无法关联文件')
    const draftId = drafts[0]?.id
    if (draftId) {
      let entries = attachedDrafts.get(service)
      if (!entries) { entries = new Map(); attachedDrafts.set(service, entries) }
      entries.set(key, draftId)
    }
  } catch (error) {
    service.releaseDraftAttachments(drafts)
    throw error
  }
}