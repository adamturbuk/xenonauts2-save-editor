import { BinaryReader } from './BinaryReader'
import { FsData, FsField, TypeAnnotation, EndMarker, WorldData } from './types'

export function parseWorldData(buf: Buffer): WorldData {
  const parser = new FsDataParser(buf)
  return parser.parse()
}

class FsDataParser {
  private r: BinaryReader
  private buf: Buffer

  constructor(buf: Buffer) {
    this.buf = buf
    this.r = new BinaryReader(buf)
  }

  parse(): WorldData {
    const headerStart = 0
    this.parseFileHeader()
    const fileHeaderBytes = this.buf.slice(headerStart, this.r.pos)

    const root = this.parseValue()

    // Consume optional file-level trailing EndMarker (0x05)
    let trailingEndMarker = false
    if (this.r.remaining === 1 && this.r.peekUInt8() === 0x05) {
      this.r.readUInt8()
      trailingEndMarker = true
    }

    if (this.r.remaining > 0) {
      throw new Error(
        `Unexpected bytes after root: ${this.r.remaining} bytes remaining at pos 0x${this.r.pos.toString(16)}`
      )
    }

    return { fileHeaderBytes, root, trailingEndMarker }
  }

  private parseFileHeader(): void {
    // Format: 02 [uint32] [00 01 uint32 UTF-16xN] [00-padding until 04]
    const tag = this.r.readUInt8()
    if (tag !== 0x02) {
      throw new Error(`Expected file header tag 0x02, got 0x${tag.toString(16)} at pos 0`)
    }
    this.r.readUInt32LE()             // type count / version (47)
    this.r.readUInt8()                // sep = 0x00
    this.r.readUInt8()                // id  = 0x01
    const strLen = this.r.readUInt32LE()
    this.r.readUTF16LE(strLen)        // "FullSerializer.fsData, Assembly-CSharp-firstpass"
    // Skip null-byte padding
    while (this.r.remaining > 0 && this.r.peekUInt8() === 0x00) {
      this.r.readUInt8()
    }
  }

  parseValue(): FsData {
    const pos = this.r.pos
    const tag = this.r.readUInt8()

    switch (tag) {
      case 0x04:
        return this.parseObjectBody()

      case 0x01: {
        // Raw string: [uint32 len][UTF-16]  — no sub-byte
        const s = this.r.readString16()
        return { kind: 'string', tagByte: 0x01, value: s }
      }

      case 0x06:
        return { kind: 'int64', tagByte: 0x06, value: this.r.readInt64LE() }

      case 0x1c:
        return { kind: 'int64', tagByte: 0x1c, value: this.r.readInt64LE() }

      case 0x1b:
      case 0x27:
      case 0x28: {
        this.r.readUInt8()  // sub-byte = 0x01
        const s = this.r.readString16()
        return { kind: 'string', tagByte: tag as 0x1b | 0x27 | 0x28, value: s }
      }

      case 0x07: {
        // 2-byte tag: 07 [subByte] + 8 bytes int64
        const subByte = this.r.readUInt8()
        const value = this.r.readInt64LE()
        return { kind: 'int64-07', subByte, value }
      }

      case 0x20:
        return { kind: 'float32', tagByte: 0x20, value: this.r.readFloatLE() }

      case 0x2c:
        return { kind: 'null-2c', subByte: this.r.readUInt8() }

      case 0x22:
        return { kind: 'float64', tagByte: 0x22, value: this.r.readDoubleLE() }

      // Field entries embedded inside schema-2 dicts
      case 0x1f:
      case 0x2b:
      case 0x2d:
      case 0x1b:
      case 0x27:
      case 0x03: {
        // Put the tag back by treating this as parsing a field
        // (we've already consumed the tag byte above as `tag`)
        const field = this.parseFieldBody(tag as 0x1f | 0x2b | 0x2d | 0x1b | 0x27 | 0x03, null)
        return { kind: 'field', data: field }
      }

      case 0x2f:
        return this.parseTypedArrayValue()

      case 0x30:
        return this.parseSchema1DictValue()

      default:
        throw new Error(
          `Unknown value tag: 0x${tag.toString(16)} at pos 0x${pos.toString(16)}`
        )
    }
  }

  private parseObjectBody(): FsData {
    // After 0x04 was consumed. Optionally read a schema annotation (2f or 30),
    // then read key-value fields until 05 / 07xx.
    let typeAnn: TypeAnnotation | null = null
    let schemaId: number | null = null

    const firstByte = this.r.peekUInt8()
    if (firstByte === 0x2f) {
      this.r.readUInt8()
      typeAnn = this.readTypeAnnotation()
    } else if (firstByte === 0x30) {
      this.r.readUInt8()
      schemaId = this.r.readUInt32LE()
    }

    const fields: FsField[] = []
    const endMarker = this.parseFields(fields, schemaId)

    return { kind: 'object', typeAnn, schemaId, fields, endMarker }
  }

