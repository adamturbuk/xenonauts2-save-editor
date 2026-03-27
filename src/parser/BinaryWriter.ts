export class BinaryWriter {
  private chunks: Buffer[] = []
  private _length = 0

  get length(): number {
    return this._length
  }

  writeUInt8(v: number): void {
    const b = Buffer.allocUnsafe(1)
    b.writeUInt8(v, 0)
    this.chunks.push(b)
    this._length++
  }

  writeUInt32LE(v: number): void {
    const b = Buffer.allocUnsafe(4)
    b.writeUInt32LE(v, 0)
    this.chunks.push(b)
    this._length += 4
  }

  writeInt32LE(v: number): void {
    const b = Buffer.allocUnsafe(4)
    b.writeInt32LE(v, 0)
    this.chunks.push(b)
    this._length += 4
  }

  writeFloatLE(v: number): void {
    const b = Buffer.allocUnsafe(4)
    b.writeFloatLE(v, 0)
    this.chunks.push(b)
    this._length += 4
  }

  writeDoubleLE(v: number): void {
    const b = Buffer.allocUnsafe(8)
    b.writeDoubleLE(v, 0)
    this.chunks.push(b)
    this._length += 8
  }

  writeInt64LE(v: bigint): void {
    const b = Buffer.allocUnsafe(8)
    const lo = Number(v & 0xFFFFFFFFn) >>> 0
    const hi = Number((v >> 32n) & 0xFFFFFFFFn) | 0
    b.writeUInt32LE(lo, 0)
    b.writeInt32LE(hi, 4)
    this.chunks.push(b)
    this._length += 8
  }

  writeUTF16LE(s: string): void {
    const b = Buffer.from(s, 'utf16le')
    this.chunks.push(b)
    this._length += b.length
  }

  writeString16(s: string): void {
    this.writeUInt32LE(s.length)
    this.writeUTF16LE(s)
  }

  writeBuffer(buf: Buffer): void {
    this.chunks.push(buf)
    this._length += buf.length
  }

  toBuffer(): Buffer {
    return Buffer.concat(this.chunks)
  }
}
