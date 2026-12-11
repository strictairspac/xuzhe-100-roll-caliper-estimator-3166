<script setup lang="ts">
import type { Field, InputValue } from '../core/types'
import { fieldValue } from '../core/validation'

const props = defineProps<{ field: Field; value: InputValue }>()
const emit = defineEmits<{ change: [value: InputValue] }>()
function update(event: Event) {
  emit('change', fieldValue((event.target as HTMLInputElement).value, props.field))
}
</script>

<template>
  <label class="field">
    <span>{{ field.label }}<small v-if="field.unit">{{ field.unit }}</small></span>
    <select v-if="field.type === 'select'" :value="value" :name="field.key" @change="update">
      <option v-for="option in field.options" :key="option">{{ option }}</option>
    </select>
    <input v-else :value="value" :name="field.key" :type="field.type" :min="field.min" :max="field.max" :step="field.step ?? 'any'" @input="update" />
  </label>
</template>
