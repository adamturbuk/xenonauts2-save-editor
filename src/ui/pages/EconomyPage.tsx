import React, { useState, useCallback } from 'react'
import { BrowserSaveContext } from '../browserSave'
import { setEconomyValue } from '../../editor/EconomyExtractor'

interface Props {
  ctx:     BrowserSaveContext
  onDirty: () => void
}

export function EconomyPage({ ctx, onDirty }: Props) {
  const [funds,   setFunds]   = useState(ctx.economy.funds.value)
  const [nations, setNations] = useState(ctx.economy.nationFunding.map(n => n.value))
  const [fundsModified,   setFundsModified]   = useState(false)
  const [nationsModified, setNationsModified] = useState<boolean[]>(
    ctx.economy.nationFunding.map(() => false)
  )

  const handleFundsChange = useCallback((raw: string) => {
    const val = parseInt(raw, 10)
    if (isNaN(val)) return
    const clamped = Math.max(0, val)
    setEconomyValue(ctx.world as any, ctx.economy.funds, clamped)
    setFunds(clamped)
    setFundsModified(true)
    onDirty()
  }, [ctx, onDirty])

  const handleNationChange = useCallback((idx: number, raw: string) => {
    const val = parseInt(raw, 10)
    if (isNaN(val)) return
    const clamped = Math.max(0, val)
    setEconomyValue(ctx.world as any, ctx.economy.nationFunding[idx], clamped)
    setNations(prev => {
      const next = [...prev]
      next[idx] = clamped
      return next
    })
    setNationsModified(prev => {
      const next = [...prev]
      next[idx] = true
      return next
    })
    onDirty()
  }, [ctx, onDirty])

  return (
    <>
      <div className="section-title">Economy</div>
      <div className="economy-grid">

        <div className="econ-panel">
          <div className="econ-label">Current Funds (Operation Points)</div>
          <input
            type="number"
            className={`econ-input${fundsModified ? ' modified' : ''}`}
            value={funds}
            min={0}
            step={1000}
            onChange={e => handleFundsChange(e.target.value)}
          />
          <p className="hint">Spendable currency in the strategy layer</p>
        </div>

        <div className="econ-panel">
          <div className="econ-label">Nation Monthly Funding (FlatRelationsFunding)</div>
          {ctx.economy.nationFunding.map((_, idx) => (
            <div key={idx} className="nation-row">
              <span className="nation-idx">Nation {idx + 1}</span>
              <input
                type="number"
                className={`nation-input${nationsModified[idx] ? ' modified' : ''}`}
                value={nations[idx] ?? 0}
                min={0}
                step={250}
                onChange={e => handleNationChange(idx, e.target.value)}
              />
            </div>
          ))}
          <p className="hint">Per-nation monthly income contribution</p>
        </div>

      </div>
    </>
  )
}
