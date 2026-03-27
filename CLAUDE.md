# Xenonauts 2 Save Editor — Fejlesztési Dokumentáció

## Projekt célja

Egy nyílt forrású, böngészőben futó **save editor** a Xenonauts 2 játékhoz, amely lehetővé teszi:
- Katona statisztikák szerkesztését (HP, TU, Pontosság, Erő, Reflexek, Bátorság)
- Katona felszerelés (inventory) szerkesztését — fegyver, páncél, eszközök
- Pénzeszközök módosítását
- Bázis raktárkészletek szerkesztését (tárgyak mennyisége, típusa)
- Kutatási állapot szerkesztését
- Bázis épületek kezelését
- Nehézségi fok módosítását

**Stack:** TypeScript + Node.js (parser/serializer) + React (UI) + GitHub Pages (publikálás)

---

## AZONNALI TEENDŐK (új kontextus indításakor)

1. Olvasd el ezt a teljes CLAUDE.md-t
2. Olvasd be a referencia save fájlt: `c:/AI_Project/Xenonauts-2/user_test-8.json`
3. **Első feladat: round-trip teszt megírása**
   - Dekódold a worldData-t (base64 → gzip → bináris)
   - Parsold a binárist FsData fává
   - Serializáld vissza binárisba
   - Byte-compare az eredetivel → 100% egyezés szükséges
4. Csak ha a round-trip 100%-os, folytasd a 2. fázissal

---

## Save fájl részletek

### Elérési út és kódolás

```
c:/AI_Project/Xenonauts-2/user_test-8.json
```

- **Kódolás:** UTF-8 **BOM-mal** (fájl első 3 byte-ja: `EF BB BF`)
- **Olvasáskor kötelező** a BOM levágása: `.replace(/^\uFEFF/, '')`
- **Méret:** ~460 KB
- **worldData tömörített méret:** ~305 KB (base64 dekód után)
- **worldData kitömörített méret:** ~9 MB

### Külső réteg: JSON wrapper

```json
{
  "version": "0.1.0",
  "asset": {
    "name": "Test",
    "group": [
      { "value": "Soldier",            "$type": "...DifficultyInformationSegment" },
      { "value": "02:46:02.9160000",   "$type": "...PlayTimeInformationSegment" },
      { "value": "2020-01-19T...",     "$type": "...GeoscapeDateTimeSegment" },
      { "value": "2026-03-26T...",     "$type": "...SystemDateTimeSegment" },
      { "value": "Blackthorn",         "$type": "...CampaignNameInformationSegment" }
    ],
    "version": "6.30.1",
    "screenshot": "<base64 PNG>",
    "worldData": "<base64+gzip bináris>"
  }
}
```

**Közvetlen JSON szerkesztés (nincs szükség bináris parserre):**
- `asset.group[0].value` → nehézségi fok: `"Soldier"` | `"Captain"` | `"Colonel"` | `"Legend"`
- `asset.group[4].value` → kampány neve (pl. `"Blackthorn"`)

### Decode/Encode pipeline

```typescript
import * as zlib from 'zlib'
import * as fs from 'fs'

// === OLVASÁS ===
const raw = fs.readFileSync('user_test-8.json', 'utf8').replace(/^\uFEFF/, '')
const json = JSON.parse(raw)
const compressed = Buffer.from(json.asset.worldData, 'base64')
const binary = zlib.gunzipSync(compressed)   // → ~9MB Buffer

// === VISSZAÍRÁS ===
const newBinary = serialize(modifiedData)    // saját serializer
const newCompressed = zlib.gzipSync(newBinary, { level: 6 })
json.asset.worldData = newCompressed.toString('base64')
fs.writeFileSync('save_modified.json', JSON.stringify(json), 'utf8')
// Megjegyzés: a játék BOM nélkül is betölti, de ha kell: '\uFEFF' + JSON.stringify(...)
```

---

## Bináris formátum specifikáció

### Háttér

A belső bináris formátum a **FullSerializer** Unity-s könyvtár bináris sorosítási módja:
- Forrás: https://github.com/jacobdufault/fullserializer
- A `BinaryReader` / `BinaryWriter` osztályok definiálják a típustagokat
- Az **Artitas ECS framework** adja hozzá az entitáskezelési réteget

