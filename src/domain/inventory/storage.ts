import { meta } from '../../core/workspace'
import type { InventorySnapshot } from './engine'

const key = meta.slug + ':inventory:v1'

export function readInventory(): InventorySnapshot | undefined {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (!data || !Array.isArray(data.events) || !Array.isArray(data.catalog) || !Array.isArray(data.orders)) return
    if (typeof data.revision !== 'number') return
    return data as InventorySnapshot
  } catch {
    return undefined
  }
}

export function writeInventory(snapshot: InventorySnapshot): string {
  try {
    localStorage.setItem(key, JSON.stringify(snapshot))
    return ''
  } catch {
    return '浏览器无法保存盘库台账，请释放存储空间后重试。'
  }
}

export const inventoryStorageKey = key

/** 供其它标签页在 storage 事件里识别本模块。 */
export function isInventoryKey(value: string | null): boolean {
  return value === key
}
