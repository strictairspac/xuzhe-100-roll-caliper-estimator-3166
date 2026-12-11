import type { Field, Scenario } from '../core/types'
export const controls: Field[] = [
  {key: 'target', label: '所需连续片长', type: 'number', unit: 'm', min: 0.1, max: 200, step: 0.1},
  {key: 'diameterError', label: '单次卡尺余量', type: 'number', unit: 'mm', min: 0, max: 8, step: 0.1},
  {key: 'thicknessError', label: '材料厚度余量', type: 'number', unit: 'μm', min: 0, max: 200, step: 1},
]
export const scenarios: Scenario[] = [
  {name: '窄幅字带', description: '单条需 2 m，与同批膜的卡尺和厚度记录一起复算。', values: {target: 2, diameterError: 0.25, thicknessError: 5}},
  {name: '长展板贴面', description: '单条需 5.6 m，卡尺余量增加到 0.4 mm，膜厚余量设 8 μm。', values: {target: 5.6, diameterError: 0.4, thicknessError: 8}},
  {name: '来料复量', description: '椭圆料卷放宽卡尺和膜厚误差，优先评估长度 4 m 的中型展板。', values: {target: 4, diameterError: 0.8, thicknessError: 16}},
]