A formátum lényege: minden értéknek van egy **típustag** byte-ja (vagy két byte-ja), amit az adat követ. A stringek **UTF-16 LE** kódolással tárolódnak, 4 byte-os hossz-előtaggal.

### Típustagok — teljes azonosított lista

| Tag (hex) | Név | Adat formátuma | Megjegyzés |
|-----------|-----|----------------|------------|
| `01` | ScalarInt | 4 byte LE int32 | enum/int értékeknél |
| `02` | UTF16String (file header) | `[4B hossz][UTF-16]` | csak a fájl legelején |
| `03 01` | IntKey + StringName | `[4B hossz][UTF-16]` | integer típusú kulcs névvel |
| `04` | ObjectStart | — | dict/object nyitó |
| `05` | EndMarker | — | dict/object/lista záró |
| `06` | Int64 | 8 byte LE int64 | entitás ID-k, index értékek |
| `07 05` | EndMarker variáns A | — | |
| `07 06` | EndMarker variáns B | — | |
| `07 07` | EndMarker variáns C | — | |
| `1b 01` | StringKey\_A | `[4B hossz][UTF-16]` | string kulcs, variáns A |
| `1c` | Int64 variáns | 8 byte LE int64 | ComponentIndicesV2-ben |
| `1f 01` | Float32Field | `[4B névhossz][UTF-16 név][4B float32]` | stat értékek (_val, _min, _max) |
| `27 01` | StringKey\_B | `[4B hossz][UTF-16]` | string kulcs, variáns B ($type, $id, stb.) |
| `28 01` | StringValue | `[4B hossz][UTF-16]` | string érték (eseménynapló, nevek) |
| `2b 01` | BoolField | `[4B névhossz][UTF-16 név][1B: 00/01]` | boolean mezők |
| `2d 01` | NullField | `[4B névhossz][UTF-16 név]` | null / hiányzó érték |
| `30 01 00 00 00` | Dict1 | — | 1 bejegyzéses dict nyitó |
| `30 02 00 00 00` | DictN | — | N bejegyzéses dict típusjelző |

**⚠ Ismeretlen típustag kezelése:**
```typescript
default:
  throw new Error(`Ismeretlen típustag: 0x${tag.toString(16)} pozíció: ${reader.pos}`)
```
Ne próbáld kitalálni — dobj hibát és naplózd a pozíciót!

### String kódolás — részletes

```
[4 byte LE uint32: karakterek száma] [N × 2 byte UTF-16 LE karakter]
```

Példák:
```
"Bravery" (7 kar):  07 00 00 00  42 00 72 00 61 00 76 00 65 00 72 00 79 00
"_val"    (4 kar):  04 00 00 00  5f 00 76 00 61 00 6c 00
"$type"   (5 kar):  05 00 00 00  24 00 74 00 79 00 70 00 65 00
```

### Float32 kódolás — referencia értékek

```
IEEE 754 little-endian:
  0.0  →  00 00 00 00
 42.0  →  00 00 28 42
 45.0  →  00 00 34 42
 47.0  →  00 00 3C 42
 58.0  →  00 00 68 42
 65.0  →  00 00 82 42
100.0  →  00 00 C8 42
```

### Stat komponens struktúra — részletes

Minden katona-statisztika komponens (HP, TU, Pontosság, stb.) **packed tömbben** tárolódik.
Egy-egy komponens bejegyzés felépítése:

```
04                                              ← ObjectStart
  30 01 00 00 00                                ← Dict1 nyitó
  1f 01  04 00 00 00  5f 00 6d 00 69 00 6e 00  [4B float32]  ← "_min" mező értéke (általában 0.0)
  1f 01  04 00 00 00  5f 00 76 00 61 00 6c 00  [4B float32]  ← "_val" mező = SZERKESZTHETŐ ÉRTÉK
  1f 01  04 00 00 00  5f 00 6d 00 61 00 78 00  [4B float32]  ← "_max" mező (általában 100.0)
05                                              ← EndMarker
```

A `_val` utáni **4 byte** az amit szerkeszteni kell.

**Bináris keresési minta a `_val` mezőhöz:**
```
1f 01 04 00 00 00 5f 00 76 00 61 00 6c 00
```
Ez után jön közvetlenül a 4 byte float32 érték.

### DEBUG_TYPE mező

