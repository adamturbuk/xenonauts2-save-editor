/**
 * SoldierExtractor — Phase 3
 *
 * Extracts soldier names, entity IDs, and all 6 stat values from the
 * parsed world data. Uses ComponentIndicesV2 (CIV) to map entity IDs
 * to ComponentAliases (CA) slots, then reads _val float fields.
 *
 * Known limitations:
 * - HP CA stores CURRENT HP (not base HP) for injured soldiers
 * - Some soldiers use external game asset templates; their stats are
 *   absent from certain ComponentMatrix CIVs and will be null
 */
import { FsData, FsField } from '../parser/types'

export interface SoldierStats {
  hp:  number | null   // current HP (may be lower than base if injured)
  tu:  number | null
  acc: number | null
  str: number | null
  ref: number | null
  brv: number | null
}

export interface EditableStat {
  value: number
  /** CM index in ComponentMatrix */
  cmIndex: number
  /** CA slot index */
  caSlot: number
}

export interface EditableSoldier {
  name:     string
  entityId: number
  stats:    { [K in keyof SoldierStats]: EditableStat | null }
}

// Stat type → CM DEBUG_TYPE string
const STAT_TYPES: Array<{ key: keyof SoldierStats; debugType: string }> = [
  { key: 'hp',  debugType: 'Xenonauts.Common.Stats.HitPoints' },
  { key: 'tu',  debugType: 'Xenonauts.Common.Stats.TimeUnits' },
  { key: 'acc', debugType: 'Xenonauts.Common.Stats.Accuracy' },
  { key: 'str', debugType: 'Xenonauts.Common.Stats.Strength' },
  { key: 'ref', debugType: 'Xenonauts.Common.Stats.Reflexes' },
  { key: 'brv', debugType: 'Xenonauts.Common.Stats.Bravery' },
]

/**
 * Build entity_id → CA slot map from a ComponentIndicesV2 schema2-dict.
 *
 * CIV format:
 *   V1 explicit entry: items[0]=06:entity_id, items[1]=06:count,
 *     items[2..count+1]=internal_global_indices  → entity at CA slot 1
 *   V2 batch entries: 07/N header, then N 1c values
 *     → first 1c = entity_id → CA slot (batchNum+1)
 *     → remaining N-1 are internal component indices (NOT entity IDs)
 */
function buildEntitySlotMap(civ: Extract<FsData, { kind: 'schema2-dict' }>): Map<number, number> {
  const map = new Map<number, number>()
  const items = civ.items

  let i = 0
  const item0 = items[0] as any
  const item1 = items[1] as any

  // V1 explicit entry
  if (item0?.tagByte === 0x06 && item1?.tagByte === 0x06) {
    map.set(Number(item0.value), 1)
    i = 2 + Number(item1.value)  // skip entity_id + count + internal indices
  }

  // V2 batch entries
  let batchCount = 0
  while (i < items.length) {
    const item = items[i] as any
    if (!item) { i++; continue }

    if (item.kind === 'int64-07') {
      const N = Number(item.value)
      batchCount++
      const slot = batchCount + 1  // batch K → CA slot K+1
      const entityItem = items[i + 1] as any
      if (entityItem?.tagByte === 0x1c) {
        map.set(Number(entityItem.value), slot)
      }
      i += N + 1
    } else {
      i++
    }
  }

  return map
}

/**
 * Read _val from a CA object item (stat component).
 * Returns null if the item is absent or has no _val float field.
 */
function readCAVal(caItem: FsData | null | undefined): number | null {
  if (!caItem || caItem.kind !== 'object') return null
  const vf = caItem.fields.find((f: FsField) => f.tag === 0x1f && f.name === '_val')
  if (!vf || vf.tag !== 0x1f) return null
  return vf.floatValue
}

/**
 * Extract all editable soldiers from the parsed world data.
 */
