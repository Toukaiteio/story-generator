import { useStoryProject, useWritingStyleLibrary } from './data'
import { buildWritingStyleSnapshot } from './writingStyles'
import { resolveModel } from './modelResolver'
import { distillStyleFromReference } from '@/services/agent/styleDistiller'
import { languageOfText } from '@/services/chapterSource/spec'
import { STYLE_REFERENCE_MAX_CHARS } from '@/services/writingStyle/storage'
import type { StyleReferenceSample } from '@/types/writingStyle'

export { STYLE_REFERENCE_MAX_CHARS }

/**
 * Distills a style's reference prose into a validated guide via Analyzer ->
 * blind Recreator -> Judge (up to 3 rounds), then syncs the active project.
 */
export function useStyleReference() {
  const library = useWritingStyleLibrary()
  const projectStore = useStoryProject()

  function syncProject(styleId: string): Promise<unknown> {
    const project = projectStore.activeProject
    if (!project || project.styleId !== styleId) return Promise.resolve()
    const style = library.getStyleById(styleId)
    if (!style) return Promise.resolve()
    return projectStore.updateProject(project.id, {
      style: style.content,
      writingStyleSnapshot: buildWritingStyleSnapshot(style, style.content),
    })
  }

  async function decompileStyle(
    styleId: string,
    onProgress?: (progress: { done: number; total: number }) => void,
  ): Promise<StyleReferenceSample[]> {
    const style = library.getStyleById(styleId)
    const reference = style?.reference?.trim()
    if (!style || !reference) return []
    const { modelRef, contextTokens, maxTokens } = resolveModel('skillAgent')
    const result = await distillStyleFromReference(reference, {
      modelRef,
      contextTokens,
      maxTokens: maxTokens ?? 64000,
      language: projectStore.activeProject?.language || languageOfText(reference),
      onProgress,
    })
    const samples: StyleReferenceSample[] = result.sampleOutput
      ? [{
          source: result.critique
            ? `# 验证结果\n- 轮次: ${result.rounds}\n- 判定: ${result.passed ? '通过' : '未通过（保留最优）'}\n- 评语: ${result.critique}`
            : `# 验证结果\n- 轮次: ${result.rounds}`,
          text: result.sampleOutput,
        }]
      : []
    library.updateStyle(styleId, {
      content: result.guide,
      skill: result.skill,
      samples,
    })
    await syncProject(styleId)
    return samples
  }

  return { decompileStyle, syncProject }
}
