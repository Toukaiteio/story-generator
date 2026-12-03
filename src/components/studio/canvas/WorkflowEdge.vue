<script setup lang="ts">
import { computed } from 'vue'
import { BaseEdge, getSmoothStepPath, Position } from '@vue-flow/core'
import { EDGE_DOT_RADIUS, EDGE_TARGET_GAP } from '@/app/canvas'
import type { CSSProperties } from 'vue'

const props = defineProps<{
  sourceX: number
  sourceY: number
  targetX: number
  targetY: number
  centerX?: number
  markerEnd?: string
  interactionWidth?: number
  style?: CSSProperties
}>()

const path = computed(() => {
  const startX = props.sourceX + EDGE_DOT_RADIUS
  const endX = props.targetX - EDGE_DOT_RADIUS - EDGE_TARGET_GAP
  const { sourceY, targetY } = props
  const dy = targetY - sourceY

  if (Math.abs(dy) < 0.5) {
    return `M ${startX} ${sourceY} L ${endX} ${targetY}`
  }

  const gap = endX - startX
  if (gap < 8) {
    const midX = startX + gap / 2
    const radius = Math.min(4, Math.abs(dy) / 2)
    const yDir = dy > 0 ? 1 : -1
    return [
      `M ${startX} ${sourceY}`,
      `L ${midX - radius} ${sourceY}`,
      `Q ${midX} ${sourceY} ${midX} ${sourceY + radius * yDir}`,
      `L ${midX} ${targetY - radius * yDir}`,
      `Q ${midX} ${targetY} ${midX + radius} ${targetY}`,
      `L ${endX} ${targetY}`,
    ].join(' ')
  }

  const resolvedCenterX = props.centerX !== undefined
    ? Math.max(startX + 2, Math.min(endX - 2, props.centerX))
    : startX + gap / 2
  const leftSpace = resolvedCenterX - startX
  const rightSpace = endX - resolvedCenterX
  const offset = Math.max(1, Math.min(20, Math.min(leftSpace, rightSpace) - 1))
  const borderRadius = Math.max(2, Math.min(10, Math.abs(dy) / 2, leftSpace / 2, rightSpace / 2))
  const [route] = getSmoothStepPath({
    sourceX: startX,
    sourceY,
    targetX: endX,
    targetY,
    sourcePosition: Position.Right,
    targetPosition: Position.Left,
    centerX: resolvedCenterX,
    borderRadius,
    offset,
  })
  return route
})
</script>

<template>
  <BaseEdge :path="path" :marker-end="markerEnd" :interaction-width="interactionWidth ?? 16" :style="style" />
</template>
