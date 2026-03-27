import React, { useState, useCallback } from 'react'
import { BrowserSaveContext } from '../browserSave'
import { setStat } from '../../editor/StatEditor'
import { SoldierStats } from '../../editor/SoldierExtractor'

interface Props {
  ctx:     BrowserSaveContext
  onDirty: () => void
}

type StatKey = keyof SoldierStats

const STAT_COLS: { key: StatKey; label: string }[] = [
  { key: 'hp',  label: 'HP'  },
  { key: 'tu',  label: 'TU'  },
  { key: 'acc', label: 'ACC' },
  { key: 'str', label: 'STR' },
  { key: 'ref', label: 'REF' },
  { key: 'brv', label: 'BRV' },
]

// Local display state: entityId → stat → displayed value
type DisplayStats = Record<number, Record<StatKey, number | null>>
// Track which cells were modified
type Modified = Record<number, Record<StatKey, boolean>>

function initDisplay(ctx: BrowserSaveContext): { display: DisplayStats; modified: Modified } {
  const display: DisplayStats = {}
  const modified: Modified = {}
  for (const s of ctx.soldiers) {
    display[s.entityId]  = {} as Record<StatKey, number | null>
    modified[s.entityId] = {} as Record<StatKey, boolean>
    for (const { key } of STAT_COLS) {
      display[s.entityId][key]  = s.stats[key]?.value ?? null
      modified[s.entityId][key] = false
    }
  }
  return { display, modified }
}

export function SoldiersPage({ ctx, onDirty }: Props) {
  const [{ display, modified }, setState] = useState(() => initDisplay(ctx))

  const handleChange = useCallback(
    (entityId: number, stat: StatKey, raw: string) => {
      const val = parseInt(raw, 10)
      if (isNaN(val)) return

      // Clamp to reasonable bounds
      const clamped = Math.max(1, Math.min(999, val))

      // Mutate the parsed tree
      setStat(
        { json: ctx.json, world: ctx.world, soldiers: ctx.soldiers },
        entityId,
        stat,
        clamped
      )
      onDirty()

      setState(prev => ({
        display: {
          ...prev.display,
          [entityId]: { ...prev.display[entityId], [stat]: clamped },
        },
        modified: {
          ...prev.modified,
          [entityId]: { ...prev.modified[entityId], [stat]: true },
        },
      }))
    },
    [ctx, onDirty]
  )

  const anyModified = Object.values(modified).some(row =>
    Object.values(row).some(Boolean)
  )

  return (
    <>
      <div className="section-title">
        Soldiers
        {anyModified && <span className="dirty-badge">modified</span>}
      </div>
      <table className="soldiers-table">
        <thead>
          <tr>
            <th>Name</th>
            <th>Entity ID</th>
            {STAT_COLS.map(c => (
              <th key={c.key} className="center">{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ctx.soldiers.map(soldier => (
            <tr key={soldier.entityId}>
              <td className="soldier-name">{soldier.name}</td>
              <td style={{ color: 'var(--text-dim)', fontSize: 11 }}>{soldier.entityId}</td>
              {STAT_COLS.map(({ key }) => {
                const val = display[soldier.entityId]?.[key]
                const isModified = modified[soldier.entityId]?.[key] ?? false
                return (
                  <td key={key} className="stat-cell">
                    {val === null ? (
                      <span className="stat-null">—</span>
                    ) : (
                      <input
                        type="number"
                        className={`stat-input${isModified ? ' modified' : ''}`}
                        value={val}
                        min={1}
                        max={999}
                        onChange={e => handleChange(soldier.entityId, key, e.target.value)}
                      />
                    )}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint" style={{ marginTop: 12 }}>
        — &nbsp;= stat stored in external template, not editable in this save
      </p>
    </>
  )
}
