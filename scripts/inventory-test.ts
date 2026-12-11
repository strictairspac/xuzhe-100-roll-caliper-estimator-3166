/**
 * 盘库并发场景回归测试（纯 Node，无框架依赖）。
 * 覆盖题面五条要求：
 *  1. 松影灰两处架位登记都保留，各带凭证；找到实卷前不核实。
 *  2. 可直接裁在找到实卷前扣除该卷，核实后恢复。
 *  3. 工位只留给一单，并指出会耽误谁。
 *  4. 迟到的南架旧页面不能把杏色从备料架改回原架；重开后只在备料架找到。
 *  5. 20 次连续点查，第 19 个读数不超过 150 毫秒。
 *
 * 运行：node scripts/inventory-test.ts
 */
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import {
  commit,
  createView,
  cuttableSummary,
  lookupByCore,
  seedSnapshot,
  stationImpact,
  type InventoryEvent,
} from '../src/domain/inventory/engine.ts'

let clock = 0
const at = () => `2026-12-11T0${8 + Math.floor(clock / 60)}:${String(clock % 60).padStart(2, '0')}:00.000Z`
const tick = () => { clock += 1; return at() }
let seq = 0
const id = () => 'evt-' + (++seq)

function fresh() {
  clock = 0
  seq = 0
  return seedSnapshot(at, id)
}

/* 1. 松影灰：北架外标 + 南架卷芯号两条凭证都保留，状态非已核实 */
{
  const view = createView(fresh())
  const r1 = view.byRoll.get('R1')!
  assert.equal(r1.claims.length, 2, '两张架位条都要保留，不能后报覆盖前报')
  const stands = r1.claims.map(claim => claim.stand).sort()
  assert.deepEqual(stands, ['北架', '南架'])
  const north = r1.claims.find(claim => claim.stand === '北架')!
  const south = r1.claims.find(claim => claim.stand === '南架')!
  assert.equal(north.kind, 'physical')
  assert.equal(north.coreNo, '', '北架没核卷芯号')
  assert.equal(south.kind, 'core')
  assert.ok(south.coreNo.startsWith('CORE-R1-'))
  assert.equal(south.location, '', '南架还没在架上找到卷')
  assert.notEqual(r1.status, 'verified', '找到实卷前不能算已核实')
  assert.ok(r1.status === 'disputed' || r1.status === 'unlocated')
  console.log('✓ 松影灰两处架位凭证同时保留，且未核实')
}

/* 2. 可直接裁：找到实卷前扣除 R1，核实后恢复 */
{
  const snapshot = fresh()
  const viewBefore = createView(snapshot)
  // 长度演算口径下 R1 达标（这里直接给出演算判可裁的卷号集合）
  const lengthReady = ['R1', 'R2', 'R3', 'R4', 'R5']
  const before = cuttableSummary(viewBefore, lengthReady)
  assert.ok(before.excluded.some(item => item.rollId === 'R1'), 'R1 必须被扣除')
  assert.equal(before.cuttableCount, lengthReady.length - 1)

  const r1 = viewBefore.byRoll.get('R1')!
  const resolve: InventoryEvent = {
    id: id(), baseRevision: snapshot.revision, at: tick(), type: 'resolve',
    rollId: 'R1', coreNo: r1.coreNo, location: '南架 A-07', stand: '南架',
    note: '找到实卷并核实卷芯号',
  }
  const committed = commit(snapshot, [resolve])
  const viewAfter = createView(committed.snapshot)
  assert.equal(viewAfter.byRoll.get('R1')!.status, 'verified')
  const after = cuttableSummary(viewAfter, lengthReady)
  assert.equal(after.cuttableCount, lengthReady.length, '核实后应恢复计入')
  assert.ok(!after.excluded.some(item => item.rollId === 'R1'))
  console.log('✓ 找到实卷前可直接裁扣除该卷，核实后恢复')
}

