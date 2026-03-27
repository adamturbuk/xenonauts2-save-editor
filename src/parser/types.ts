// TypeAnnotation: appears after 0x2f tag
// Format: [uint32 typeKind][uint8 subByte=0x01][uint32 nameLen][UTF-16 name]
export interface TypeAnnotation {
  typeKind: number
  subByte: number    // always 0x01, stored for exact round-trip
  typeName: string
}

// EndMarker: raw byte sequence — one or more 0x07 bytes followed by 0x05,
// or just [0x05]. Stored as a number[] for exact round-trip.
// Examples: [0x05], [0x07, 0x05], [0x07, 0x07, 0x05], [0x07, 0x07, 0x07, 0x05]
export type EndMarker = number[]

// FsField: a single field entry inside an object
//
// Self-contained field tags (include both key and value):
//   0x1f: float  (1f 01 [name] [float32])
//   0x2b: bool   (2b 01 [name] [uint8])
//   0x2d: null   (2d 01 [name])
//
// Keyed field tags (tag + sub=01 + name, followed by a value):
//   0x1b / 0x27 / 0x03
//
// Special: in schema-1 objects, 0x1b keyed fields have raw int64 values (no tag prefix).
// The 'rawId' variant is used for those; 'value' variant for everything else.
export type FsField =
  | { tag: 0x1f; name: string; floatValue: number }
  | { tag: 0x2b; name: string; boolValue: boolean }
  | { tag: 0x2d; name: string }
  | { tag: 0x1b | 0x27 | 0x03; name: string; value: FsData }

// FsData: the parsed representation of a FullSerializer binary value
export type FsData =
  // Integer types
  | { kind: 'int32'; value: number }
  | { kind: 'int64'; tagByte: 0x06 | 0x1c; value: bigint }
  // 2-byte-tagged int64: tag = 07, sub = 06 (or 07); followed by 8 bytes LE int64
  | { kind: 'int64-07'; subByte: number; value: bigint }
  // Float32 value: tag 0x20 + 4 bytes LE float32 (standalone, no name)
  | { kind: 'float32'; tagByte: 0x20; value: number }
  // 2-byte null value: tag 0x2c + sub-byte (typically 0x01)
  | { kind: 'null-2c'; subByte: number }
  // 2-byte section marker within schema2-dict: 07 [subByte], no int64 data
  // Used when 07 07 appears as a block separator inside a dict (not as EndMarker)
  | { kind: 'marker-07'; subByte: number }
  // Float64 (double): tag 0x22 + 8 bytes LE double
  | { kind: 'float64'; tagByte: 0x22; value: number }

  // String types:
  //   tagByte 0x01: raw string — [0x01][uint32 len][UTF-16]   (no sub-byte)
  //   tagByte 0x1b/0x27/0x28: sub-byte string — [tag][0x01][uint32 len][UTF-16]
  | { kind: 'string'; tagByte: 0x01 | 0x1b | 0x27 | 0x28; value: string }

  // Object: 04 [optional 2f typeAnn OR 30 schemaId] [fields...] 05/07xx
  // When schemaId === 1: 0x1b keyed fields carry raw int64 values (no tag prefix)
  | {
      kind: 'object'
      typeAnn: TypeAnnotation | null
      schemaId: number | null
      fields: FsField[]
      endMarker: EndMarker
    }

  // Schema-1 dict VALUE: 30 01 00 00 00 [fields...] 05
  // Entries are encoded exactly like Object fields (same FsField format).
  // In particular, 0x1b-keyed fields carry raw int64 values (same as Object with schemaId=1).
  | { kind: 'schema1-dict'; fields: FsField[] }

  // Schema-2 block: 30 02 00 00 00 [items...] [07 05 or 05 or nothing]
  // Each item: 0x2e = absent (null), or any tagged FsData value
  // endMarker: [0x07,0x05] or [0x05] if this dict owns its EndMarker;
  //             null if terminated by an outer container's EndMarker (07 06 / 07 07)
  | { kind: 'schema2-dict'; items: Array<FsData | null>; endMarker: EndMarker | null }

  // Typed array: 2f [typeAnn] 06 [count int64] [count items] [05 or 07xx]
  | { kind: 'typed-array'; typeAnn: TypeAnnotation; items: FsData[]; endMarker: EndMarker }

  // Field entry embedded as a value (used inside schema-2 dicts)
  // Wraps an FsField so it can appear where FsData is expected
  | { kind: 'field'; data: FsField }

// Root structure: file header bytes + parsed root FsData object + optional trailing end marker
export interface WorldData {
  fileHeaderBytes: Buffer   // raw bytes 0..N (the 0x02 header, preserved verbatim)
  root: FsData
  trailingEndMarker: boolean  // true if a trailing 0x05 byte follows the root (file-level context end)
}
