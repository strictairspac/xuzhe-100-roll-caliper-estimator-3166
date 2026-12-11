/**
 * 连续点查 20 个不同卷芯号的性能验收。
 * 口径：输完卷芯号开始计时，架位一出现就停表；20 个读数从短到长排序，
 * 第 19 个读数（下标 18）不超过 150 毫秒。
 *
 * 运行：node scripts/inventory-benchmark.ts
 */
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { createView, lookupByCore, seedSnapshot } from '../src/domain/inventory/engine.ts'

const snapshot = seedSnapshot(() => new Date().toISOString(), () => Math.random().toString(36).slice(2))
const view = createView(snapshot)

assert.equal(view.rolls.length, 600, '台账应有 600 卷膜')
const sample = view.rolls.slice(0, 20).map(roll => roll.coreNo)
assert.equal(new Set(sample).size, 20, '必须是 20 个不同卷芯号')

// 预热，排除首次 Map 访问的惰性开销
for (const coreNo of sample) lookupByCore(view, coreNo, () => performance.now())

const readings = sample.map(coreNo => {
  const { roll, elapsedMs } = lookupByCore(view, coreNo, () => performance.now())
  assert.ok(roll, '卷芯号必须能在索引中找到')
  return { coreNo, rollId: roll!.rollId, elapsedMs }
}).sort((a, b) => a.elapsedMs - b.elapsedMs)

const nineteenth = readings[18]
console.log('连续点查 20 个不同卷芯号（600 卷台账，单位 ms）：')
readings.forEach((row, index) => {
  console.log(`  ${String(index + 1).padStart(2, ' ')}. ${row.elapsedMs.toFixed(4).padStart(9)}  ${row.coreNo}  ${row.rollId}`)
})
console.log(`\n第 19 个读数（次慢）：${nineteenth.elapsedMs.toFixed(4)} ms，限值 150 ms`)

assert.ok(nineteenth.elapsedMs <= 150, `第 19 个读数 ${nineteenth.elapsedMs} ms 超过 150 ms`)
console.log('验收通过：第 19 个读数不超过 150 毫秒。')
