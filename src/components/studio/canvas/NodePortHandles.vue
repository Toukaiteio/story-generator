<script setup lang="ts">
import { computed } from 'vue'
import { Handle, Position } from '@vue-flow/core'
import { translatePhrase } from '@/i18n'
import { portColor } from './ports'
import type { NodePort, NodePorts } from './ports'

const props = defineProps<{ ports: NodePorts }>()

const tr = translatePhrase

const rows = computed(() => {
  const count = Math.max(props.ports.inputs.length, props.ports.outputs.length)
  return Array.from({ length: count }, (_, index) => ({
    input: props.ports.inputs[index] ?? null,
    output: props.ports.outputs[index] ?? null,
  }))
})

const colorOf = (port: NodePort) => port.color ?? portColor(port.type)
const dotStyle = (port: NodePort) => ({
  borderColor: port.optional ? colorOf(port) : '#ffffff',
  backgroundColor: port.optional ? '#ffffff' : colorOf(port),
})
</script>

<template>
  <div v-if="rows.length" class="node-ports">
    <div v-for="(row, index) in rows" :key="index" class="node-ports__row">
      <div class="node-ports__side node-ports__side--in">
        <template v-if="row.input">
          <Handle
            :id="row.input.id"
            type="target"
            :position="Position.Left"
            class="node-ports__handle"
            :class="row.input.optional ? 'node-ports__handle--optional' : ''"
            :style="dotStyle(row.input)"
            :title="tr(row.input.label)"
          />
          <span
            class="node-ports__label"
            :class="row.input.optional ? 'node-ports__label--optional' : ''"
            :title="tr(row.input.label)"
          >
            {{ tr(row.input.label) }}
          </span>
          <span v-if="row.input.optional" class="node-ports__optional">{{ tr('Optional') }}</span>
        </template>
      </div>
      <div v-if="props.ports.outputs.length" class="node-ports__side node-ports__side--out">
        <template v-if="row.output">
          <span v-if="row.output.optional" class="node-ports__optional">{{ tr('Optional') }}</span>
          <span
            class="node-ports__label"
            :class="row.output.optional ? 'node-ports__label--optional' : ''"
            :title="tr(row.output.label)"
          >
            {{ tr(row.output.label) }}
          </span>
          <Handle
            :id="row.output.id"
            type="source"
            :position="Position.Right"
            class="node-ports__handle"
            :class="row.output.optional ? 'node-ports__handle--optional' : ''"
            :style="dotStyle(row.output)"
            :title="tr(row.output.label)"
          />
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.node-ports {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 6px 0;
}

.node-ports__row {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 21px;
  padding: 0 11px;
}

.node-ports__side {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 5px;
}

.node-ports__side--out {
  margin-left: auto;
  justify-content: flex-end;
  text-align: right;
}

.node-ports__label {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: 11px;
  line-height: 15px;
  font-weight: 500;
  color: rgb(60 60 67 / 0.78);
}

.node-ports__label--optional {
  font-weight: 400;
  color: rgb(60 60 67 / 0.56);
}

.node-ports__optional {
  flex-shrink: 0;
  border-radius: 999px;
  background: rgb(0 0 0 / 0.045);
  padding: 1px 5px;
  font-size: 9.5px;
  line-height: 12px;
  color: rgb(60 60 67 / 0.52);
}

.node-ports__handle {
  width: 10px !important;
  height: 10px !important;
  min-width: 10px !important;
  min-height: 10px !important;
  border: 2px solid;
  border-radius: 50% !important;
  box-shadow: 0 0 0 1px rgb(0 0 0 / 0.1), 0 1px 2px rgb(0 0 0 / 0.12);
}

:deep(.vue-flow__handle-left.node-ports__handle) {
  left: -0.5px;
}

:deep(.vue-flow__handle-right.node-ports__handle) {
  right: -0.5px;
}
</style>
