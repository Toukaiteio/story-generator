/**
 * One canvas block shared by writer/proofreader/polisher prompts. The text is
 * deterministic — canvas structure only changes on explicit edit, never on
 * generation — so the block stays byte-stable across a run and keeps provider
 * prefix caches hitting (AGENTS.md stable-prefix rule).
 */
export function workflowPositionBlock(canvasContext: unknown): string {
  const text = typeof canvasContext === 'string' ? canvasContext.trim() : ''
  if (!text) return ''
  return `Workflow Position (links the author laid on the story canvas; obey these over defaults):\n${text}\n\n`
}

/** Directions configured on the workflow node that launched this generation. */
export function stepInstructionBlock(text: unknown): string {
  const directive = typeof text === 'string' ? text.trim() : ''
  if (!directive) return ''
  return `Step directive (from the selected workflow node; obey over defaults):\n${directive}\n\n`
}
