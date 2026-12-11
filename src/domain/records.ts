import type { Field, Item } from '../core/types'
export const fields: Field[] = [
  {key: 'outerX', label: '外卷径甲向', type: 'number', unit: 'mm', min: 5, max: 500, step: 0.1},
  {key: 'outerY', label: '外卷径乙向', type: 'number', unit: 'mm', min: 5, max: 500, step: 0.1},
  {key: 'coreX', label: '卷芯外径甲向', type: 'number', unit: 'mm', min: 5, max: 500, step: 0.1},
  {key: 'coreY', label: '卷芯外径乙向', type: 'number', unit: 'mm', min: 5, max: 500, step: 0.1},
  {key: 'thickness', label: '膜与底纸合计厚度', type: 'number', unit: 'μm', min: 20, max: 1200, step: 1},
  {key: 'trim', label: '须去掉的首尾合计', type: 'number', unit: 'm', min: 0, max: 50, step: 0.01},
  {key: 'wound', label: '卷绕现场状态', type: 'select', options: ['紧卷无接头', '卷绕疏松', '中途有拼接']},
]
function roll(id: string, name: string, group: string, outerX: number, outerY: number, coreX: number, coreY: number, thickness: number, trim: number, wound: string, note: string): Item {
  return {id, name, group, note, values: {outerX, outerY, coreX, coreY, thickness, trim, wound}}
}
export const seedRecords: Item[] = [
  roll('R1', '松影灰哑膜', 'A 架 · 单色', 69.6, 69.2, 53.1, 52.8, 185, 0.2, '紧卷无接头', '外层靠胶带处剪去 20 cm。'),
  roll('R2', '杏色绢纹膜', 'B 架 · 表面纹理', 66.3, 66.1, 52.8, 53, 193, 0.4, '紧卷无接头', '带底纸的厚度来自同一卷余料。'),
  roll('R3', '石蓝素纹膜', 'B 架 · 表面纹理', 65.6, 65.8, 53, 53.2, 185, 0.42, '紧卷无接头', '从架上取下时已经去除牛皮纸束带。'),
  roll('R4', '黛青细格膜', 'B 架 · 表面纹理', 61.3, 60.9, 52.9, 52.9, 204, 0.27, '紧卷无接头', '劣化首段已标明长度。'),
  roll('R5', '象牙透光膜', 'A 架 · 单色', 55.7, 55.6, 53, 53.1, 170, 0.18, '紧卷无接头', '仅余少数层，避开外卷端面的卷边量径。'),
  roll('R6', '砾白砂纹膜', 'C 架 · 待展卷', 73.1, 72.4, 52.9, 53, 214, 0.3, '卷绕疏松', '两层之间可见间隙，需摊开复量。'),
  roll('R7', '藤紫压纹膜', 'C 架 · 待展卷', 70.4, 69.9, 52.5, 52.8, 202, 0.2, '中途有拼接', '标签上记了两段拼接，接头位置未标。'),
]
