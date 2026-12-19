import { reactive } from 'vue'
import { useStyleReference } from '@/app'

const busy = reactive(new Set<string>())
const errors = reactive<Record<string, string>>({})
const progress = reactive<Record<string, { done: number; total: number }>>({})

/** Decompile state shared by the style list and the style editor; one job per style at a time. */
export function useStyleDecompile() {
  async function decompile(styleId: string): Promise<void> {
    if (!styleId || busy.has(styleId)) return
    busy.add(styleId)
    delete errors[styleId]
    delete progress[styleId]
    try {
      await useStyleReference().decompileStyle(styleId, (value) => { progress[styleId] = value })
    } catch (error: any) {
      errors[styleId] = error?.message || String(error)
    } finally {
      busy.delete(styleId)
      delete progress[styleId]
    }
  }

  return {
    isBusy: (styleId: string) => busy.has(styleId),
    errorFor: (styleId: string) => errors[styleId] ?? '',
    progressFor: (styleId: string) => progress[styleId] ?? null,
    decompile,
  }
}
