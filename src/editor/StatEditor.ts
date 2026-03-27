/**
 * StatEditor — Phase 3
 *
 * Modifies soldier stat values in the parsed world data tree,
 * then re-serializes to binary.
 *
 * Since FsData nodes are plain objects (not frozen), we can mutate
 * _val floatValue fields directly in the parsed tree.
 */
import * as zlib from 'zlib'
import * as fs   from 'fs'
import { decodeWorldData }     from '../parser/WorldDataDecoder'
import { parseWorldData }      from '../parser/FsDataParser'
import { serializeWorldData }  from '../parser/FsDataSerializer'
import { FsData, FsField }     from '../parser/types'
import { extractSoldiers, EditableSoldier } from './SoldierExtractor'

export interface WorldContext {
  json:    Record<string, unknown>   // outer JSON wrapper
  world:   ReturnType<typeof parseWorldData>
  soldiers: EditableSoldier[]
}

/** Load and parse a save file, returning a mutable world context. */
export function loadSave(savePath: string): WorldContext {
  const raw     = fs.readFileSync(savePath, 'utf8').replace(/^\uFEFF/, '')
  const json    = JSON.parse(raw)
  const binary  = decodeWorldData(savePath)
  const world   = parseWorldData(binary)
  const soldiers = extractSoldiers(world as any)
  return { json, world, soldiers }
}

/**
 * Set a soldier's stat value in the parsed tree.
 *
 * @param ctx     - WorldContext from loadSave()
 * @param entityId - soldier entity ID
 * @param stat    - stat key: 'hp' | 'tu' | 'acc' | 'str' | 'ref' | 'brv'
 * @param newValue - new integer value (will be stored as float32)
 * @returns true if the edit succeeded
 */
export function setStat(
  ctx: WorldContext,
  entityId: number,
  stat: 'hp' | 'tu' | 'acc' | 'str' | 'ref' | 'brv',
  newValue: number
): boolean {
  const soldier = ctx.soldiers.find(s => s.entityId === entityId)
  if (!soldier) return false

  const editable = soldier.stats[stat]
  if (!editable) return false  // template-based stat, not editable

  // Navigate to the CA item in the parsed tree
  const root = ctx.world.root as Extract<FsData, { kind: 'object' }>
  const cm   = (root.fields.find((f: any) => f.name === 'ComponentMatrix') as any)
    ?.value as Extract<FsData, { kind: 'schema2-dict' }>

  const cmItem = cm.items[editable.cmIndex] as Extract<FsData, { kind: 'object' }>
  const ca     = (cmItem.fields.find((f: any) => f.name === 'ComponentAliases') as any)
    ?.value as Extract<FsData, { kind: 'schema2-dict' }>

  const caItem = ca.items[editable.caSlot] as Extract<FsData, { kind: 'object' }>
  if (!caItem || caItem.kind !== 'object') return false

  const vf = caItem.fields.find((f: FsField) => f.tag === 0x1f && f.name === '_val')
  if (!vf || vf.tag !== 0x1f) return false

  // Mutate in place — this is the round-trip safe approach
  vf.floatValue = newValue
  // Also update the cached value in soldiers list
  editable.value = newValue

  return true
}

/**
 * Serialize the modified world data and write to an output file.
 *
 * @param ctx        - WorldContext (possibly modified)
 * @param outputPath - destination file path (default: save_modified.json)
 */
export function saveSave(ctx: WorldContext, outputPath = 'save_modified.json'): void {
  const newBinary    = serializeWorldData(ctx.world)
  const newCompressed = zlib.gzipSync(newBinary, { level: 6 })
  const json = ctx.json as any
  json.asset.worldData = newCompressed.toString('base64')
  fs.writeFileSync(outputPath, JSON.stringify(json), 'utf8')
}
