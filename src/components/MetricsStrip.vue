<script setup lang="ts">
import type { Metric } from '../core/types'
defineProps<{ metrics: Metric[] }>()
</script>

<template>
  <dl class="metrics"><div v-for="metric in metrics" :key="metric.label" class="metric">
    <dt>{{ metric.label }}</dt><dd><strong>{{ metric.value }}</strong><small>{{ metric.detail }}</small></dd>
  </div></dl>
</template>