A packed tömb végén azonosítja melyik stat típushoz tartoznak az értékek:
```
27 01  0a 00 00 00  44 00 45 00 42 00 55 00 47 00 5f 00 54 00 59 00 50 00 45 00
       ← 10 kar →  ← "DEBUG_TYPE" UTF-16 LE →
01  [hossz: 4B]  [UTF-16 típusnév]
```
Például: `"Xenonauts.Common.Stats.Bravery"` (30 karakter → `1e 00 00 00`)

### $ref mechanizmus (back-referenciák)

A FullSerializer körkörösen hivatkozott objektumok helyett `$ref` + `$id` párost használ.

**Hivatkozott objektum** (csak egyszer tárolódik, `$id`-vel jelölve):
```
27 01  03 00 00 00  $id   01  [hossz]  "1662"
```

**Back-referencia** (máshol hivatkozás ugyanerre):
```
27 01  04 00 00 00  $ref  01  [hossz]  "1662"
```

**⚠ Kritikus a round-triphoz:** A parsernél nyilván kell tartani az összes `$id`-t és a `$ref`-eknél visszakeresni az eredeti objektumot. Serializáláskor az első előfordulásnál `$id`, a többinél `$ref`.

Példa a fájlban (pozíció ~9039215):
```
27 01  04 00 00 00  $ref  01  06 00 00 00  -11120
```

---

## ECS architektúra (Artitas framework)

### Root dictionary struktúra

A bináris fájl gyökere egy `Dictionary<string, fsData>`, két fő kulccsal:

```
"ComponentIDs"  →  Integer ID → Komponenstípus string mapping
"Entities"      →  List<fsData>, 2012 entitás
```

### Ismert bináris pozíciók (user_test-8.json alapján)

| Szekció | Hozzávetőleges pozíció |
|---------|------------------------|
| Fájl eleje / típustag regiszter | 0 – 25 000 byte |
| `"Entities"` kulcs | ~25 928 byte |
| Entities lista kezdete | ~26 152 byte |
| `ComponentMatrix` | ~1 109 714 byte |
| Katona stat packed tömbök | ~1 733 000 – 2 836 000 byte |
| Finanszírozás értékek | ~1 728 024 byte |
| Bravery `_val` értékek | ~2 835 749 – 2 836 005 byte |
| Eseménynapló (Hungarian strings) | ~1 947 000 – 1 955 000 byte |

### ComponentIDs szekció (0 – 25 000 byte)

A típusregiszter: integer ID-k → C# típusnevekre képeznek le.
```
[komponens ID: 28 01 + int]  →  [típusnév: UTF-16 string]
```
Formátum a fájlban:
```
28 01  [hossz]  [típusnév UTF-16]   ← pl. "Xenonauts.Common.Stats.Bravery"
```
Az ID-k folyamatosan növekvők. A ComponentMatrix ezekre az ID-kre hivatkozik.

### Entities szekció (~25 928 byte-tól)

2012 entitás, mindegyik:
```json
{
  "$content": { ...komponens adatok... },
  "$type": "Artitas.GlobalEntity",
  "$id": "1662"
}
```
Az entitások listája `06 DC 07 00 00 00 00 00 00` típusjelzővel kezdődik (2012 = 0x07DC).

### ComponentMatrix (~1 109 714 byte)

Az összes entitás komponensadatát tárolja packed tömbökben:

```
ComponentMatrix
├── ComponentIndicesV2    ← melyik entitásnak hány. indexű komponense van
└── ComponentAliases      ← stat névaliasok (pl. "Accuracy" → komponens ID)
    [packed float32 tömbök stat típusonként]
```

### ComponentIndicesV2 navigáció

Az ECS-ben egy entitás stat értékét így találod meg:

```
1. ComponentIndicesV2-ből: entity_id → component_array_index
   Formátum: 06 [entity_id: int64]  06 [count: int64]  1c [idx: int64] ...

2. A megfelelő packed float32 tömbben az [index]-edik _val bejegyzés

3. DEBUG_TYPE alapján azonosítod melyik stat típus (Bravery, HitPoints, stb.)
```

---

## Ismert komponenstípusok

