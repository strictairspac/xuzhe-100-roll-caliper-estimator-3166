import config from '../../brief.json'

export const meta = config
export const routes = ['/', '/records', '/workbench', '/handoff', '/compare', '/inventory'] as const
export const moduleLabels = ['余料工作台', '卷径与膜厚台账', '连续余长复核', '裁料交接', '演算对照', '架位盘点'] as const
export const roles = [
  { value: 'operator', label: '录入员' },
  { value: 'reviewer', label: '复核员' },
  { value: 'reader', label: '访客' },
] as const

export function numberLabel(value: number) {
  return new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(value)
}

export function rowTime(value: string) {
  return new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value))
}

export function applyTheme() {
  const { hue, surface, ink, chroma } = meta.palette
  const root = document.documentElement
  for (const [key, value] of Object.entries({ hue, surface, ink, chroma })) {
    root.style.setProperty('--' + key, String(value))
  }
  root.dataset.layout = meta.layout
  root.dataset.dark = String(surface < .5)
  root.dataset.industry = String(meta.port % 4)
  document.title = meta.title
}
