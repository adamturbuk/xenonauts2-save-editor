/**
 * SoldierExtractor — Phase 3 (revised)
 *
 * Extracts soldier names, entity IDs, and stat values from the parsed world data.
 *
 * Soldier detection: entities that appear in at least one stat CIV (HP, TU, ACC,
 * STR, REF, BRV) AND have a name in the NameComponent. This filters out non-soldier
 * entities (items, buildings, events) which have no stat entries.
 *
 * Known limitation: ~5 soldiers per save have stats stored in external game asset
 * templates rather than in the save file's ComponentMatrix. Those stats are returned
 * as null and show as "—" in the UI. They cannot be edited without injecting new
 * CIV/CA entries, which is out of scope for now.
 *
 * CIV format (ComponentIndicesV2):
 *   items[0] = 06: total entity count (N)
 *   items[1] = 06: index count for V1 entity (M)
 *   items[2] = 1c: entity_id for V1 entity  →  CA slot 1
 *   items[3..M] = 1c: internal component indices (skip)
 *   Then for each remaining entity:
 *     int64-07: K  →  K following 1c items
 *     items[+1] = 1c: entity_id  →  CA slot (sequential)
 *     items[+2..+K] = 1c: internal indices (skip)
 */
import { FsData, FsField } from '../parser/types'

export interface SoldierStats {
  hp:  number | null
  tu:  number | null
  acc: number | null
  str: number | null
  ref: number | null
  brv: number | null
}

export interface EditableStat {
  value:   number
  cmIndex: number
  caSlot:  number
}

export interface EditableSoldier {
  name:     string
  entityId: number
  stats:    { [K in keyof SoldierStats]: EditableStat | null }
}

export interface ExtractionLog {
  /** All named entities found in NameComponent CIV */
  allEntities: Array<{ entityId: number; name: string }>
  /** Entities identified as soldiers (appear in ≥1 stat CIV) */
  soldiers: Array<{
    entityId: number
    name:     string
    stats:    { [K in keyof SoldierStats]: { slot: number; value: number } | 'missing' }
  }>
  /** Named entities with NO stat entries (items, buildings, events, template-based soldiers) */
  nonSoldiers: Array<{ entityId: number; name: string }>
  /** Text lines for log file output */
  lines: string[]
}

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
 * Fixed V1 interpretation: items[0]=count (ignored), items[1]=M (indices),
 * items[2]=entity_id → slot 1, items[3..M]=internal (skip).
 */
function buildEntitySlotMap(civ: Extract<FsData, { kind: 'schema2-dict' }>): Map<number, number> {
  const map  = new Map<number, number>()
  const items = civ.items

  let i = 0
  const item0 = items[0] as any
  const item1 = items[1] as any

  // V1 explicit entry: items[0]=count(06), items[1]=M(06), items[2]=entity_id(1c)
  if (item0?.tagByte === 0x06 && item1?.tagByte === 0x06) {
    const entityItem = items[2] as any
    if (entityItem?.tagByte === 0x1c) {
      map.set(Number(entityItem.value), 1)   // V1 entity → CA slot 1
    }
    i = 2 + Number(item1.value)              // skip M items starting at index 2
  }

  // V2 batch entries
  let batchCount = 0
  while (i < items.length) {
    const item = items[i] as any
    if (!item) { i++; continue }

    if (item.kind === 'int64-07') {
      const N = Number(item.value)
      batchCount++
      const slot      = batchCount + 1       // batch K → CA slot K+1
      const entityItem = items[i + 1] as any
      if (entityItem?.tagByte === 0x1c) {
        map.set(Number(entityItem.value), slot)
      }
      i += N + 1                             // skip int64-07 + N following 1c items
    } else {
      i++
    }
  }

  return map
}

function readCAVal(caItem: FsData | null | undefined): number | null {
  if (!caItem || caItem.kind !== 'object') return null
  const vf = caItem.fields.find((f: FsField) => f.tag === 0x1f && f.name === '_val')
  if (!vf || vf.tag !== 0x1f) return null
  return vf.floatValue
}

/**
 * Extract all editable soldiers from the parsed world data,
 * and return a detailed extraction log.
 */
export function extractSoldiers(world: { root: FsData }): EditableSoldier[] {
  return extractSoldiersWithLog(world).soldiers
}