### Katona statisztika komponensek
```
Xenonauts.Common.Stats.HitPoints          → HP
Xenonauts.Common.Stats.TimeUnits          → TU
Xenonauts.Common.Stats.Accuracy           → PONT
Xenonauts.Common.Stats.Strength           → ERŐ
Xenonauts.Common.Stats.Reflexes           → REF
Xenonauts.Common.Stats.Bravery            → BÁT
Xenonauts.Common.Stats.PsionicStrength
Xenonauts.Common.Stats.Stun
Xenonauts.Common.Stats.Weight
Xenonauts.Common.Stats.Rank
```

### Inventory / felszerelés komponensek
```
Xenonauts.Common.Components.Item.CombatantSlots    — katona felszerelés slot-ok
Xenonauts.Common.Components.Item.InventorySlot     — egy slot tartalma
Strategy.Components.Item.AssignedActorsLink        — katona ↔ felszerelés link
Strategy.Components.Item.AssignedLoadoutProfileLink
Strategy.Components.Item.InventoryTemplateComponent
Strategy.Components.Item.InventorySnapshotRequestComponent
Strategy.Components.Item.CheckBaseStoresCapacityRequestComponent
Strategy.Components.Item.LoadoutProfileGroup
```

**Slot típusok** (SlotType mező értékei):
```
Primary    — elsődleges fegyver
Secondary  — másodlagos fegyver
Armour     — páncél
Belt       — öv (kis tárgyak)
Backpack   — hátizsák
Cargo      — rakodó
```

### Raktár komponensek
```
Strategy.Components.MaxStackSizeComponent
Common.Components.IndexComponent
```

### Stratégiai komponensek
```
Strategy.Components.KeyedCounterComponent
Strategy.Components.Xenonaut.StrategyCombatantMetaComponent
Strategy.Components.Ranges.CommandPoints
Strategy.Components.Ranges.GeoscapeAgents
Strategy.Components.Ranges.SignalUplinkCapacity
Xenonauts.Strategy.Components.FlatRelationsFunding
```

### Artitas alap komponensek
```
Artitas.Components.IntComponent
Artitas.Components.FloatComponent
Artitas.Components.BoolComponent
Artitas.Components.DateTimeComponent
Artitas.Components.TimeSpanComponent
```

---

## Ground truth verifikációs adatok

### Katonák (24. nap állapota) — `user_test-8.json`

| Név | HP | TU | PONT | ERŐ | REF | BÁT | Osztály | Állapot |
|-----|----|----|------|-----|-----|-----|---------|---------|
| Zhenya Sokolov | 47 | 58 | 63 | 56 | 68 | 45 | Shield | Légi |
| Yunseo Oh | 51 | 63 | 52 | 45 | 63 | 50 | Rifleman | Légi |
| Viktor Mitlin | 44 | 54 | 50 | 52 | 55 | 65 | Rifleman | Légi |
| Stefan Fassel | 68 | 59 | 45 | 50 | 64 | 46 | Shield | Légi |
| Lars Vos | 46 | 60 | 48 | 60 | 66 | 51 | Heavy | Légi |
| Karel Cerny | 52 | 62 | 60 | 58 | 52 | 59 | Sniper | Légi |
| Eetu Järvinen | 70 | 57 | 57 | 47 | 52 | 62 | Rifleman | Légi |
| Adela Mala | 59 | 63 | 41 | 56 | 62 | 46 | Shield | Légi |
| Tony Thomas | 52 | 56 | 48 | 50 | 50 | 54 | Rifleman | Sebesült (50%) |
| Mike Foster | 42 | 60 | 57 | 64 | 57 | 58 | Heavy | Sebesült (79%) |
| Hu Mingmei | 48 | 59 | 63 | 56 | 47 | 42 | Sniper | Sebesült (98%) |
| Diego Castro | 54 | 54 | 46 | 53 | 45 | 50 | Assault | Sebesült (66%) |
| Bill Desmarais | 56 | 47 | 58 | 51 | 56 | 61 | Assault | Sebesült (63%) |

### Gazdaság
- **Pénzeszközök:** $319,450
- **Élőkörzet kapacitás:** 30 / 56
- **Kiképzési kapacitás:** 13 / 0

### Ismert bináris minták verifikációhoz

**`_val` mező keresési minta (hex):**
```
1f 01 04 00 00 00 5f 00 76 00 61 00 6c 00
```
Előfordulások száma a fájlban: ~1238 db

