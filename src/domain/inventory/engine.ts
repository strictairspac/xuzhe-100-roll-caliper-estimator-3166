/**
 * 盘库并发与排程引擎（纯函数，无 DOM / 框架依赖，可被 Node 直接运行）。
 *
 * 设计要点：
 * 1. 所有改动都是只追加的事件（claim/move/resolve/station），登记凭证永不被覆盖，
 *    两张架位条即使同时提交也都保留，各自带着凭什么登记。
 * 2. 提交携带客户端基线版本 baseRevision。移动/改派基于版本做乐观并发控制，
 *    迟到的旧快照改不动已经更新的事实；登记类事件（claim/resolve）只追加、不拒绝。
 * 3. 卷芯号建立 O(1) 的 Map 索引，点查不做线性扫描，保证连续点查稳定在毫秒级。
 * 4. 可直接裁只统计“已核实”的卷；卷芯未对上、存在冲突或未找到实卷的卷一律扣除。
 */

export type EvidenceKind = 'physical' | 'core'
export type InventoryTone = 'good' | 'warn' | 'neutral'
export type RollStatus = 'verified' | 'disputed' | 'unlocated'

export type ClaimEvidence = {
  id: string
  rollId: string
  /** 北架 / 南架等登记工位 */
  stand: string
  kind: EvidenceKind
  /** 外标名称或凭条文字 */
  label: string
  /** 登记时声称的架位；南架“人还没在架上找到卷”时为空 */
  location: string
  /** 卷芯号；北架只看外标、没核卷芯号时为空 */
  coreNo: string
  note: string
  at: string
}

export type InventoryEvent = {
  id: string
  /** 客户端所基于的已确认版本，用于乐观并发控制 */
  baseRevision: number
  at: string
} & (
  | { type: 'claim'; evidence: ClaimEvidence }
  | { type: 'move'; rollId: string; coreNo: string; from: string; to: string; stand: string; note: string }
  | { type: 'resolve'; rollId: string; coreNo: string; location: string; stand: string; note: string }
  | { type: 'station'; orderId: string; action: 'reserve' | 'release'; note: string }
)

export type RollCatalogEntry = {
  rollId: string
  coreNo: string
  name: string
  /** 是否纳入窄幅字带复算的已量径余料 */
  measured: boolean
}

export type WorkOrder = {
  id: string
  name: string
  materialReady: boolean
  /** 缺料时的等料时限（分钟），仅用于提示 */
  waitMinutes: number
  note: string
}

export type InventorySnapshot = {
  revision: number
  events: InventoryEvent[]
  catalog: RollCatalogEntry[]
  orders: WorkOrder[]
}

export type RollView = {
  rollId: string
  coreNo: string
  name: string
  measured: boolean
  currentLocation: string
  status: RollStatus
  /** 该卷全部登记凭证，按提交顺序保留，不覆盖 */
  claims: ClaimEvidence[]
  moves: { from: string; to: string; stand: string; at: string; note: string }[]
  resolutions: { location: string; stand: string; at: string; note: string }[]
}

export type StationView = {
  orderId: string
  orderName: string
  materialReady: boolean
  waitMinutes: number
  note: string
  /** 若当前没有任何改派事件则为空，表示维持初始默认安排 */
  reserved: boolean
  changedAt: string
}

export type InventoryView = {
  revision: number
  rolls: RollView[]
  byCore: Map<string, RollView>
  byRoll: Map<string, RollView>
  orders: WorkOrder[]
  station: StationView | null
  rejected: { event: InventoryEvent; reason: string }[]
}

export type CuttableSummary = {
  /** 窄幅字带复算口径下，已量径且已核实、可直接裁的卷号 */
  eligibleRollIds: string[]
  /** 被扣除的卷号及原因 */
  excluded: { rollId: string; name: string; reason: string }[]
  cuttableCount: number
}

export type StationImpact = {
  station: StationView | null
  holding: WorkOrder
  waiting: WorkOrder
  /** 当前工位留给哪一单 */
  reservedFor: WorkOrder
  /** 这样安排会耽误谁，及原因 */
  delayed: WorkOrder
  reason: string
}