export function extractSoldiers(world: { root: FsData }): EditableSoldier[] {
  const root = world.root as Extract<FsData, { kind: 'object' }>
  const cm = (root.fields.find((f: any) => f.name === 'ComponentMatrix') as any)
    ?.value as Extract<FsData, { kind: 'schema2-dict' }>
  if (!cm) throw new Error('ComponentMatrix not found in root')

  // ── 1. Find NameComponent by DEBUG_TYPE and build entity_id → name map ──
  const nameCM = cm.items.find((it: any) =>
    it?.kind === 'object' &&
    (it.fields as any[]).find((f: any) => f.name === 'DEBUG_TYPE')?.value?.value
      === 'Common.Components.NameComponent'
  ) as Extract<FsData, { kind: 'object' }>
  if (!nameCM || nameCM.kind !== 'object') throw new Error('NameComponent not found in ComponentMatrix')

  const nameCa  = (nameCM.fields.find((f: any) => f.name === 'ComponentAliases') as any)
    ?.value as Extract<FsData, { kind: 'schema2-dict' }>
  const nameCiv = (nameCM.fields.find((f: any) => f.name === 'ComponentIndicesV2') as any)
    ?.value as Extract<FsData, { kind: 'schema2-dict' }>

  const nameEntitySlot = buildEntitySlotMap(nameCiv)
  // Invert: slot → entity_id
  const nameSlotEntity = new Map<number, number>()
  for (const [eid, slot] of nameEntitySlot) nameSlotEntity.set(slot, eid)

  // Collect all named entities (look for objects with string _val fields)
  const entityNameMap = new Map<number, string>()
  for (let slot = 1; slot < nameCa.items.length; slot++) {
    const it = nameCa.items[slot] as any
    if (!it) continue
    let name: string | null = null
    if (it.kind === 'string') {
      name = it.value
    } else if (it.kind === 'object') {
      const vf = it.fields.find((f: any) => f.name === '_val')
      if (vf && (vf as any).value?.kind === 'string') name = (vf as any).value.value
      else if (vf && (vf as any).tag === 0x28) name = (vf as any).value?.value ?? null
    }
    if (name) {
      const eid = nameSlotEntity.get(slot)
      if (eid !== undefined) entityNameMap.set(eid, name)
    }
  }

  // ── 2. Build per-stat entity→slot maps ────────────────────────────────────
  interface StatCMInfo {
    cmIndex: number
    ca: Extract<FsData, { kind: 'schema2-dict' }>
    entitySlotMap: Map<number, number>
  }
  const statInfoMap = new Map<keyof SoldierStats, StatCMInfo>()

  for (let cmIdx = 0; cmIdx < cm.items.length; cmIdx++) {
    const item = cm.items[cmIdx] as any
    if (!item || item.kind !== 'object') continue
    const debugType = (item.fields.find((f: any) => f.name === 'DEBUG_TYPE') as any)?.value?.value
    if (!debugType) continue

    const statEntry = STAT_TYPES.find(s => s.debugType === debugType)
    if (!statEntry) continue

    const ca  = (item.fields.find((f: any) => f.name === 'ComponentAliases') as any)
      ?.value as Extract<FsData, { kind: 'schema2-dict' }>
    const civ = (item.fields.find((f: any) => f.name === 'ComponentIndicesV2') as any)
      ?.value as Extract<FsData, { kind: 'schema2-dict' }>
    if (!ca || !civ) continue

    statInfoMap.set(statEntry.key, {
      cmIndex: cmIdx,
      ca,
      entitySlotMap: buildEntitySlotMap(civ),
    })
  }

  // ── 3. Assemble EditableSoldier list ─────────────────────────────────────
  const soldiers: EditableSoldier[] = []

  for (const [entityId, name] of entityNameMap) {
    const stats: { [K in keyof SoldierStats]: EditableStat | null } = {
      hp: null, tu: null, acc: null, str: null, ref: null, brv: null,
    }

    for (const { key } of STAT_TYPES) {
      const info = statInfoMap.get(key)
      if (!info) continue

      const slot = info.entitySlotMap.get(entityId)
      if (slot === undefined) continue

      const val = readCAVal(info.ca.items[slot])
      if (val === null) continue

      stats[key] = { value: val, cmIndex: info.cmIndex, caSlot: slot }
    }

    soldiers.push({ name, entityId, stats })
  }

  // Sort by name for stable output
  soldiers.sort((a, b) => a.name.localeCompare(b.name))
  return soldiers
}
