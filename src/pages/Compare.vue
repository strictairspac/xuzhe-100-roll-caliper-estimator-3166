<script setup lang="ts">
import { computed, ref } from 'vue'
import { controls } from '../domain/controls'
import { meta, rowTime } from '../core/workspace'
import { useWorkspace } from '../store'
import SectionHead from '../components/SectionHead.vue'

const app = useWorkspace()
const baselineId = ref(app.state.runs[1]?.id ?? '')
const candidateId = ref(app.state.runs[0]?.id ?? '')
const changesOnly = ref(false)
const baseline = computed(() => app.state.runs.find(run => run.id === baselineId.value))
const candidate = computed(() => app.state.runs.find(run => run.id === candidateId.value))

const groups = computed(() => {
  const left = baseline.value
  const right = candidate.value
  if (!left || !right) return []

  function rows(first: Map<string, string>, second: Map<string, string>, labels = new Map<string, string>()) {
    return [...new Set([...first.keys(), ...second.keys()])].map(key => ({
      key, label: labels.get(key) ?? key, before: first.get(key), after: second.get(key),
      changed: first.get(key) !== second.get(key),
    })).filter(row => !changesOnly.value || row.changed)
  }

  const fieldLabels = new Map(controls.map(field => [field.key, field.label]))
  const parameters = (values: typeof left.parameters) => new Map(Object.entries(values).map(([key, value]) => [key, String(value)]))
  const metrics = (run: typeof left) => new Map(run.result.metrics.map(metric => [metric.label, metric.value]))
  const findings = (run: typeof left) => new Map(run.result.findings.map(finding => [
    finding.id, [finding.value, finding.detail, { good: '通过', warn: '需复核', neutral: '记录' }[finding.tone]].join(' · '),
  ]))
  const titles = new Map([...left.result.findings, ...right.result.findings].map(finding => [finding.id, finding.title]))
  return [
    { title: '方案参数', rows: rows(parameters(left.parameters), parameters(right.parameters), fieldLabels) },
    { title: '结果指标', rows: rows(metrics(left), metrics(right)) },
    { title: '逐项发现', rows: rows(findings(left), findings(right), titles) },
    { title: '参与演算的记录', rows: rows(new Map(left.inputs.map(name => [name, '已选'])), new Map(right.inputs.map(name => [name, '已选']))) },
  ]
})
</script>

<template>
  <main>
    <SectionHead :title="meta.modules[4]" hint="选择两份已保存的演算，核对参数、指标、发现和输入记录的变化。" />
    <section v-if="!baseline || !candidate" class="empty">
      至少保存两份演算才能对照。<RouterLink class="app-link" to="/workbench">返回{{ meta.modules[2] }}</RouterLink>
    </section>
    <template v-else>
      <section class="panel comparison-controls">
        <div class="form-grid">
          <label class="field"><span>基准演算</span><select v-model="baselineId">
            <option v-for="(run, index) in app.state.runs" :key="run.id" :value="run.id" :disabled="run.id === candidateId">
              第 {{ app.state.runs.length - index }} 次 · {{ run.scenario }} · {{ rowTime(run.at) }}
            </option>
          </select></label>
          <label class="field"><span>比较演算</span><select v-model="candidateId">
            <option v-for="(run, index) in app.state.runs" :key="run.id" :value="run.id" :disabled="run.id === baselineId">
              第 {{ app.state.runs.length - index }} 次 · {{ run.scenario }} · {{ rowTime(run.at) }}
            </option>
          </select></label>
        </div>
        <div class="actions">
          <AppButton @click="[baselineId, candidateId] = [candidateId, baselineId]">交换演算</AppButton>
          <label><input v-model="changesOnly" type="checkbox" /> 仅显示差异</label>
        </div>
      </section>
      <div class="form-grid comparison-summaries">
        <section class="panel" data-testid="baseline-result"><small>基准结论</small><h2>{{ baseline.result.headline }}</h2></section>
        <section class="panel" data-testid="candidate-result"><small>比较结论</small><h2>{{ candidate.result.headline }}</h2></section>
      </div>
      <section v-for="group in groups" :key="group.title" class="panel comparison-group">
        <h2>{{ group.title }}</h2>
        <p v-if="!group.rows.length">{{ changesOnly ? '此处没有差异。' : '此处没有数据。' }}</p>
        <table v-else>
          <thead><tr><th scope="col">项目</th><th scope="col">基准</th><th scope="col">比较</th></tr></thead>
          <tbody>
            <tr v-for="row in group.rows" :key="row.key">
              <th scope="row">{{ row.label }} <StatusPill v-if="row.changed" tone="warn">有差异</StatusPill></th>
              <td>{{ row.before ?? '未记录' }}</td><td>{{ row.after ?? '未记录' }}</td>
            </tr>
          </tbody>
        </table>
      </section>
    </template>
  </main>
</template>
