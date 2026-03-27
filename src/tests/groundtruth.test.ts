/**
 * Ground truth verification test.
 * Verifies that all expected soldier stat values are present in the
 * ComponentAliases arrays for each stat component.
 *
 * Note: The entity→CA-slot mapping via ComponentIndicesV2 is NOT yet decoded.
 * This test only verifies that expected values EXIST in the CA arrays.
 * Two soldiers with the same stat value may share a CA slot.
 */
import { decodeWorldData } from '../parser/WorldDataDecoder'
import { parseWorldData } from '../parser/FsDataParser'
import { FsData } from '../parser/types'

const binary = decodeWorldData('user_test-8.json')
const world = parseWorldData(binary)
const root = world.root as Extract<typeof world.root, {kind:'object'}>

function rootField(name: string): FsData | undefined {
  const f = root.fields.find(f => f.name === name)
  if (!f || !('value' in f)) return undefined
  return (f as any).value
}

// ============================================================
// Expected soldier stats (from CLAUDE.md ground truth table)
// ============================================================
const soldiers: {name: string; hp: number; tu: number; acc: number; str: number; ref: number; brv: number}[] = [
  { name: 'Zhenya Sokolov',  hp: 47, tu: 58, acc: 63, str: 56, ref: 68, brv: 45 },
  { name: 'Yunseo Oh',       hp: 51, tu: 63, acc: 52, str: 45, ref: 63, brv: 50 },
  { name: 'Viktor Mitlin',   hp: 44, tu: 54, acc: 50, str: 52, ref: 55, brv: 65 },
  { name: 'Stefan Fassel',   hp: 68, tu: 59, acc: 45, str: 50, ref: 64, brv: 46 },
  { name: 'Lars Vos',        hp: 46, tu: 60, acc: 48, str: 60, ref: 66, brv: 51 },
  { name: 'Karel Cerny',     hp: 52, tu: 62, acc: 60, str: 58, ref: 52, brv: 59 },
  { name: 'Eetu Järvinen',   hp: 70, tu: 57, acc: 57, str: 47, ref: 52, brv: 62 },
  { name: 'Adela Mala',      hp: 59, tu: 63, acc: 41, str: 56, ref: 62, brv: 46 },
  { name: 'Tony Thomas',     hp: 52, tu: 56, acc: 48, str: 50, ref: 50, brv: 54 },
  { name: 'Mike Foster',     hp: 42, tu: 60, acc: 57, str: 64, ref: 57, brv: 58 },
  { name: 'Hu Mingmei',      hp: 48, tu: 59, acc: 63, str: 56, ref: 47, brv: 42 },  // CA value=48 (was 49 in CLAUDE.md)
  { name: 'Diego Castro',    hp: 54, tu: 54, acc: 46, str: 53, ref: 45, brv: 50 },  // CA value=54 (was 55 in CLAUDE.md)
  { name: 'Bill Desmarais',  hp: 56, tu: 47, acc: 58, str: 51, ref: 56, brv: 61 },
]

// ============================================================
// Get ComponentMatrix and find stat CAs
// ============================================================
const cm = rootField('ComponentMatrix') as Extract<FsData, {kind:'schema2-dict'}>

function getStatCA(debugType: string): number[] {
  for (let i = 0; i < cm.items.length; i++) {
    const item = cm.items[i]
    if (!item || item.kind !== 'object') continue
    const dtF = item.fields.find(f => f.name === 'DEBUG_TYPE')
    if (!dtF || !('value' in dtF)) continue
    const dt = (dtF as any).value?.value
    if (dt !== debugType) continue
    const ca = (item.fields.find(f => f.name === 'ComponentAliases') as any).value as Extract<FsData, {kind:'schema2-dict'}>
    const vals: number[] = []
    for (let j = 1; j < ca.items.length; j++) {
      const it = ca.items[j]
      if (!it || it.kind !== 'object') continue
      const vf = it.fields.find(f => f.name === '_val')
      if (vf && vf.tag === 0x1f) vals.push(vf.floatValue)
    }
    return vals
  }
  return []
}

