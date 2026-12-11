import type { Finding, Item, Parameters, PlotLayout, Result, Tone } from '../core/types'
type Roll = {item: Item; low: number; high: number; center: number; tone: Tone}
const format = (value: number) => value.toFixed(2)
function numeric(value: string | number | undefined) {
  return value === undefined || String(value).trim() === '' ? NaN : Number(value)
}
function control(value: string | number | undefined, fallback: number, min: number, max: number) {
  const input = numeric(value)
  return Number.isFinite(input) ? Math.max(min, Math.min(max, input)) : fallback
}
function continuous(outerX: number, outerY: number, coreX: number, coreY: number, thickness: number, trim: number) {
  return Math.max(0, Math.PI * (outerX * outerY - coreX * coreY) / (4 * thickness) - trim)
}
function drawIntervals(rolls: Roll[], target: number): PlotLayout {
  const visible = rolls.slice(0, 12)
  const width = 540
  const height = 30 + visible.length * 24
  const maximum = Math.max(target, ...visible.map(roll => roll.high))
  const x = (value: number) => 28 + 484 * value / maximum
  return {width, height, paths: [
    {points: [[28, 6], [28, height - 12], [width - 20, height - 12]], tone: 'neutral'},
    {points: [[x(target), 6], [x(target), height - 12]], tone: 'warn'},
    ...visible.flatMap((roll, index) => {
      const y = 20 + index * 24
      const line: [number, number][] = [[x(roll.low), y], [x(roll.high), y]]
      const mark: [number, number][] = [[x(roll.center), y - 5], [x(roll.center), y + 5]]
      return [{points: line, tone: roll.tone}, {points: mark, tone: roll.tone}]
    }),
  ]}
}
export function evaluate(items: Item[], parameters: Parameters): Result {
  const target = control(parameters.target, 2, 0.1, 200)
  const distanceError = control(parameters.diameterError, 0.25, 0, 8)
  const thicknessError = control(parameters.thicknessError, 5, 0, 200)
  const rolls: Roll[] = []
  let ready = 0
  let borderline = 0
  let short = 0
  let stretch = 0

  const findings: Finding[] = items.map(item => {
    const stretchFirst = (detail: string): Finding => {
      stretch += 1
      return {id: item.id, title: item.name, value: '需展开复核', detail, tone: 'warn'}
    }
    if (item.values.wound !== '紧卷无接头') {
      return stretchFirst(`卷绕记录：${item.values.wound || '未登记'}。展开实测连续段，确认接头及坏边。`)
    }
    const [outerX, outerY, coreX, coreY, thickness, trim] = [
      item.values.outerX, item.values.outerY, item.values.coreX, item.values.coreY, item.values.thickness, item.values.trim,
    ].map(numeric)
    if (![outerX, outerY, coreX, coreY, thickness, trim].every(Number.isFinite)
        || coreX < 5 || coreY < 5 || outerX < coreX || outerY < coreY || outerX > 500 || outerY > 500
        || thickness < 20 || thickness > 1200 || trim < 0 || trim > 50 || thickness <= thicknessError) {
      return stretchFirst('核对甲、乙两向卷径，外卷径须不小于同向卷芯，膜厚下限须大于零。')
    }

    const center = continuous(outerX, outerY, coreX, coreY, thickness, trim)
    const low = continuous(Math.max(0, outerX - distanceError), Math.max(0, outerY - distanceError),
      coreX + distanceError, coreY + distanceError, thickness + thicknessError, trim)
    const high = continuous(outerX + distanceError, outerY + distanceError, Math.max(0, coreX - distanceError), Math.max(0, coreY - distanceError),
      thickness - thicknessError, trim)
    const good = low + 1e-9 >= target
    const possible = high + 1e-9 >= target
    if (good) ready += 1
    else if (possible) borderline += 1
    else short += 1
    const tone = good ? 'good' : 'warn'
    rolls.push({item, low, high, center, tone})
    return {id: item.id, title: item.name, value: good ? '可排整段裁切' : possible ? '量程临界' : '连续余量不足', tone,
      detail: `扣去坏边 ${format(trim)} m 后估有 ${format(center)} m，范围为 ${format(low)}–${format(high)} m，本轮整段需 ${format(target)} m。`}
  })

  return {
    headline: items.length ? `${ready} 卷可直接裁，${borderline} 卷临界，${short + stretch} 卷待处理` : '请先登记一卷余膜的两向卷径',
    summary: '每行横线显示两向卷径与膜厚误差推得的长度范围，短竖线是点估计，贯穿各行的是所需片长。',
    metrics: [
      {label: '可直接裁切', value: `${ready} 卷`, detail: '长度下限已达到所需连续片长'},
      {label: '临界需复量', value: `${borderline} 卷`, detail: '长度范围跨过所需片长'},
      {label: '长度不足', value: `${short} 卷`, detail: '最大可能长度仍不够一段'},
      {label: '需展开复核', value: `${stretch} 卷`, detail: '疑似疏松、拼接或量径不可靠'},
    ],
    findings,
    plot: {title: '可用连续余长与裁片需求', unit: 'm', variant: 'range',
      marks: rolls.map(({item, center}) => ({label: item.name, value: center, limit: target})),
      ...(rolls.length ? {layout: drawIntervals(rolls, target)} : {})},
  }
}
