<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  cuttableSummary,
  lookupByCore,
  stationImpact,
  type InventoryEvent,
  type RollView,
} from '../domain/inventory/engine'
import { useInventory } from '../domain/inventory/store'
import { seedRecords } from '../domain/records'
import { scenarios } from '../domain/controls'
import { evaluate } from '../domain/analysis'
import SectionHead from '../components/SectionHead.vue'
import { rowTime } from '../core/workspace'

const inventory = useInventory()

/* ------------------------------ 窄幅字带复算 ------------------------------ */
const ribbonScenario = scenarios[0]
const lengthReadyIds = computed(() => {
  const result = evaluate(seedRecords, ribbonScenario.values)
  return seedRecords
    .filter(item => result.findings.find(finding => finding.id === item.id)?.value === '可排整段裁切')
    .map(item => item.id)
})
const beforeCount = computed(() => lengthReadyIds.value.length)
const summary = computed(() => cuttableSummary(inventory.view, lengthReadyIds.value))
const ribbonRoll = computed(() => inventory.view.byRoll.get('R1') ?? null)

/* -------------------------------- 卷芯号点查 ------------------------------- */
const query = ref('')
const found = ref<RollView | null>(null)
const lastElapsed = ref<number | null>(null)
const lookupError = ref('')

function search() {
  lookupError.value = ''
  const term = query.value.trim()
  if (!term) {
    lookupError.value = '请输入卷芯号或卷号。'
    found.value = null
    return
  }
  const view = inventory.view
  const byCore = view.byCore.get(term)
  const byRoll = view.byRoll.get(term)
  if (byCore) {
    const { elapsedMs } = lookupByCore(view, term)
    lastElapsed.value = elapsedMs
    found.value = byCore
  } else if (byRoll) {
    const { elapsedMs } = lookupByCore(view, byRoll.coreNo)
    lastElapsed.value = elapsedMs
    found.value = byRoll
  } else {
    found.value = null
    lookupError.value = '台账中没有这个卷芯号 / 卷号。'
  }
}

/* --------------------------- 20 个不同卷号连续点查 --------------------------- */
type BenchRow = { coreNo: string; rollId: string; elapsedMs: number }
const benchRows = ref<BenchRow[]>([])
const bench19th = ref<number | null>(null)
const benchPassed = ref(false)
const benchRuns = ref(0)

function runBenchmark() {
  const view = inventory.view
  const distinct = view.rolls.slice(0, 20).map(roll => roll.coreNo)
  if (new Set(distinct).size !== 20) throw new Error('连续点查必须是 20 个不同卷号')
  const rows: BenchRow[] = distinct.map(coreNo => {
    const { roll, elapsedMs } = lookupByCore(view, coreNo)
    return { coreNo, rollId: roll?.rollId ?? '—', elapsedMs }
  })
  rows.sort((a, b) => a.elapsedMs - b.elapsedMs)
  benchRows.value = rows
  // 从短到长排，第 19 个读数（下标 18）不超过 150 毫秒
  bench19th.value = rows[18].elapsedMs
  benchPassed.value = rows[18].elapsedMs <= 150
  benchRuns.value += 1
}

/* -------------------------------- 工位排程 -------------------------------- */
const impact = computed(() => stationImpact(inventory.view))
const stationError = ref('')

function reserve(orderId: string, note: string) {
  stationError.value = ''
  const event: InventoryEvent = {
    id: '', baseRevision: 0, at: '', type: 'station', orderId, action: 'reserve', note,
  }
  const result = inventory.submit([event])
  if (result.rejected.length) stationError.value = result.rejected[0].reason
}

/* ------------------------------ 并发冲突演练 ------------------------------- */
const conflictNote = ref('')
const rejectedLog = ref<string[]>([])

/** 模拟南架那份从盘点开始没关过的页面，重开后用旧基线把杏色改回原架。 */
function replayStaleMoveBack() {
  conflictNote.value = ''
  const r2 = inventory.view.byRoll.get('R2')
  if (!r2) return
  const event: InventoryEvent = {
    id: '', baseRevision: 0, at: '', type: 'move',
    rollId: 'R2', coreNo: r2.coreNo, from: '备料架', to: '原架', stand: '南架',
    note: '两份页面关掉再开，南架旧页面凭旧快照把杏色退回原架。',
  }
  const result = inventory.submitStale(event, 0)
  if (result.rejected.length) {
    rejectedLog.value.unshift('已拒绝：' + result.rejected[0].reason)
    conflictNote.value = '迟到的旧快照未生效，杏色绢纹膜仍只在备料架。'
  } else {
    conflictNote.value = '警告：旧页面改动竟然生效了，并发保护缺失。'
  }
}

/** 找到松影灰实卷并核实卷芯号，冲突解除。 */
function resolveRibbonRoll() {
  conflictNote.value = ''
  const r1 = inventory.view.byRoll.get('R1')
  if (!r1) return
  const event: InventoryEvent = {
    id: '', baseRevision: 0, at: '', type: 'resolve',
    rollId: 'R1', coreNo: r1.coreNo, location: '南架 A-07', stand: '南架',
    note: '架上找到实卷，卷芯号与卸卷回条一致，北架外标为同卷外移。',
  }
  inventory.submit([event])
  conflictNote.value = '松影灰哑膜已核实，可直接裁口径恢复计入。'
}