  private readTypeAnnotation(): TypeAnnotation {
    const typeKind = this.r.readUInt32LE()
    const subByte  = this.r.readUInt8()
    const typeName = this.r.readString16()
    return { typeKind, subByte, typeName }
  }

  private parseFields(fields: FsField[], schemaId: number | null): EndMarker {
    while (true) {
      const b = this.r.peekUInt8()
      if (b === 0x05) {
        this.r.readUInt8()
        return [0x05]
      }
      if (b === 0x07) {
        this.r.readUInt8()
        const sub = this.r.readUInt8()
        return [0x07, sub]
      }
      fields.push(this.parseField(schemaId))
    }
  }

  private parseField(schemaId: number | null): FsField {
    const pos = this.r.pos
    const tag = this.r.readUInt8()
    if (tag !== 0x1f && tag !== 0x2b && tag !== 0x2d && tag !== 0x1b && tag !== 0x27 && tag !== 0x03) {
      throw new Error(
        `Unknown field tag: 0x${tag.toString(16)} at pos 0x${pos.toString(16)}`
      )
    }
    return this.parseFieldBody(tag, schemaId)
  }

  private parseFieldBody(tag: 0x1f | 0x2b | 0x2d | 0x1b | 0x27 | 0x03, schemaId: number | null): FsField {
    switch (tag) {
      case 0x1f: {   // float field: 1f 01 [name] [float32]
        this.r.readUInt8()
        const name       = this.r.readString16()
        const floatValue = this.r.readFloatLE()
        return { tag: 0x1f, name, floatValue }
      }
      case 0x2b: {   // bool field:  2b 01 [name] [uint8]
        this.r.readUInt8()
        const name      = this.r.readString16()
        const boolValue = this.r.readUInt8() !== 0
        return { tag: 0x2b, name, boolValue }
      }
      case 0x2d: {   // null field:  2d 01 [name]
        this.r.readUInt8()
        const name = this.r.readString16()
        return { tag: 0x2d, name }
      }
      case 0x1b:
      case 0x27:
      case 0x03: {   // keyed field: tag 01 [name] [value]
        this.r.readUInt8()  // sub = 0x01
        const name = this.r.readString16()

        // Schema-1 rule: 0x1b-keyed fields carry a raw int64 value (no tag prefix)
        if (tag === 0x1b && schemaId === 1) {
          const rawId = this.r.readInt64LE()
          return {
            tag: 0x1b,
            name,
            value: { kind: 'int64', tagByte: 0x06, value: rawId }
          }
        }

        const value = this.parseValue()
        return { tag: tag as 0x1b | 0x27 | 0x03, name, value }
      }
    }
  }

  private parseTypedArrayValue(): FsData {
    // 0x2f already consumed. Read: [typeAnn] 06 [int64 count] [count items]
    const typeAnn = this.readTypeAnnotation()

    const countTag = this.r.readUInt8()
    if (countTag !== 0x06) {
      throw new Error(
        `Expected 0x06 count tag after typed-array annotation at pos ` +
        `0x${(this.r.pos - 1).toString(16)}, got 0x${countTag.toString(16)}`
      )
    }
    const count = this.r.readInt64LE()

    const items: FsData[] = []
    const countNum = Number(count)
    for (let i = 0; i < countNum; i++) {
      items.push(this.parseValue())
    }

    // Consume trailing EndMarker (05 or 07xx)
    const emByte = this.r.readUInt8()
    let endMarker: EndMarker
    if (emByte === 0x07) {
      const sub = this.r.readUInt8()
      endMarker = [0x07, sub]
    } else {
      endMarker = [0x05]
    }

    return { kind: 'typed-array', typeAnn, items, endMarker }
  }

  private parseSchema1DictValue(): FsData {
    // 0x30 already consumed. Dispatch on schemaId.
    const schemaId = this.r.readUInt32LE()
    if (schemaId === 2) {
      return this.parseSchema2DictBody()
    }
    if (schemaId !== 1) {
      throw new Error(
        `Unsupported schema-dict id ${schemaId} at pos 0x${(this.r.pos - 4).toString(16)}`
      )
    }

    // Schema-1 dict entries use the same encoding as Object fields.
    // Reuse parseField(schemaId=1) which handles all field tag variants.
    const fields: FsField[] = []
    while (true) {
      const b = this.r.peekUInt8()
      if (b === 0x05) { this.r.readUInt8(); break }
      if (b === 0x07) { this.r.readUInt8(); this.r.readUInt8(); break }
      fields.push(this.parseField(1))
    }

    return { kind: 'schema1-dict', fields }
  }

