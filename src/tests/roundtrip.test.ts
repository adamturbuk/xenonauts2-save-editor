import * as path from 'path'
import { decodeWorldData } from '../parser/WorldDataDecoder'
import { parseWorldData } from '../parser/FsDataParser'
import { serializeWorldData } from '../parser/FsDataSerializer'

const SAVE_FILE = path.resolve(__dirname, '../../user_test-8.json')

describe('Round-trip: parse + serialize = identical bytes', () => {
  test('decode → parse → serialize → byte-equal to original', () => {
    const binary = decodeWorldData(SAVE_FILE)
    console.log(`Binary size: ${binary.length} bytes`)

    let worldData
    try {
      worldData = parseWorldData(binary)
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e)
      throw new Error(`Parse failed: ${msg}`)
    }

    const reserialized = serializeWorldData(worldData)
    console.log(`Reserialized size: ${reserialized.length} bytes`)

    if (reserialized.length !== binary.length) {
      // Find first difference for diagnostics
      const minLen = Math.min(reserialized.length, binary.length)
      for (let i = 0; i < minLen; i++) {
        if (reserialized[i] !== binary[i]) {
          throw new Error(
            `Size mismatch (${reserialized.length} vs ${binary.length}) ` +
            `and first byte diff at offset 0x${i.toString(16)}: ` +
            `got 0x${reserialized[i].toString(16)}, expected 0x${binary[i].toString(16)}`
          )
        }
      }
      throw new Error(
        `Size mismatch: serialized=${reserialized.length}, original=${binary.length}`
      )
    }

    // Find first differing byte
    for (let i = 0; i < binary.length; i++) {
      if (reserialized[i] !== binary[i]) {
        const ctx = Array.from(binary.slice(Math.max(0, i - 4), i + 8))
          .map(b => b.toString(16).padStart(2, '0')).join(' ')
        throw new Error(
          `Byte mismatch at offset 0x${i.toString(16)}: ` +
          `got 0x${reserialized[i].toString(16)}, expected 0x${binary[i].toString(16)}. ` +
          `Context: ${ctx}`
        )
      }
    }

    expect(reserialized.equals(binary)).toBe(true)
    console.log('Round-trip: PASS')
  })
})
