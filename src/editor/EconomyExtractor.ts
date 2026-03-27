/**
 * EconomyExtractor — Phase 3
 *
 * Extracts and edits economy-related values from the parsed world data:
 *
 * 1. Current funds — stored as OperationPoints CA[1]._val (float32)
 *    (the spendable currency shown in the strategy layer)
 *
 * 2. Nation funding — stored as FlatRelationsFunding CA[1..N]._val
 *    (per-nation monthly contributions, one slot per supported nation)
 *
 * Both components are located by DEBUG_TYPE search so CM index is
 * save-file-agnostic.
 */
import { FsData, FsField } from '../parser/types'

export interface EditableFloat {
  /** Current value */
  value:   number
  /** CM index in ComponentMatrix items[] */
  cmIndex: number
  /** CA slot index in ComponentAliases items[] */
  caSlot:  number
  /** Float field name inside the CA object (always '_val') */
  field:   string
}

export interface EconomyData {
  /** Current spendable funds (OperationPoints CA[1]._val) */
  funds: EditableFloat
  /** Per-nation monthly funding (FlatRelationsFunding CA[1..N]._val) */
  nationFunding: EditableFloat[]
}

/**
 * Read the _val float from a CA object item.
 * Returns null if absent or has no _val field.
 */
function readVal(caItem: FsData | null | undefined): number | null {
  if (!caItem || caItem.kind !== 'object') return null
  const f = caItem.fields.find((f: FsField) => f.tag === 0x1f && f.name === '_val')
  if (!f || f.tag !== 0x1f) return null
  return f.floatValue
}

/**
 * Find a ComponentMatrix entry by DEBUG_TYPE string.
 * Returns { cmIndex, item } or null if not found.
 */
function findCMEntry(
  cm: Extract<FsData, { kind: 'schema2-dict' }>,
  debugType: string
): { cmIndex: number; item: Extract<FsData, { kind: 'object' }> } | null {
  for (let i = 0; i < cm.items.length; i++) {
    const item = cm.items[i] as any
    if (!item || item.kind !== 'object') continue
    const dt = (item.fields.find((f: any) => f.name === 'DEBUG_TYPE') as any)?.value?.value
    if (dt === debugType) return { cmIndex: i, item }
  }
  return null
}

/**
 * Extract all editable economy values from the parsed world data.
 */
export function extractEconomy(world: { root: FsData }): EconomyData {
  const root = world.root as Extract<FsData, { kind: 'object' }>
  const cm = (root.fields.find((f: any) => f.name === 'ComponentMatrix') as any)
    ?.value as Extract<FsData, { kind: 'schema2-dict' }>
  if (!cm) throw new Error('ComponentMatrix not found in root')

  // ── 1. Current funds: OperationPoints CA[1]._val ──────────────────────────
  const opEntry = findCMEntry(cm, 'Xenonauts.Strategy.Components.OperationPoints')
  if (!opEntry) throw new Error('OperationPoints not found in ComponentMatrix')

  const opCa = (opEntry.item.fields.find((f: any) => f.name === 'ComponentAliases') as any)
    ?.value as Extract<FsData, { kind: 'schema2-dict' }>
  if (!opCa) throw new Error('OperationPoints ComponentAliases not found')

  // CA[1] holds the current funds
  const fundsVal = readVal(opCa.items[1])
  if (fundsVal === null) throw new Error('OperationPoints CA[1]._val not found')

  const funds: EditableFloat = {
    value:   fundsVal,
    cmIndex: opEntry.cmIndex,
    caSlot:  1,
    field:   '_val',
  }

  // ── 2. Nation funding: FlatRelationsFunding CA[1..N]._val ─────────────────
  const frf = findCMEntry(cm, 'Xenonauts.Strategy.Components.FlatRelationsFunding')
  if (!frf) throw new Error('FlatRelationsFunding not found in ComponentMatrix')

  const frfCa = (frf.item.fields.find((f: any) => f.name === 'ComponentAliases') as any)
    ?.value as Extract<FsData, { kind: 'schema2-dict' }>
  if (!frfCa) throw new Error('FlatRelationsFunding ComponentAliases not found')

  const nationFunding: EditableFloat[] = []
  // CA[0] is the count (int64); actual nation data starts at slot 1
  for (let slot = 1; slot < frfCa.items.length; slot++) {
    const val = readVal(frfCa.items[slot])
    if (val === null) continue
    nationFunding.push({ value: val, cmIndex: frf.cmIndex, caSlot: slot, field: '_val' })
  }

  return { funds, nationFunding }
}

/**
 * Mutate a single EditableFloat value in the parsed tree.
 *
 * @param world    - parsed world data (will be mutated in place)
 * @param editable - EditableFloat from extractEconomy()
 * @param newValue - new numeric value
 * @returns true if the field was found and updated
 */
export function setEconomyValue(
  world: { root: FsData },
  editable: EditableFloat,
  newValue: number
): boolean {
  const root = world.root as Extract<FsData, { kind: 'object' }>
  const cm = (root.fields.find((f: any) => f.name === 'ComponentMatrix') as any)
    ?.value as Extract<FsData, { kind: 'schema2-dict' }>

  const cmItem = cm.items[editable.cmIndex] as Extract<FsData, { kind: 'object' }>
  if (!cmItem || cmItem.kind !== 'object') return false

  const ca = (cmItem.fields.find((f: any) => f.name === 'ComponentAliases') as any)
    ?.value as Extract<FsData, { kind: 'schema2-dict' }>
  if (!ca) return false

  const caItem = ca.items[editable.caSlot] as Extract<FsData, { kind: 'object' }>
  if (!caItem || caItem.kind !== 'object') return false

  const vf = caItem.fields.find(
    (f: FsField) => f.tag === 0x1f && f.name === editable.field
  )
  if (!vf || vf.tag !== 0x1f) return false

  vf.floatValue = newValue
  editable.value = newValue
  return true
}
