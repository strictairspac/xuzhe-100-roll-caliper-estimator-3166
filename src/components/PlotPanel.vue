<script setup lang="ts">
import { computed } from 'vue'
import type { Plot } from '../core/types'
import { numberLabel } from '../core/workspace'

function chartScale(plot: Plot) {
  const values = plot.marks.flatMap(mark => [mark.value, mark.limit ?? mark.value])
  const lo = Math.min(0, ...values)
  const hi = Math.max(0, ...values)
  const size = hi - lo || 1
  return (value: number) => (value - lo) / size
}

const props = defineProps<{ plot: Plot }>()
const rows = computed(() => {
  const scale = chartScale(props.plot)
  const start = scale(0) * 100
  return props.plot.marks.slice(0, 12).map(mark => {
    const position = scale(mark.value) * 100
    return {
      ...mark,
      title: [mark.label, mark.group].filter(Boolean).join(' · '),
      fill: { left: Math.min(start, position) + '%', width: Math.abs(position - start) + '%' },
      limitStyle: mark.limit === undefined ? undefined : { left: 'min(calc(100% - 2px), ' + (scale(mark.limit) * 100) + '%)' },
    }
  })
})
</script>

<template>
  <figure class="plot" :data-variant="plot.variant">
    <figcaption>{{ plot.title }}<span class="chart-unit">{{ plot.unit }}</span></figcaption>
    <svg v-if="plot.layout" class="plot-diagram" :viewBox="'0 0 ' + plot.layout.width + ' ' + plot.layout.height" role="img" :aria-label="plot.title">
      <g v-for="(block, index) in plot.layout.blocks" :key="'block-' + index" :data-tone="block.tone">
        <title v-if="block.label">{{ block.label }}</title>
        <rect :x="block.x" :y="block.y" :width="block.width" :height="block.height" />
        <text v-if="block.label && block.width >= plot.layout.width / 12" :x="block.x + block.width / 2" :y="block.y + block.height / 2"
          :font-size="plot.layout.width / 43" text-anchor="middle" dominant-baseline="central">{{ block.label }}</text>
      </g>
      <template v-for="(path, index) in plot.layout.paths" :key="'path-' + index">
        <polygon v-if="path.filled" :points="path.points.map(point => point.join(',')).join(' ')" :fill="path.color" />
        <polyline v-else :data-tone="path.tone" :points="path.points.map(point => point.join(',')).join(' ')" />
      </template>
    </svg>
    <p v-if="!plot.marks.length && !plot.layout">当前输入没有可绘制的数据。</p>
    <ol class="plot-list"><li v-for="(mark, index) in rows" :key="index" class="plot-row">
      <span :title="mark.title">{{ mark.label }}</span>
      <span class="track" aria-hidden="true"><span class="track-fill" :style="mark.fill" /><span v-if="mark.limitStyle" class="track-limit" :style="mark.limitStyle" /></span>
      <output>{{ numberLabel(mark.value) }}</output>
    </li></ol>
    <small v-if="plot.marks.length > 12">展示前 12 项，完整发现见下方和导出文件。</small>
  </figure>
</template>
