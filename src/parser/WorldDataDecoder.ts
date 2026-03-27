import * as zlib from 'zlib'
import * as fs from 'fs'

export function decodeWorldData(jsonPath: string): Buffer {
  const raw = fs.readFileSync(jsonPath, 'utf8').replace(/^\uFEFF/, '')
  const json = JSON.parse(raw)
  const compressed = Buffer.from(json.asset.worldData, 'base64')
  return zlib.gunzipSync(compressed)
}

export function encodeWorldData(binary: Buffer, jsonPath: string, outputPath: string): void {
  const raw = fs.readFileSync(jsonPath, 'utf8').replace(/^\uFEFF/, '')
  const json = JSON.parse(raw)
  const compressed = zlib.gzipSync(binary, { level: 6 })
  json.asset.worldData = compressed.toString('base64')
  fs.writeFileSync(outputPath, JSON.stringify(json), 'utf8')
}
