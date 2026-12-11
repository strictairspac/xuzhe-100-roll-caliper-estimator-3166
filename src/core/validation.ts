import type { Field, InputValue, Item, Parameters } from './types'

export function validateFields(fields: Field[], values: Parameters) {
  for (const field of fields) {
    const value = values[field.key]
    if (field.type === 'number') {
      if (typeof value !== 'number' || !Number.isFinite(value)) return field.label + '需要填写有效数值。'
      if (field.min !== undefined && value < field.min) return field.label + '应至少为 ' + field.min + '。'
      if (field.max !== undefined && value > field.max) return field.label + '应至多为 ' + field.max + '。'
    } else if (typeof value !== 'string' || !value.trim()) {
      return '请填写' + field.label + '。'
    } else if (field.type === 'select' && !field.options?.includes(value)) {
      return '请重新选择' + field.label + '。'
    }
  }
  return ''
}

export function emptyRecord(fields: Field[]): Item {
  const values: Record<string, InputValue> = {}
  for (const field of fields) {
    values[field.key] = field.type === 'select' ? (field.options?.[0] ?? '') : ''
  }
  return { id: '', name: '', group: '', values, note: '' }
}

export function fieldValue(raw: string, field: Field): InputValue {
  return field.type === 'number' && raw.trim() !== '' ? Number(raw) : raw
}
