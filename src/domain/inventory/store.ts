import { defineStore } from 'pinia'
import { computed, shallowRef } from 'vue'
import {
  commit as commitEngine,
  createView,
  seedSnapshot,
  type CommitResult,
  type InventoryEvent,
  type InventorySnapshot,
  type InventoryView,
} from './engine'
import { isInventoryKey, readInventory, writeInventory } from './storage'

function nowIso() {
  return new Date().toISOString()
}
function newId() {
  return crypto.randomUUID()
}

function loadSnapshot(): InventorySnapshot {
  return readInventory() ?? seedSnapshot(nowIso, newId)
}

let snapshot = loadSnapshot()

const observers = new Set<() => void>()
function notify() {
  for (const refresh of observers) refresh()
}

/** 其它标签页提交后，storage 事件把最新台账推到本页。 */
if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    if (!isInventoryKey(event.key)) return
    const next = readInventory()
    if (next && next.revision !== snapshot.revision) {
      snapshot = next
      notify()
    }
  })
}

function apply(events: InventoryEvent[]): CommitResult {
  const result = commitEngine(snapshot, events)
  if (!result.rejected.length) {
    const error = writeInventory(result.snapshot)
    if (!error) snapshot = result.snapshot
  }
  notify()
  return result
}

export const useInventory = defineStore('inventory', () => {
  const tick = shallowRef(0)
  observers.add(() => { tick.value += 1 })

  const view = computed<InventoryView>(() => {
    void tick.value
    return createView(snapshot)
  })
  const raw = computed<InventorySnapshot>(() => {
    void tick.value
    return snapshot
  })

  return {
    view,
    raw,
    /** 当前页基线版本：模拟“南架页面从盘点开始没关过”时，可传入更旧的基线。 */
    submit(events: InventoryEvent[], baseRevision?: number): CommitResult {
      const base = baseRevision ?? snapshot.revision
      const stamped = events.map(event => ({ ...event, baseRevision: base, id: event.id || newId(), at: event.at || nowIso() }))
      return apply(stamped)
    },
    /** 用指定基线版本提交单条事件，便于复现迟到旧页面的写冲突。 */
    submitStale(event: InventoryEvent, baseRevision: number): CommitResult {
      return apply([{ ...event, baseRevision, id: event.id || newId(), at: event.at || nowIso() }])
    },
    reset() {
      snapshot = seedSnapshot(nowIso, newId)
      writeInventory(snapshot)
      notify()
    },
  }
})
