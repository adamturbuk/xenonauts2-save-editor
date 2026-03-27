export class BinaryReader {
  private buf: Buffer
  pos: number

  constructor(buf: Buffer) {
    this.buf = buf
    this.pos = 0
  }

  get length(): number {
    return this.buf.length
  }

  get remaining(): number {
    return this.buf.length - this.pos
  }

  readUInt8(): number {
    const v = this.buf.readUInt8(this.pos)
    this.pos++
    return v
  }

  peekUInt8(): number {
    return this.buf.readUInt8(this.pos)
  }

  readUInt32LE(): number {
    const v = this.buf.readUInt32LE(this.pos)
    this.pos += 4
    return v
  }

  readInt32LE(): number {
    const v = this.buf.readInt32LE(this.pos)
    this.pos += 4
    return v
  }

  readFloatLE(): number {
    const v = this.buf.readFloatLE(this.pos)
    this.pos += 4
    return v
  }

  readDoubleLE(): number {
    const v = this.buf.readDoubleLE(this.pos)
    this.pos += 8
    return v
  }

  readInt64LE(): bigint {
    const lo = BigInt(this.buf.readUInt32LE(this.pos))
    const hi = BigInt(this.buf.readInt32LE(this.pos + 4))
    this.pos += 8
    return (hi << 32n) | lo
  }

  readUTF16LE(charCount: number): string {
    const byteLen = charCount * 2
    const slice = this.buf.slice(this.pos, this.pos + byteLen)
    this.pos += byteLen
    return slice.toString('utf16le')
  }

  readBytes(n: number): Buffer {
    const slice = this.buf.slice(this.pos, this.pos + n)
    this.pos += n
    return slice
  }

  readString16(): string {
    const len = this.readUInt32LE()
    return this.readUTF16LE(len)
  }
}