const apricot = computed(() => inventory.view.byRoll.get('R2') ?? null)
const eventLog = computed(() => [...inventory.raw.events].reverse())

function statusLabel(status: RollView['status']) {
  return status === 'verified' ? '已核实' : status === 'disputed' ? '登记冲突' : '实卷未找到'
}
function statusTone(status: RollView['status']) {
  return status === 'verified' ? 'good' : 'warn'
}
</script>

<template>
  <main>
    <SectionHead title="架位盘点与并发登记" hint="两份盘点页面同时提交也不覆盖：每条登记凭什么、工位留给谁、可直接裁扣几卷，都在这里看清。">
      <AppButton @click="inventory.reset()">重置演练场景</AppButton>
    </SectionHead>

    <!-- 松影灰：两处架位各凭什么登记 + 可直接裁扣除 -->
    <section class="panel" style="margin-bottom: 20px">
      <h2>松影灰哑膜（{{ ribbonRoll?.coreNo }}）</h2>
      <div v-if="ribbonRoll" class="dispute-head">
        <StatusPill :tone="statusTone(ribbonRoll.status)">{{ statusLabel(ribbonRoll.status) }}</StatusPill>
        <span class="muted">当前架位：<strong>{{ ribbonRoll.currentLocation }}</strong></span>
      </div>
      <div class="claim-grid">
        <article v-for="claim in ribbonRoll?.claims" :key="claim.id" class="claim-card">
          <header><strong>{{ claim.stand }}登记</strong>
            <StatusPill :tone="claim.kind === 'core' ? 'good' : 'warn'">{{ claim.kind === 'core' ? '卷芯号凭证' : '外标凭证' }}</StatusPill>
          </header>
          <dl>
            <div><dt>凭证</dt><dd>{{ claim.label }}</dd></div>
            <div><dt>声称架位</dt><dd>{{ claim.location || '架上尚未找到卷' }}</dd></div>
            <div><dt>卷芯号</dt><dd>{{ claim.coreNo || '未核卷芯号' }}</dd></div>
            <div><dt>说明</dt><dd>{{ claim.note }}</dd></div>
            <div><dt>登记时间</dt><dd>{{ rowTime(claim.at) }}</dd></div>
          </dl>
        </article>
      </div>
      <div class="cut-line">
        <div>
          <h3>窄幅字带复算·可直接裁</h3>
          <p class="muted">长度演算原本判 {{ beforeCount }} 卷达标；找到实卷前，盘库未核实的卷要扣除。</p>
        </div>
        <div class="cut-counts">
          <span class="count-chip warn">扣除 {{ summary.excluded.length }} 卷</span>
          <span class="count-chip good">实计可直接裁 <strong>{{ summary.cuttableCount }}</strong> 卷</span>
        </div>
      </div>
      <ul class="excluded-list">
        <li v-for="item in summary.excluded" :key="item.rollId">
          <strong>{{ item.name }}（{{ item.rollId }}）</strong>：{{ item.reason }}
        </li>
      </ul>
      <div class="actions" style="margin-top: 12px">
        <AppButton primary @click="resolveRibbonRoll">模拟：找到松影灰实卷并核实卷芯号</AppButton>
      </div>
    </section>

    <div class="inventory-grid">
      <!-- 卷芯号点查 -->
      <section class="panel">
        <h2>卷芯号点查</h2>
        <p class="muted">输完卷芯号开始计时，架位一出现就停表；点查走卷芯号 Map 索引，不扫全表。</p>
        <form class="lookup-form" novalidate @submit.prevent="search">
          <input v-model="query" type="search" placeholder="输入卷芯号（CORE-…）或卷号，如 R1" />
          <AppButton primary type="submit">点查架位</AppButton>
        </form>
        <p v-if="lookupError" class="feedback" role="alert">{{ lookupError }}</p>
        <div v-if="found" class="lookup-result">
          <div class="lookup-row"><span>卷号 / 名称</span><strong>{{ found.rollId }} · {{ found.name }}</strong></div>
          <div class="lookup-row"><span>卷芯号</span><strong>{{ found.coreNo }}</strong></div>
          <div class="lookup-row"><span>当前架位</span><strong>{{ found.currentLocation }}</strong></div>
          <div class="lookup-row"><span>核实状态</span>
            <StatusPill :tone="statusTone(found.status)">{{ statusLabel(found.status) }}</StatusPill>
          </div>
          <div class="lookup-row"><span>本次用时</span><strong>{{ lastElapsed?.toFixed(3) }} ms</strong></div>
        </div>

        <h3 style="margin-top: 20px">连续点查 20 个不同卷号</h3>
        <div class="actions">
          <AppButton @click="runBenchmark">开始 20 次计时（已跑 {{ benchRuns }} 轮）</AppButton>
        </div>
        <div v-if="benchRows.length" class="bench-box">
          <StatusPill :tone="benchPassed ? 'good' : 'warn'">
            第 19 个读数 {{ bench19th?.toFixed(3) }} ms（限值 150 ms，{{ benchPassed ? '达标' : '超标' }}）
          </StatusPill>
          <ol class="bench-list">
            <li v-for="(row, index) in benchRows" :key="row.coreNo" :class="{ hot: index === 18 }">
              <span>{{ index + 1 }}.</span><code>{{ row.coreNo }}</code>
              <span class="muted">{{ row.rollId }}</span><strong>{{ row.elapsedMs.toFixed(3) }} ms</strong>
            </li>
          </ol>
        </div>
      </section>

      <!-- 工位排程 -->
      <section class="panel">
        <h2>唯一工位排程</h2>
        <p class="muted">只有一个工位，两单不能同时占着。班长查卷时要看到工位眼下留给哪一单，以及这样安排耽误谁。</p>
        <div v-if="impact" class="station-box">
          <div class="station-current">
            <small>工位当前留给</small>
            <strong>{{ impact.reservedFor.name }}</strong>
            <StatusPill :tone="impact.reservedFor.materialReady ? 'good' : 'warn'">
              {{ impact.reservedFor.materialReady ? '已有料' : '等料中（' + impact.reservedFor.waitMinutes + ' 分钟时限）' }}
            </StatusPill>
          </div>
          <p class="impact-reason">{{ impact.reason }}</p>
          <ul class="order-list">
            <li v-for="order in inventory.view.orders" :key="order.id" :class="{ delayed: impact.delayed.id === order.id }">
              <strong>{{ order.name }}</strong>
              <StatusPill :tone="order.materialReady ? 'good' : 'warn'">{{ order.materialReady ? '已有料' : '等料' }}</StatusPill>
              <span v-if="impact.delayed.id === order.id" class="delay-tag">本安排会耽误此单</span>
              <p class="muted">{{ order.note }}</p>
            </li>
          </ul>
          <div class="actions">
            <AppButton :primary="impact.reservedFor.id === 'WO-RIBBON'" @click="reserve('WO-RIBBON', '工位改让给窄幅字带单，赶字带交期。')">工位留给字带单</AppButton>
            <AppButton :primary="impact.reservedFor.id === 'WO-MOUNT'" @click="reserve('WO-MOUNT', '工位让给已有料的装裱单，避免空等。')">工位留给装裱单</AppButton>
          </div>
          <p v-if="stationError" class="feedback" role="alert">{{ stationError }}</p>
        </div>

        <h3 style="margin-top: 22px">杏色绢纹膜并发保护</h3>
        <div v-if="apricot" class="apricot-box">
          <p>当前架位：<strong>{{ apricot.currentLocation }}</strong>（北架页面已移到备料架，先于两人报松影灰）</p>
          <p class="muted">南架页面从盘点开始没关过。即使最后收到它迟到的记录，重开后查杏色也只能在备料架找到。</p>
          <AppButton @click="replayStaleMoveBack">模拟：南架旧页面重开后把杏色退回原架</AppButton>
          <p v-if="conflictNote" class="feedback" role="alert" style="color: var(--good)">{{ conflictNote }}</p>
          <ul class="rejected-list">
            <li v-for="(line, index) in rejectedLog" :key="index">{{ line }}</li>
          </ul>
        </div>
      </section>
    </div>

    <!-- 只追加事件流水 -->
    <section class="panel" style="margin-top: 20px">
      <h2>登记事件流水（只追加、不覆盖）</h2>
      <p class="muted">两张条都是交班前写的、看不出先后，因此系统不做“后报覆盖前报”，全部凭证按提交顺序留痕。</p>
      <div class="table-scroll">
        <table aria-label="盘库事件流水">
          <thead><tr><th scope="col">时间</th><th scope="col">类型</th><th scope="col">工位 / 卷</th><th scope="col">内容</th><th scope="col">基线版本</th></tr></thead>
          <tbody>
            <tr v-for="event in eventLog" :key="event.id">
              <td>{{ rowTime(event.at) }}</td>
              <td>
                <StatusPill :tone="event.type === 'claim' ? 'neutral' : event.type === 'move' ? 'warn' : 'good'">{{ event.type }}</StatusPill>
              </td>
              <td>
                <template v-if="event.type === 'claim'">{{ event.evidence.stand }} · {{ event.evidence.rollId }}</template>
                <template v-else-if="event.type === 'station'">{{ event.orderId }}</template>
                <template v-else>{{ event.stand }} · {{ event.rollId }}</template>
              </td>
              <td>
                <template v-if="event.type === 'claim'">{{ event.evidence.label }}：{{ event.evidence.note }}</template>
                <template v-else-if="event.type === 'move'">{{ event.from }} → {{ event.to }}（{{ event.note }}）</template>
                <template v-else-if="event.type === 'resolve'">核实于 {{ event.location }}（{{ event.note }}）</template>
                <template v-else>{{ event.note }}</template>
              </td>
              <td><code>base {{ event.baseRevision }}</code></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </main>
</template>
