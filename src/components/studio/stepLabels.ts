import type { CanvasStepKind } from '@/types/canvas'

export const STEP_LABELS: Record<CanvasStepKind, string> = {
  plan: 'Plan',
  write: 'Write',
  proofread: 'Proofread',
  polish: 'Polish',
  sync: 'Sync elements',
  continue: 'Continue chapter',
  humanize: 'Humanize',
  summary: 'Summary',
}