  private parseSchema2DictBody(): FsData {
    // schemaId=2 already consumed.
    // Each item: 0x2e = absent (null), or any tagged FsData value.
    // EndMarker rules:
    //   05       — own EndMarker, consume
    //   07 05       — own EndMarker, consume
    //   07 07 05    — compound EndMarker (2 levels), consume all
    //   07 07 07 05 — compound EndMarker (3 levels), consume all
    //   07 06       — 2-byte tagged int64 VALUE, let parseValue handle it (continue)
    //   07 07 06... — int64-07 with subByte=0x07, let parseValue handle it (continue)
    // Rule: 07 07 is a compound EndMarker ONLY if the byte after is also 07 or 05.
    // If the byte after 07 07 is anything else, it is an int64-07 value.
    const items: Array<FsData | null> = []
    while (true) {
      const b = this.r.peekUInt8()
      if (b === 0x05) break
      if (b === 0x07) {
        const sub2 = this.buf[this.r.pos + 1]
        if (sub2 === 0x05) break      // own EndMarker — handled below
        if (sub2 === 0x07) {
          // Only treat as compound EndMarker if the byte after 07 07 is 07 or 05.
          // Otherwise it is an int64-07 value (subByte=0x07) — fall through to parseValue().
          const sub3 = this.buf[this.r.pos + 2]
          if (sub3 === 0x07 || sub3 === 0x05) {
            // Compound EndMarker: 07 07 [07...] 05 — consume all bytes
            const emBytes: number[] = []
            while (this.r.peekUInt8() === 0x07) {
              emBytes.push(0x07)
              this.r.readUInt8()
            }
            const trail = this.r.readUInt8()  // must be 05
            if (trail !== 0x05) {
              throw new Error(`Expected 0x05 to terminate compound EndMarker in schema2-dict at pos 0x${(this.r.pos - 1).toString(16)}, got 0x${trail.toString(16)}`)
            }
            emBytes.push(0x05)
            return { kind: 'schema2-dict', items, endMarker: emBytes }
          }
          // sub3 is not 07/05: ambiguous — could be:
          //   (a) EndMarker: 07 07 terminates this dict, bytes after belong to outer context
          //   (b) int64-07 value: 07 07 [8-byte int64], followed by a valid item tag
          // Disambiguate by looking at the byte 10 positions ahead (= right after the
          // potential 8-byte int64 value). If it is a known valid item tag, this is case (b).
          // If it is not a valid tag (e.g. 0x00), this is case (a) — EndMarker.
          // Known valid schema2-dict item tags:
          //   int64: 06 1c, int64-07: 07, string: 01 1b 27 28, object: 04,
          //   field: 1f 2b 2d, typed-array: 2f, dict: 30, float32: 20, float64: 22,
          //   null-2c: 2c, absent: 2e, EndMarker: 05
          const VALID_TAGS = new Set([
            0x01, 0x04, 0x05, 0x06, 0x07,
            0x1b, 0x1c, 0x1f, 0x20, 0x22,
            0x27, 0x28, 0x2b, 0x2c, 0x2d, 0x2e, 0x2f, 0x30,
          ])
          const byteAfterInt64 = this.buf[this.r.pos + 10]  // pos + 1(tag) + 1(sub) + 8(int64) = pos+10
          if (VALID_TAGS.has(byteAfterInt64)) {
            // Valid tag follows the potential int64-07 — fall through to parseValue()
          } else {
            // Invalid tag after potential int64: 07 07 is a 2-byte block separator.
            // Consume both bytes, record as marker-07 item, and continue the loop.
            this.r.readUInt8()   // consume first  0x07
            this.r.readUInt8()   // consume second 0x07
            items.push({ kind: 'marker-07', subByte: 0x07 })
            continue
          }
        }
        // sub2 === 0x06 or non-EndMarker sub2: value type — fall through to parseValue()
      }
      if (b === 0x2e) {
        this.r.readUInt8()
        items.push(null)
      } else {
        items.push(this.parseValue())
      }
    }

    let endMarker: import('./types').EndMarker | null = null
    const b2 = this.r.peekUInt8()
    if (b2 === 0x05) {
      this.r.readUInt8()
      endMarker = [0x05]
    } else if (b2 === 0x07) {
      const sub2 = this.buf[this.r.pos + 1]
      if (sub2 === 0x05) {
        this.r.readUInt8()
        this.r.readUInt8()
        endMarker = [0x07, 0x05]
      }
      // sub2 === 0x07: belongs to outer object, leave unconsumed (endMarker=null)
    }

    return { kind: 'schema2-dict', items, endMarker }
  }
}
