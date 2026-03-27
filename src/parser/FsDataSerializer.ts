import { BinaryWriter } from './BinaryWriter'
import { FsData, FsField, TypeAnnotation, EndMarker, WorldData } from './types'

export function serializeWorldData(data: WorldData): Buffer {
  const w = new BinaryWriter()
  w.writeBuffer(data.fileHeaderBytes)
  serializeValue(w, data.root)
  if (data.trailingEndMarker) {
    w.writeUInt8(0x05)
  }
  return w.toBuffer()
}

function writeTypeAnnotation(w: BinaryWriter, ann: TypeAnnotation): void {
  w.writeUInt32LE(ann.typeKind)
  w.writeUInt8(ann.subByte)
  w.writeString16(ann.typeName)
}

function writeEndMarker(w: BinaryWriter, em: EndMarker): void {
  for (const b of em) w.writeUInt8(b)
}

function serializeValue(w: BinaryWriter, data: FsData): void {
  switch (data.kind) {
    case 'int32':
      w.writeUInt8(0x01)
      w.writeInt32LE(data.value)
      break

    case 'int64':
      w.writeUInt8(data.tagByte)
      w.writeInt64LE(data.value)
      break

    case 'int64-07':
      w.writeUInt8(0x07)
      w.writeUInt8(data.subByte)
      w.writeInt64LE(data.value)
      break

    case 'float32':
      w.writeUInt8(data.tagByte)
      w.writeFloatLE(data.value)
      break

    case 'null-2c':
      w.writeUInt8(0x2c)
      w.writeUInt8(data.subByte)
      break

    case 'marker-07':
      w.writeUInt8(0x07)
      w.writeUInt8(data.subByte)
      break

    case 'float64':
      w.writeUInt8(data.tagByte)
      w.writeDoubleLE(data.value)
      break

    case 'string':
      if (data.tagByte === 0x01) {
        // Raw string: tag + [uint32 len][UTF-16], no sub-byte
        w.writeUInt8(0x01)
        w.writeString16(data.value)
      } else {
        // Sub-byte string: tag + 0x01 + [uint32 len][UTF-16]
        w.writeUInt8(data.tagByte)
        w.writeUInt8(0x01)
        w.writeString16(data.value)
      }
      break

    case 'object':
      w.writeUInt8(0x04)
      if (data.typeAnn !== null) {
        w.writeUInt8(0x2f)
        writeTypeAnnotation(w, data.typeAnn)
      }
      if (data.schemaId !== null) {
        w.writeUInt8(0x30)
        w.writeUInt32LE(data.schemaId)
      }
      for (const field of data.fields) {
        serializeField(w, field, data.schemaId)
      }
      writeEndMarker(w, data.endMarker)
      break

    case 'field':
      serializeField(w, data.data, null)
      break

    case 'schema1-dict':
      w.writeUInt8(0x30)
      w.writeUInt32LE(1)
      for (const field of data.fields) {
        serializeField(w, field, 1)
      }
      w.writeUInt8(0x05)
      break

    case 'schema2-dict':
      w.writeUInt8(0x30)
      w.writeUInt32LE(2)
      for (const item of data.items) {
        if (item === null) {
          w.writeUInt8(0x2e)
        } else {
          serializeValue(w, item)
        }
      }
      if (data.endMarker !== null) {
        writeEndMarker(w, data.endMarker)
      }
      break

    case 'typed-array':
      w.writeUInt8(0x2f)
      writeTypeAnnotation(w, data.typeAnn)
      w.writeUInt8(0x06)
      w.writeInt64LE(BigInt(data.items.length))
      for (const item of data.items) {
        serializeValue(w, item)
      }
      writeEndMarker(w, data.endMarker)
      break
  }
}

function serializeField(w: BinaryWriter, field: FsField, parentSchemaId: number | null): void {
  switch (field.tag) {
    case 0x1f:
      w.writeUInt8(0x1f)
      w.writeUInt8(0x01)
      w.writeString16(field.name)
      w.writeFloatLE(field.floatValue)
      break

    case 0x2b:
      w.writeUInt8(0x2b)
      w.writeUInt8(0x01)
      w.writeString16(field.name)
      w.writeUInt8(field.boolValue ? 1 : 0)
      break

    case 0x2d:
      w.writeUInt8(0x2d)
      w.writeUInt8(0x01)
      w.writeString16(field.name)
      break

    case 0x1b:
    case 0x27:
    case 0x03:
      w.writeUInt8(field.tag)
      w.writeUInt8(0x01)
      w.writeString16(field.name)
      // Schema-1 rule: 0x1b keyed fields → raw int64 (no tag prefix)
      if (field.tag === 0x1b && parentSchemaId === 1 && field.value.kind === 'int64') {
        w.writeInt64LE(field.value.value)
      } else {
        serializeValue(w, field.value)
      }
      break
  }
}