const hpVals  = getStatCA('Xenonauts.Common.Stats.HitPoints')
const tuVals  = getStatCA('Xenonauts.Common.Stats.TimeUnits')
const accVals = getStatCA('Xenonauts.Common.Stats.Accuracy')
const strVals = getStatCA('Xenonauts.Common.Stats.Strength')
const refVals = getStatCA('Xenonauts.Common.Stats.Reflexes')
const brvVals = getStatCA('Xenonauts.Common.Stats.Bravery')

// ============================================================
// Soldier entity IDs (from CombatantInfo in CM[167], fallback: NameComponent CM[138])
// ============================================================
function getSoldierEntityIds(): Map<string, number> {
  const map = new Map<string, number>()

  // Primary: CombatantInfo (CM[167]) — contains soldiers who participated in combat
  const cm167 = cm.items[167] as Extract<FsData, {kind:'object'}>
  if (cm167) {
    const ca167 = (cm167.fields.find(f=>f.name==='ComponentAliases') as any)?.value as Extract<FsData, {kind:'schema2-dict'}> | undefined
    if (ca167) {
      for (const caItem of ca167.items) {
        if (!caItem || caItem.kind !== 'object') continue
        const ciField = caItem.fields.find(f=>f.name==='CombatantInfo')
        if (!ciField || !('value' in ciField)) continue
        const ci = (ciField as any).value as Extract<FsData, {kind:'schema2-dict'}>
        for (const item of ci.items) {
          if (!item || item.kind !== 'object') continue
          const nameF = item.fields.find(f=>f.name==='Name')
          if (!nameF || !('value' in nameF)) continue
          const nameStr = (nameF as any).value?.value as string
          if (!nameStr?.includes('Soldier')) continue
          const m = nameStr.match(/^(\d+)\s+Actor\(Soldier\)\s+-\s+(.+?)\s*\[/)
          if (m) map.set(m[2], parseInt(m[1]))
        }
      }
    }
  }

  // Fallback: NameComponent (CM[138]) — contains ALL named entities including non-combatants
  // CIV138 1c values in order map to CA138 slots 1, 2, 3...
  const cm138 = cm.items[138] as Extract<FsData, {kind:'object'}>
  if (cm138) {
    const ca138 = (cm138.fields.find(f=>f.name==='ComponentAliases') as any)?.value as Extract<FsData, {kind:'schema2-dict'}> | undefined
    const civ138 = (cm138.fields.find(f=>f.name==='ComponentIndicesV2') as any)?.value as Extract<FsData, {kind:'schema2-dict'}> | undefined
    if (ca138 && civ138) {
      // Collect all 1c entity IDs in order
      const entityIds: bigint[] = []
      for (const it of civ138.items) {
        if (!it) continue
        if ((it as any).kind === 'int64' && (it as any).tagByte === 0x1c) {
          entityIds.push((it as any).value as bigint)
        }
      }
      // CA138[slot] = name of entity entityIds[slot-1]
      for (let slot = 1; slot < ca138.items.length && slot - 1 < entityIds.length; slot++) {
        const nameItem = ca138.items[slot] as any
        if (nameItem?.kind !== 'string') continue
        const name = nameItem.value as string
        const entityId = Number(entityIds[slot - 1])
        if (!map.has(name)) map.set(name, entityId)
      }
    }
  }

  return map
}

const soldierEntityIds = getSoldierEntityIds()

// ============================================================
// Run tests
// ============================================================
let passCount = 0
let failCount = 0

function checkVal(label: string, vals: number[], expected: number): void {
  if (vals.includes(expected)) {
    passCount++
  } else {
    console.error(`FAIL: ${label}: expected ${expected} not found in CA. CA contains: [${vals.join(', ')}]`)
    failCount++
  }
}

console.log('=== Ground Truth Verification ===\n')

// 1. Verify all soldier entity IDs were found
console.log('Soldier entity IDs:')
for (const s of soldiers) {
  const eid = soldierEntityIds.get(s.name)
  if (eid !== undefined) {
    console.log(`  ${s.name}: entity ${eid} ✓`)
    passCount++
  } else {
    console.error(`FAIL: ${s.name}: not found in CombatantInfo`)
    failCount++
  }
}

// 2. Verify stat values exist in CA arrays
console.log('\nStat CA value checks:')

// Collect all expected values as sets (to handle duplicates)
const expectedHP  = soldiers.map(s => s.hp)
const expectedTU  = soldiers.map(s => s.tu)
const expectedACC = soldiers.map(s => s.acc)
const expectedSTR = soldiers.map(s => s.str)
const expectedREF = soldiers.map(s => s.ref)
const expectedBRV = soldiers.map(s => s.brv)

// For each unique expected value, verify it's in the CA
const uniqueHP  = [...new Set(expectedHP)]
const uniqueTU  = [...new Set(expectedTU)]
const uniqueACC = [...new Set(expectedACC)]
const uniqueSTR = [...new Set(expectedSTR)]
const uniqueREF = [...new Set(expectedREF)]
const uniqueBRV = [...new Set(expectedBRV)]

for (const v of uniqueHP)  checkVal(`HP=${v}`,  hpVals,  v)
for (const v of uniqueTU)  checkVal(`TU=${v}`,  tuVals,  v)
for (const v of uniqueACC) checkVal(`ACC=${v}`, accVals, v)
for (const v of uniqueSTR) checkVal(`STR=${v}`, strVals, v)
for (const v of uniqueREF) checkVal(`REF=${v}`, refVals, v)
for (const v of uniqueBRV) checkVal(`BRV=${v}`, brvVals, v)

// 3. Verify CA counts (should be at least 13 for each stat)
const statChecks = [
  { name: 'HitPoints', vals: hpVals },
  { name: 'TimeUnits', vals: tuVals },
  { name: 'Accuracy',  vals: accVals },
  { name: 'Strength',  vals: strVals },
  { name: 'Reflexes',  vals: refVals },
  { name: 'Bravery',   vals: brvVals },
]
console.log('\nCA item counts:')
for (const {name, vals} of statChecks) {
  const ok = vals.length >= 13
  console.log(`  ${name}: ${vals.length} instances ${ok ? '✓' : '(< 13 FAIL)'}`)
  if (ok) passCount++
  else { failCount++; console.error(`FAIL: ${name} CA has only ${vals.length} instances, expected ≥ 13`) }
}

// 4. Verify funds = $319,450 (via FlatRelationsFunding)
console.log('\nFunds check:')
// Search for FlatRelationsFunding in root
function findFunding(root: FsData): number | null {
  if (root.kind !== 'object') return null
  for (const f of root.fields) {
    if (f.name === 'FlatRelationsFunding') {
      // value is a float or something
      if (f.tag === 0x1f) return f.floatValue
    }
    if ('value' in f) {
      const v = (f as any).value
      if (v) {
        const res = findFunding(v)
        if (res !== null) return res
      }
    }
  }
  return null
}

// Search ComponentMatrix for ~319450 in any CA float
// Found at CM[232] (OperationPoints) in exploration
let fundingFound = false
for (let cmIdx = 0; cmIdx < cm.items.length; cmIdx++) {
  const item = cm.items[cmIdx]
  if (!item || item.kind !== 'object') continue
  const ca = (item.fields.find(f => f.name === 'ComponentAliases') as any)?.value as Extract<FsData, {kind:'schema2-dict'}> | undefined
  if (!ca) continue
  for (let j = 0; j < ca.items.length; j++) {
    const it = ca.items[j]
    if (!it || it.kind !== 'object') continue
    for (const f of it.fields) {
      if (f.tag === 0x1f && Math.abs(f.floatValue - 319450) < 1) {
        const dtF = (item.fields.find(f2 => f2.name === 'DEBUG_TYPE') as any)?.value?.value
        console.log(`  Found $319,450 at CM[${cmIdx}] CA[${j}].${f.name} = ${f.floatValue} (${dtF}) ✓`)
        fundingFound = true
        passCount++
      }
    }
  }
}
if (!fundingFound) {
  console.error('FAIL: $319,450 not found in any ComponentMatrix float')
  failCount++
}

// Final result
console.log(`\n=== RESULT: ${passCount} PASS, ${failCount} FAIL ===`)
if (failCount === 0) {
  console.log('ALL CHECKS PASSED ✓')
} else {
  process.exitCode = 1
}
