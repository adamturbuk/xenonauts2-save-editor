/**
 * Browser-compatible save file loading and downloading.
 * Replaces the Node.js fs + zlib calls from StatEditor/WorldDataDecoder.
 */
import * as pako from 'pako'
import { parseWorldData }     from '../parser/FsDataParser'
import { serializeWorldData } from '../parser/FsDataSerializer'
import { WorldData }          from '../parser/types'
import { extractSoldiersWithLog, EditableSoldier, ExtractionLog } from '../editor/SoldierExtractor'
import { extractEconomy, EconomyData }                            from '../editor/EconomyExtractor'

export interface BrowserSaveContext {
  filename: string
  json:     Record<string, unknown>     // outer JSON wrapper (mutable)
  world:    WorldData                   // parsed FsData tree (mutable in-place)
  soldiers: EditableSoldier[]
  economy:  EconomyData
  log:      ExtractionLog
}

/** Load and parse a .json save file from a browser File object. */
export async function loadSaveFile(file: File): Promise<BrowserSaveContext> {
  const raw = await file.text()
  const text = raw.replace(/^\uFEFF/, '')   // strip BOM
  const json = JSON.parse(text) as Record<string, unknown>

  const asset = json.asset as Record<string, unknown>
  const worldDataB64 = asset.worldData as string

  // base64 → Uint8Array → gunzip → Buffer
  const compressed = base64ToBytes(worldDataB64)
  const binary     = Buffer.from(pako.inflate(compressed))

  const world                = parseWorldData(binary)
  const { soldiers, log }   = extractSoldiersWithLog(world as any)
  const economy              = extractEconomy(world as any)

  return { filename: file.name, json, world, soldiers, economy, log }
}

/** Download the extraction log as a .txt file. */
export function downloadLog(ctx: BrowserSaveContext): void {
  const text = ctx.log.lines.join('\n')
  const blob = new Blob([text], { type: 'text/plain' })
  const url  = URL.createObjectURL(blob)
  const name = ctx.filename.replace(/\.json$/i, '_entities.txt')
  const a    = document.createElement('a')
  a.href = url; a.download = name; a.click()
  URL.revokeObjectURL(url)
}

/**
 * Serialize the modified world, re-compress it, and trigger a browser download.
 * The output filename defaults to the original filename with "_modified" inserted.
 */
export function downloadSave(ctx: BrowserSaveContext, outputFilename?: string): void {
  const binary      = serializeWorldData(ctx.world)
  const compressed  = pako.gzip(binary, { level: 6 })
  const b64         = bytesToBase64(compressed)

  const outJson = ctx.json as any
  outJson.asset.worldData = b64

  const jsonStr  = JSON.stringify(outJson)
  const blob     = new Blob([jsonStr], { type: 'application/json' })
  const url      = URL.createObjectURL(blob)
  const name     = outputFilename ?? ctx.filename.replace(/\.json$/i, '_modified.json')

  const a = document.createElement('a')
  a.href     = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

// ── Helpers ────────────────────────────────────────────────────────────────

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}