**Bravery packed tömb pozíciója:** ~2 835 749 – 2 836 005 byte
Értékek sorban (float32): `42.0, 66.0, 41.0, 56.0, 58.0`

**Finanszírozás értékek pozíciója:** ~1 728 024 byte
Értékek: `128 750.0, 178 750.0, 238 750.0` (FlatRelationsFunding)

**Stat értékek sűrű területe:** ~1 733 000 – 1 734 300 byte
(Integer-szerű float értékek: 43, 65, 47, 50, 52, 40, 35, 37, 42, 56, 41, ...)

---

## Fejlesztési terv

### Fázis 1: Parser (TypeScript)

**Cél:** A bináris worldData teljes parse-olása JavaScript objektumfává.

```typescript
// Alap típusok
type FsData =
  | { kind: 'null' }
  | { kind: 'bool';    value: boolean }
  | { kind: 'int32';   value: number }
  | { kind: 'int64';   value: bigint }
  | { kind: 'float32'; value: number }
  | { kind: 'string';  value: string }
  | { kind: 'object';  fields: Map<string, FsData> }
  | { kind: 'array';   items: FsData[] }
  | { kind: 'ref';     id: string }

// Parser belépési pont
function parseWorldData(buffer: Buffer): FsData

// Serializer belépési pont
function serializeWorldData(data: FsData): Buffer
```

**Parsing algoritmus vázlat:**
```typescript
function parseValue(reader: BinaryReader, refTable: Map<string, FsData>): FsData {
  const tag = reader.readUInt8()
  switch (tag) {
    case 0x04: return parseObject(reader, refTable)     // ObjectStart
    case 0x05: return { kind: 'null' }                  // EndMarker
    case 0x06: return { kind: 'int64', value: reader.readInt64LE() }
    case 0x1c: return { kind: 'int64', value: reader.readInt64LE() }
    case 0x1f: {
      const next = reader.readUInt8()                   // mindig 0x01
      const nameLen = reader.readUInt32LE()
      const name = reader.readUTF16LE(nameLen)
      const value = reader.readFloatLE()
      return { kind: 'float32', fieldName: name, value }
    }
    case 0x28: {
      const next = reader.readUInt8()                   // mindig 0x01
      const len = reader.readUInt32LE()
      return { kind: 'string', value: reader.readUTF16LE(len) }
    }
    // ... többi tag
    default:
      throw new Error(`Ismeretlen tag: 0x${tag.toString(16)} @ offset ${reader.pos}`)
  }
}
```

**Round-trip teszt (KÖTELEZŐ az első lépésként):**
```typescript
const binary = decodeWorldData(json)
const parsed = parseWorldData(binary)
const reserialized = serializeWorldData(parsed)
console.assert(binary.equals(reserialized), 'Round-trip FAILED!')
// Ha ez átmegy → biztonságos a szerkesztés
```

### Fázis 2: Serializer (TypeScript)

**Cél:** Módosított FsData fa → bináris → gzip → base64.
**Kritikus:** Csak ha a round-trip teszt 100%-os!

### Fázis 3: Szerkesztő logika

```typescript
interface EditableSoldier {
  name: string
  entityId: string
  stats: {
    hp:        EditableFloat
    tu:        EditableFloat
    accuracy:  EditableFloat
    strength:  EditableFloat
    reflexes:  EditableFloat
    bravery:   EditableFloat
  }
  inventory: {
    primary:   InventorySlot | null
    secondary: InventorySlot | null
    armour:    InventorySlot | null
    belt:      InventorySlot[]
    backpack:  InventorySlot[]
  }
}

interface EditableFloat {
  value: number
  path: string[]   // az FsData fában a mező elérési útja
}

interface InventorySlot {
  itemId: string
  itemName: string
  quantity: number
  entityId: string
}

interface StoreItem {
  itemId: string
  itemName: string
  quantity: number
  entityId: string
}

function extractSoldiers(worldData: FsData): EditableSoldier[]
function extractFunds(worldData: FsData): EditableFloat
function extractStores(worldData: FsData): StoreItem[]
```

### Fázis 4: React UI

