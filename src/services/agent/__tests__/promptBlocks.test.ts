import { describe, expect, it } from 'vitest'
import { stepInstructionBlock, workflowPositionBlock } from '@/services/agent/promptBlocks'

describe('stepInstructionBlock', () => {
  it('returns an empty string for empty or non-string input', () => {
    expect(stepInstructionBlock('')).toBe('')
    expect(stepInstructionBlock('   ')).toBe('')
    expect(stepInstructionBlock(undefined)).toBe('')
    expect(stepInstructionBlock(42)).toBe('')
  })

  it('wraps the directive as a stable prompt block', () => {
    expect(stepInstructionBlock('  - Focus on timeline  ')).toBe(
      'Step directive (from the selected workflow node; obey over defaults):\n- Focus on timeline\n\n',
    )
  })

  it('leaves the canvas-only prompt byte-identical when no directive is set', () => {
    const canvas = 'Workflow position\n- Chain slot 1'
    expect(workflowPositionBlock(canvas) + stepInstructionBlock('')).toBe(workflowPositionBlock(canvas))
  })
})
