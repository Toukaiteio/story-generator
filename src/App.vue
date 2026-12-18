<script setup lang="ts">
import StorageSetupDialog from '@/components/workspace/StorageSetupDialog.vue'
import ToolCallLimitDialog from '@/components/workspace/ToolCallLimitDialog.vue'
</script>

<template>
  <router-view />
  <StorageSetupDialog />
  <ToolCallLimitDialog />
</template>