**Oldalak:**
1. **Feltöltés** — drag & drop save fájl
2. **Katonák** — táblázat, inline statisztika szerkesztés
3. **Katona inventory** — felszerelés szerkesztése slot-onként
4. **Raktár** — bázis készletek, mennyiségek szerkesztése
5. **Gazdaság** — pénz, finanszírozás
6. **Kutatás** — projektek listája, státusz toggle
7. **Letöltés** — módosított save mentése

**Design:** Xenonauts UI stílusát idéző (sötét téma, katonai esztétika)

### Fázis 5: Publikálás

- GitHub repository (nyílt forrás, MIT licensz)
- GitHub Pages (statikus web app, szerver nélkül)
- README magyarul + angolul

---

## Biztonsági szabályok

1. **Soha ne módosítsuk az eredeti fájlt** — mindig új fájlba menteni (`save_modified.json`)
2. **Round-trip validáció** kötelező — ha nem 100%, ne engedj szerkesztést
3. **Értékhatár ellenőrzés** UI szinten: stat 0–100, HP 1–999
4. **Backup figyelmeztetés** a UI-ban mentés előtt
5. **Verzióellenőrzés**: `asset.version` mező olvasása — ha nem `"6.30.1"`, figyelmeztetés

---

## Fájl- és könyvtárstruktúra (tervezett)

```
xenonauts2-save-editor/
├── src/
│   ├── parser/
│   │   ├── BinaryReader.ts        — alap bináris olvasó (readUInt8, readUTF16LE, stb.)
│   │   ├── FsDataParser.ts        — FullSerializer bináris parser
│   │   ├── FsDataSerializer.ts    — FullSerializer bináris serializer
│   │   ├── WorldDataDecoder.ts    — base64+gzip kezelés
│   │   └── types.ts               — FsData és egyéb TypeScript típusok
│   ├── editor/
│   │   ├── SoldierExtractor.ts    — katona stat adatok kiemelése
│   │   ├── InventoryExtractor.ts  — katona felszerelés kiemelése
│   │   ├── StoresExtractor.ts     — bázis raktárkészlet kiemelése
│   │   ├── EconomyExtractor.ts    — pénz és finanszírozás
│   │   ├── ResearchExtractor.ts   — kutatás állapot
│   │   └── SaveEditor.ts          — fő szerkesztő logika
│   ├── ui/
│   │   ├── App.tsx
│   │   ├── pages/
│   │   │   ├── UploadPage.tsx
│   │   │   ├── SoldiersPage.tsx
│   │   │   ├── InventoryPage.tsx
│   │   │   ├── StoresPage.tsx
│   │   │   ├── EconomyPage.tsx
│   │   │   └── ResearchPage.tsx
│   │   └── components/
│   └── tests/
│       ├── roundtrip.test.ts      — LEGFONTOSABB: byte-compare teszt
│       └── groundtruth.test.ts    — katonák és pénz verifikáció
├── public/
├── test-saves/
│   └── user_test-8.json           — referencia mentett állás
├── CLAUDE.md                      — ez a fájl
├── package.json
└── README.md
```

---

## Fejlesztési sorrend és prioritások

1. **ELŐSZÖR:** Round-trip teszt — amíg ez nem 100%, semmi mást nem érdemes csinálni
2. **AZTÁN:** Ground truth verifikáció — katona statokat és pénzt parsold ki, hasonlítsd a táblázathoz
3. **MAJD:** Pénz és gazdasági adatok szerkesztése
4. **MAJD:** Katona stat szerkesztés
5. **MAJD:** Katona inventory (felszerelés slot-ok)
6. **MAJD:** Bázis raktárkészletek
7. **VÉGÜL:** React UI, kutatás, bázis épületek, publikálás

---

## Ismert kockázatok

| Kockázat | Valószínűség | Kezelés |
|----------|-------------|---------|
| Ismeretlen típustag a 9MB-os fájlban | Közepes | Parser dob hibát + naplózza a pozíciót |
| $ref / $id körkörösen hivatkozott adat | Közepes | RefTable nyilvántartása parse + serialize során |
| Round-trip nem 100%-os | Alacsony | In-place patching fallback (csak _val byte-okat cseréljük) |
| Játék update megváltoztatja a formátumot | Alacsony | `asset.version` ellenőrzés, figyelmeztetés |
| Entitás–stat mapping hibás | Közepes | Ground truth verifikáció a 13 katonán |