/* 3. 工位：同一时刻只留给一单，并说明耽误谁 */
{
  const view = createView(fresh())
  const impact = stationImpact(view)!
  assert.ok(impact.reservedFor)
  assert.notEqual(impact.reservedFor.id, impact.delayed.id, '留给的单和被耽误的单不能是同一单')
  // 默认让给已有料的装裱单，被耽误的是等料的字带单
  assert.equal(impact.reservedFor.id, 'WO-MOUNT')
  assert.equal(impact.delayed.id, 'WO-RIBBON')
  assert.ok(impact.reason.includes('字带'))

  // 改派给字带单后，被耽误的变成装裱单
  const reserveRibbon: InventoryEvent = {
    id: id(), baseRevision: view.revision, at: tick(), type: 'station',
    orderId: 'WO-RIBBON', action: 'reserve', note: '赶字带交期',
  }
  const next = createView(commit(fresh(), [reserveRibbon]).snapshot)
  const impact2 = stationImpact(next)!
  assert.equal(impact2.reservedFor.id, 'WO-RIBBON')
  assert.equal(impact2.delayed.id, 'WO-MOUNT')
  console.log('✓ 工位只留给一单，并明确指出会耽误哪一单')
}

/* 4. 并发：迟到的南架旧页面不能把杏色从备料架改回原架 */
{
  const snapshot = fresh()
  const view0 = createView(snapshot)
  assert.equal(view0.byRoll.get('R2')!.currentLocation, '备料架', '北架已先把杏色移到备料架')

  // 南架页面从盘点开始没关过，基线版本停在 0，重开后提交“退回原架”
  const r2 = view0.byRoll.get('R2')!
  const staleMoveBack: InventoryEvent = {
    id: id(), baseRevision: 0, at: tick(), type: 'move',
    rollId: 'R2', coreNo: r2.coreNo, from: '备料架', to: '原架', stand: '南架',
    note: '旧页面凭旧快照退回原架',
  }
  const result = commit(snapshot, [staleMoveBack])
  assert.equal(result.rejected.length, 1, '迟到的旧移动必须被乐观并发控制拒绝')
  const viewAfter = createView(result.snapshot)
  assert.equal(viewAfter.byRoll.get('R2')!.currentLocation, '备料架', '重开后查杏色只能在备料架找到')

  // 即便“最后收到”的是这条迟到南架记录，结论也不变
  const relog = commit(fresh(), [staleMoveBack])
  assert.equal(createView(relog.snapshot).byRoll.get('R2')!.currentLocation, '备料架')
  console.log('✓ 迟到旧快照无法覆盖更新的架位事实，杏色仍只在备料架')

  // 基于新版本的合法移动应当放行，避免误杀正常操作
  const legalMove: InventoryEvent = {
    id: id(), baseRevision: result.snapshot.revision, at: tick(), type: 'move',
    rollId: 'R2', coreNo: r2.coreNo, from: '备料架', to: '裁切工位', stand: '北架',
    note: '基于最新台账的正常备料',
  }
  const legal = commit(result.snapshot, [legalMove])
  assert.equal(legal.rejected.length, 0)
  assert.equal(createView(legal.snapshot).byRoll.get('R2')!.currentLocation, '裁切工位')
  console.log('✓ 基于新版本的正常移动仍可提交')
}

/* 5. 性能：20 次连续点查，排序后第 19 个读数 ≤ 150 ms */
{
  const view = createView(fresh())
  const sample = view.rolls.slice(0, 20).map(roll => roll.coreNo)
  assert.equal(new Set(sample).size, 20)
  for (const coreNo of sample) lookupByCore(view, coreNo, () => performance.now())
  const readings = sample
    .map(coreNo => lookupByCore(view, coreNo, () => performance.now()).elapsedMs)
    .sort((a, b) => a - b)
  assert.ok(readings[18] <= 150, `第 19 个读数 ${readings[18]} ms 超标`)
  console.log(`✓ 20 次连续点查第 19 个读数 ${readings[18].toFixed(4)} ms ≤ 150 ms`)
}

console.log('\n全部盘库场景回归通过。')
