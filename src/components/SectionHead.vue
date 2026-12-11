<script setup lang="ts">
defineProps<{ title: string; hint: string }>()
</script>

<template>
  <header class="page-heading"><div><h1>{{ title }}</h1><p>{{ hint }}</p></div><slot /></header>
</template>