export type CommitResult = {
  snapshot: InventorySnapshot
  /** 被乐观并发控制拒绝的事件（迟到的旧快照） */
  rejected: { event: InventoryEvent; reason: string }[]
}

const STATION_ORDER_DEFAULT = 'WO-MOUNT'

/* ---------------------------------- 目录 ---------------------------------- */

/** 生成 600 卷的卷芯号台账，已量径的 7 卷沿用既有 R1..R7 编号。 */
export function buildCatalog(measured: { rollId: string; coreNo: string; name: string }[], total = 600): RollCatalogEntry[] {
  const measuredIds = new Set(measured.map(item => item.rollId))
  const catalog: RollCatalogEntry[] = measured.map(item => ({ ...item, measured: true }))
  for (let index = 1; catalog.length < total; index += 1) {
    const rollId = 'C' + String(index).padStart(3, '0')
    if (measuredIds.has(rollId)) continue
    catalog.push({ rollId, coreNo: coreNumberOf(rollId), name: '库存装饰膜 ' + rollId, measured: false })
  }
  return catalog
}

/** 卷号到卷芯号的确定性映射，保证两次打开同一卷芯号不变。 */
export function coreNumberOf(rollId: string): string {
  let hash = 0
  for (const char of rollId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return 'CORE-' + rollId + '-' + String(hash % 100000).padStart(5, '0')
}

/** 断言整份台账卷芯号唯一，避免哈希碰撞导致 Map 索引互相覆盖。 */
export function assertUniqueCoreNumbers(catalog: RollCatalogEntry[]) {
  const seen = new Set<string>()
  for (const entry of catalog) {
    if (seen.has(entry.coreNo)) throw new Error('卷芯号碰撞：' + entry.coreNo)
    seen.add(entry.coreNo)
  }
}

/* -------------------------------- 事件提交 -------------------------------- */

export function commit(snapshot: InventorySnapshot, incoming: InventoryEvent[]): CommitResult {
  const events = [...snapshot.events]
  const rejected: { event: InventoryEvent; reason: string }[] = []
  const lastMoveRevision = new Map<string, number>()
  const stationRevisions: number[] = []

  for (const event of events) {
    if (event.type === 'move') lastMoveRevision.set(event.rollId, event.baseRevision)
    if (event.type === 'station') stationRevisions.push(event.baseRevision)
  }

  for (const event of incoming) {
    const currentRevision = snapshot.revision + (events.length - snapshot.events.length)
    if (event.baseRevision > currentRevision) {
      rejected.push({ event, reason: '基线版本高于当前台账，事件来源异常。' })
      continue
    }
    if (event.type === 'move') {
      const last = lastMoveRevision.get(event.rollId)
      if (last !== undefined && event.baseRevision <= last) {
        rejected.push({ event, reason: `该卷架位已在更新的版本中变动（备料架登记在先），迟到的旧页面不能把它改回原架。` })
        continue
      }
      lastMoveRevision.set(event.rollId, event.baseRevision)
    }
    if (event.type === 'station') {
      const last = stationRevisions.length ? stationRevisions[stationRevisions.length - 1] : undefined
      if (last !== undefined && event.baseRevision <= last) {
        rejected.push({ event, reason: '工位安排已被更新的指令覆盖，本条迟到指令不生效。' })
        continue
      }
      stationRevisions.push(event.baseRevision)
    }
    events.push(event)
  }

  return { snapshot: { ...snapshot, revision: snapshot.revision + (events.length - snapshot.events.length), events }, rejected }
}

/* -------------------------------- 状态还原 -------------------------------- */

export function createView(snapshot: InventorySnapshot): InventoryView {
  const byCore = new Map<string, RollView>()
  const byRoll = new Map<string, RollView>()
  const rolls: RollView[] = []

  for (const entry of snapshot.catalog) {
    const view: RollView = {
      rollId: entry.rollId,
      coreNo: entry.coreNo,
      name: entry.name,
      measured: entry.measured,
      currentLocation: '原架',
      status: 'verified',
      claims: [],
      moves: [],
      resolutions: [],
    }
    rolls.push(view)
    byCore.set(entry.coreNo, view)
    byRoll.set(entry.rollId, view)
  }

  for (const event of snapshot.events) {
    if (event.type === 'claim') {
      const view = byRoll.get(event.evidence.rollId)
      if (view) view.claims.push(event.evidence)
    } else if (event.type === 'move') {
      const view = byRoll.get(event.rollId)
      if (view) {
        view.currentLocation = event.to
        view.moves.push({ from: event.from, to: event.to, stand: event.stand, at: event.at, note: event.note })
      }
    } else if (event.type === 'resolve') {
      const view = byRoll.get(event.rollId)
      if (view) {
        view.currentLocation = event.location
        view.resolutions.push({ location: event.location, stand: event.stand, at: event.at, note: event.note })
      }
    }
  }

  for (const view of rolls) {
    const hasResolution = view.resolutions.length > 0
    // 未参与本次盘点、也没有任何登记凭证的卷，维持台账“已核实”，不能误判成找不到
    if (!view.claims.length) {
      view.status = 'verified'
      continue
    }
    const hasConflict = new Set(view.claims.map(claim => claim.stand)).size > 1
      || view.claims.some(claim => claim.location && claim.location !== view.currentLocation)
    const physicallyFound = view.claims.some(claim => claim.kind === 'physical' && claim.location)
    if (hasResolution) {
      view.status = 'verified'
    } else if (hasConflict || !physicallyFound) {
      // 只看到外标没核卷芯、或卸卷回条有卷芯号但架上没找到实卷：找到实卷前都不算落实
      view.status = physicallyFound ? 'disputed' : 'unlocated'
    } else {
      view.status = 'verified'
    }
  }

  let station: StationView | null = null
  const stationEvents = snapshot.events.filter((event): event is Extract<InventoryEvent, { type: 'station' }> => event.type === 'station')
  const latest = stationEvents.at(-1)
  if (latest) {
    const order = snapshot.orders.find(item => item.id === latest.orderId)
    if (order) {
      station = {
        orderId: order.id,
        orderName: order.name,
        materialReady: order.materialReady,
        waitMinutes: order.waitMinutes,
        note: latest.note,
        reserved: latest.action === 'reserve',
        changedAt: latest.at,
      }
    }
  }
  const defaultOrder = snapshot.orders.find(order => order.id === STATION_ORDER_DEFAULT)
  if (!station && defaultOrder) {
    station = {
      orderId: defaultOrder.id,
      orderName: defaultOrder.name,
      materialReady: defaultOrder.materialReady,
      waitMinutes: defaultOrder.waitMinutes,
      note: '初始安排：工位先让给已有料的一单。',
      reserved: true,
      changedAt: '',
    }
  }

  return { revision: snapshot.revision, rolls, byCore, byRoll, orders: snapshot.orders, station, rejected: [] }
}

/* -------------------------------- 卷芯号点查 ------------------------------- */

const monotonicNow = (): number =>
  typeof performance !== 'undefined' ? performance.now() : Date.now()

/**
 * 模拟“输完卷芯号开始计时，架位一出现就停表”的一次点查。
 * 只走 Map 索引，不扫描全表；返回视图与本次计时读数（毫秒）。
 */
export function lookupByCore(
  view: InventoryView,
  coreNo: string,
  now: () => number = monotonicNow,
): { roll: RollView | null; elapsedMs: number } {
  const started = now()
  const key = coreNo.trim()
  const roll = view.byCore.get(key) ?? null
  const elapsedMs = now() - started
  return { roll, elapsedMs }
}

/* ------------------------------ 可直接裁复算 ------------------------------- */

/**
 * 窄幅字带复算：在演算给出的“长度达标”卷号基础上，扣除盘库未核实的卷。
 * @param lengthReadyRollIds 长度演算判为可直接裁的卷号
 */
export function cuttableSummary(view: InventoryView, lengthReadyRollIds: string[]): CuttableSummary {
  const eligibleRollIds: string[] = []
  const excluded: CuttableSummary['excluded'] = []
  for (const rollId of lengthReadyRollIds) {
    const roll = view.byRoll.get(rollId)
    if (!roll) {
      excluded.push({ rollId, name: rollId, reason: '盘库台账中找不到该卷。' })
      continue
    }
    if (!roll.measured) {
      excluded.push({ rollId, name: roll.name, reason: '未做卷径量算，不纳入字带复算。' })
      continue
    }
    if (roll.status !== 'verified') {
      const reason = roll.status === 'disputed'
        ? '两处架位登记冲突，卷芯号未与实卷对上，找到实卷前扣除。'
        : '只有卸卷回条的卷芯号，架上尚未找到实卷，先扣除。'
      excluded.push({ rollId, name: roll.name, reason })
      continue
    }
    eligibleRollIds.push(rollId)
  }
  return { eligibleRollIds, excluded, cuttableCount: eligibleRollIds.length }
}

/* -------------------------------- 工位排程 -------------------------------- */

export function stationImpact(view: InventoryView): StationImpact | null {
  const holding = view.orders.find(order => !order.materialReady)
  const ready = view.orders.find(order => order.materialReady)
  if (!holding || !ready || !view.station) return null
  const reservedOrder = view.station.reserved
    ? (view.orders.find(order => order.id === view.station!.orderId) ?? ready)
    : ready
  const reservedFor = reservedOrder.id === holding.id ? holding : ready
  const delayed = reservedFor.id === holding.id ? ready : holding
  const reason = reservedFor.id === holding.id
    ? `工位让给等料的「${holding.name}」：十分钟内找到卷即可赶上字带交期，但已有料的「${ready.name}」要让位等待，本班可能排不上。`
    : `工位留给已有料的「${ready.name}」不空等；等料的「${holding.name}」一旦超过 ${holding.waitMinutes} 分钟没找到卷，就赶不上本班字带交期。`
  return { station: view.station, holding, waiting: holding, reservedFor, delayed, reason }
}

/* -------------------------------- 初始场景 -------------------------------- */

export const MEASURED_ROLLS = [
  { rollId: 'R1', name: '松影灰哑膜' },
  { rollId: 'R2', name: '杏色绢纹膜' },
  { rollId: 'R3', name: '石蓝素纹膜' },
  { rollId: 'R4', name: '黛青细格膜' },
  { rollId: 'R5', name: '象牙透光膜' },
  { rollId: 'R6', name: '砾白砂纹膜' },
  { rollId: 'R7', name: '藤紫压纹膜' },
].map(item => ({ ...item, coreNo: coreNumberOf(item.rollId) }))

export const WORK_ORDERS: WorkOrder[] = [
  { id: 'WO-RIBBON', name: '窄幅字带单', materialReady: false, waitMinutes: 10, note: '字带已上机等料，缺松影灰哑膜，十分钟内找到卷就赶得上交期。' },
  { id: 'WO-MOUNT', name: '装裱长展板贴面单', materialReady: true, waitMinutes: 0, note: '旁边一单已有料，工位一让给它，本班就排不回字带。' },
]

export function seedSnapshot(clock: () => string, id: () => string): InventorySnapshot {
  const catalog = buildCatalog(MEASURED_ROLLS, 600)
  assertUniqueCoreNumbers(catalog)
  const r1 = MEASURED_ROLLS[0]
  const r2 = MEASURED_ROLLS[1]
  const events: InventoryEvent[] = [
    {
      id: id(), baseRevision: 0, at: clock(), type: 'claim',
      evidence: {
        id: id(), rollId: r1.rollId, stand: '北架', kind: 'physical',
        label: '松影灰哑膜外标', location: '北架 B-12', coreNo: '',
        note: '看到松影灰哑膜的外标，未核卷芯号。', at: clock(),
      },
    },
    {
      id: id(), baseRevision: 0, at: clock(), type: 'claim',
      evidence: {
        id: id(), rollId: r1.rollId, stand: '南架', kind: 'core',
        label: '卸卷回条', location: '', coreNo: r1.coreNo,
        note: '卸卷回条登记了卷芯号，人还没在架上找到卷。', at: clock(),
      },
    },
    {
      id: id(), baseRevision: 0, at: clock(), type: 'move',
      rollId: r2.rollId, coreNo: r2.coreNo, from: '原架', to: '备料架', stand: '北架',
      note: '北架页面先把杏色绢纹膜移到备料架，随后两人才报松影灰。',
    },
  ]
  return { revision: events.length, events, catalog, orders: WORK_ORDERS }
}
