<script setup lang="ts">
import { scenarios } from '../domain/controls'
defineProps<{ active: number }>()
defineEmits<{ choose: [index: number] }>()
</script>

<template>
  <div class="scenarios" aria-label="演算方案">
    <button v-for="(scenario, index) in scenarios" :key="scenario.name" type="button" :data-testid="'preset-' + index"
      class="scenario" :aria-pressed="active === index" @click="$emit('choose', index)">
      <strong>{{ scenario.name }}</strong><small>{{ scenario.description }}</small>
    </button>
  </div>
</template>
