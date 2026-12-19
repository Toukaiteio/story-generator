import { onBeforeUnmount } from 'vue'
import { useStudioActions } from '@/app'
import type { Chapter } from '@/types/chapter'
import type { InlineReviewPayload } from './useInlineReview'

export interface InlineEditorHandle {
  appendInlineToken: (token: string) => void
  appendInlineReasoning?: (token: string) => void
  resetInlineStream?: () => void
  finishInline: () => void
  failInline: (message: string) => void
}

/**
 * Coordinates Ctrl+I inline rewrite and empty-cursor generation against the
 * live chapter draft without duplicating review or abort logic.
 */
export function useChapterInlineSession(options: {
  chapter?: () => Chapter | null
  targetId?: () => string | null
  title: () => string
  content: () => string
  proposeReview: (
    label: string,
    original: string,
    revised: string,
    range: { start: number; end: number },
    opts?: { base?: string; inline?: boolean },
  ) => boolean
  editorRef: () => InlineEditorHandle | null
  onError?: (message: string) => void
  onCompacted?: (savedTokens: number) => void
}) {
  const actions = useStudioActions()
  let controller: AbortController | null = null

  function abort() {
    controller?.abort()
    controller = null
  }

  async function runRequest(payload: InlineReviewPayload) {
    const chapter = options.chapter?.() ?? null
    const targetId = options.targetId ? options.targetId() : chapter?.id ?? null
    if (!targetId) return
    abort()
    controller = new AbortController()
    const signal = controller.signal
    const text = options.content()
    const base = text
    const editor = options.editorRef()
    const chapterTitle = options.title() || chapter?.title || ''

    try {
      const isRewrite = Boolean(payload.original.trim())
      let sawReasoning = false
      const turn = await actions.inlineAgentTurn(
        {
          targetId,
          directive: payload.instruction,
          original: payload.original,
          text,
          range: payload.range,
          chapterNumber: payload.context.chapterNumber,
          chapterTitle,
        },
        {
          signal,
          onToken: token => editor?.appendInlineToken(token),
          onReasoningToken: token => {
            if (token) sawReasoning = true
            editor?.appendInlineReasoning?.(token)
          },
          onReset: () => {
            sawReasoning = false
            editor?.resetInlineStream?.()
          },
        },
      )

      editor?.finishInline()
      if (signal.aborted) return
      if (!turn.text.trim()) {
        editor?.failInline(
          sawReasoning
            ? '模型思考结束后未输出正文（可能是 maxTokens 被思考耗尽），请增大模型最大输出或重试。'
            : 'The rewrite returned the same text',
        )
        return
      }
      const changed = options.proposeReview(
        isRewrite ? 'Inline edit' : 'Insert at cursor',
        payload.original,
        turn.text,
        payload.range,
        { base, inline: true },
      )
      if (!changed) editor?.failInline('The rewrite returned the same text')
      if (turn.compacted) options.onCompacted?.(turn.savedTokens)
    } catch (error: any) {
      if (error?.name === 'AbortError' || signal.aborted) {
        editor?.finishInline()
        return
      }
      const message = error?.message || 'Inline rewrite failed'
      editor?.failInline(message)
      options.onError?.(message)
    } finally {
      if (controller?.signal === signal) controller = null
    }
  }

  onBeforeUnmount(() => abort())

  return {
    abort,
    runRequest,
  }
}
