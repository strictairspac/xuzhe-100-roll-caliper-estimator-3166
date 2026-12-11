import type { Item } from './types'

export function groupNames(items: Item[]): string[] {
  return [...new Set(items.map(item => item.group))].sort((a, b) => a.localeCompare(b, 'zh-CN'))
}

export function matchingRecords(items: Item[], query: string, group: string) {
  const term = query.trim().toLocaleLowerCase()
  return items.filter(item => {
    const content = [item.id, item.name, item.group, item.note, ...Object.values(item.values)]
    return (!group || item.group === group) && content.some(value => String(value).toLocaleLowerCase().includes(term))
  })
}