export function extractSoldiersWithLog(world: { root: FsData }): {
  soldiers: EditableSoldier[]
  log: ExtractionLog
} {
  const root = world.root as Extract<FsData, { kind: 'object' }>
  const cm   = (root.fields.find((f: any) => f.name === 'ComponentMatrix') as any)
    ?.value as Extract<FsData, { kind: 'schema2-dict' }>
  if (!cm) throw new Error('ComponentMatrix not found in root')

  const logLines: string[] = ['=== SoldierExtractor log ===', '']

  // ── 1. Build entity_id → name from NameComponent ──────────────────────
  const nameCM = cm.items.find((it: any) =>
    it?.kind === 'object' &&
    (it.fields as any[]).find((f: any) => f.name === 'DEBUG_TYPE')?.value?.value
      === 'Common.Components.NameComponent'
  ) as Extract<FsData, { kind: 'object' }>
  if (!nameCM || nameCM.kind !== 'object') throw new Error('NameComponent not found')

  const nameCa  = (nameCM.fields.find((f: any) => f.name === 'ComponentAliases') as any)
    ?.value as Extract<FsData, { kind: 'schema2-dict' }>
  const nameCiv = (nameCM.fields.find((f: any) => f.name === 'ComponentIndicesV2') as any)
    ?.value as Extract<FsData, { kind: 'schema2-dict' }>

  const nameEntitySlot = buildEntitySlotMap(nameCiv)
  const nameSlotEntity = new Map<number, number>()
  for (const [eid, slot] of nameEntitySlot) nameSlotEntity.set(slot, eid)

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

  logLines.push(`Named entities total: ${entityNameMap.size}`)

  // ── 2. Build per-stat entity→slot maps ────────────────────────────────
  interface StatCMInfo {
    cmIndex: number
    ca:      Extract<FsData, { kind: 'schema2-dict' }>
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
    statInfoMap.set(statEntry.key, { cmIndex: cmIdx, ca, entitySlotMap: buildEntitySlotMap(civ) })
  }

  // ── 3. Collect all entities that appear in ≥1 stat CIV ────────────────
  const entitiesWithStats = new Set<number>()
  for (const [, info] of statInfoMap) {
    for (const [eid] of info.entitySlotMap) entitiesWithStats.add(eid)
  }

  logLines.push(`Entities with ≥1 stat entry: ${entitiesWithStats.size}`)
  logLines.push('')

  // ── 4. Assemble soldiers: must have name + ≥1 stat ────────────────────
  const soldiers: EditableSoldier[] = []

  // Also build log data
  const logSoldiers: ExtractionLog['soldiers'] = []
  const logNonSoldiers: ExtractionLog['nonSoldiers'] = []
  const allEntities: ExtractionLog['allEntities'] = []

  // Log all named entities sorted by id
  for (const [eid, name] of [...entityNameMap.entries()].sort((a, b) => a[0] - b[0])) {
    allEntities.push({ entityId: eid, name })
  }

  for (const [entityId, name] of entityNameMap) {
    if (!entitiesWithStats.has(entityId)) {
      logNonSoldiers.push({ entityId, name })
      continue
    }

    const stats: { [K in keyof SoldierStats]: EditableStat | null } = {
      hp: null, tu: null, acc: null, str: null, ref: null, brv: null,
    }
    const logStats = {} as ExtractionLog['soldiers'][0]['stats']

    for (const { key } of STAT_TYPES) {
      const info = statInfoMap.get(key)
      if (!info) { logStats[key] = 'missing'; continue }
      const slot = info.entitySlotMap.get(entityId)
      if (slot === undefined) { logStats[key] = 'missing'; continue }
      const val = readCAVal(info.ca.items[slot])
      if (val === null) { logStats[key] = 'missing'; continue }
      stats[key] = { value: val, cmIndex: info.cmIndex, caSlot: slot }
      logStats[key] = { slot, value: val }
    }

    soldiers.push({ name, entityId, stats })
    logSoldiers.push({ entityId, name, stats: logStats })
  }

  // ── 5. Build log lines ─────────────────────────────────────────────────
  logLines.push(`=== Identified soldiers (${logSoldiers.length}) ===`)
  logLines.push('(entities that appear in ≥1 stat CIV and have a name)')
  logLines.push('')
  logLines.push('Entity  | Name                    | HP    | TU    | ACC   | STR   | REF   | BRV')
  logLines.push('--------|-------------------------|-------|-------|-------|-------|-------|------')

  for (const s of [...logSoldiers].sort((a, b) => a.entityId - b.entityId)) {
    function fmt(v: typeof s.stats.hp) {
      if (v === 'missing') return '  —  '
      return String(v.value).padStart(5)
    }
    const row = [
      String(s.entityId).padStart(6),
      s.name.padEnd(23).slice(0, 23),
      fmt(s.stats.hp), fmt(s.stats.tu), fmt(s.stats.acc),
      fmt(s.stats.str), fmt(s.stats.ref), fmt(s.stats.brv),
    ]
    logLines.push(row.join(' | '))
  }

  logLines.push('')
  logLines.push(`=== Non-soldier named entities (${logNonSoldiers.length}) ===`)
  logLines.push('(items, buildings, events, system entities, and template-based soldiers)')
  logLines.push('')

  for (const e of logNonSoldiers.sort((a, b) => a.entityId - b.entityId)) {
    logLines.push(`  entity ${String(e.entityId).padStart(5)}: "${e.name}"`)
  }

  logLines.push('')
  logLines.push('Note: soldiers listed as "non-soldier" above that appear in katonak.md')
  logLines.push('have their stats stored in external game asset templates (not in save file).')
  logLines.push('Those stats cannot be edited without injecting new CIV/CA entries.')

  soldiers.sort((a, b) => a.name.localeCompare(b.name))

  return {
    soldiers,
    log: {
      allEntities,
      soldiers: logSoldiers,
      nonSoldiers: logNonSoldiers,
      lines: logLines,
    },
  }
}
