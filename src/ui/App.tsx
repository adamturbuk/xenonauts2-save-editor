import React, { useState, useCallback } from 'react'
import { BrowserSaveContext, loadSaveFile, downloadSave, downloadLog } from './browserSave'
import { UploadPage }   from './pages/UploadPage'
import { SoldiersPage } from './pages/SoldiersPage'
import { EconomyPage }  from './pages/EconomyPage'

type Page = 'soldiers' | 'economy'

export default function App() {
  const [ctx,   setCtx]   = useState<BrowserSaveContext | null>(null)
  const [page,  setPage]  = useState<Page>('soldiers')
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleFileLoad = useCallback(async (file: File) => {
    setError(null)
    try {
      const loaded = await loadSaveFile(file)
      setCtx(loaded)
      setPage('soldiers')
      setDirty(false)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [])

  const handleDirty = useCallback(() => setDirty(true), [])

  const handleDownload = useCallback(() => {
    if (!ctx) return
    downloadSave(ctx)
    setDirty(false)
  }, [ctx])

  const handleDownloadLog = useCallback(() => {
    if (!ctx) return
    downloadLog(ctx)
  }, [ctx])

  const handleNewFile = useCallback(() => {
    setCtx(null)
    setDirty(false)
    setError(null)
  }, [])

  if (!ctx) {
    return <UploadPage onLoad={handleFileLoad} error={error} />
  }

  return (
    <>
      <header className="app-header">
        <h1>X2 Save Editor</h1>
        <nav className="nav">
          <button
            className={`nav-btn${page === 'soldiers' ? ' active' : ''}`}
            onClick={() => setPage('soldiers')}
          >Soldiers</button>
          <button
            className={`nav-btn${page === 'economy' ? ' active' : ''}`}
            onClick={() => setPage('economy')}
          >Economy</button>
        </nav>
        <span className="filename">{ctx.filename}</span>
        <div className="header-actions">
          <button className="btn btn-secondary" onClick={handleNewFile}>Open other</button>
          <button className="btn btn-secondary" onClick={handleDownloadLog} title="Download entity extraction log">Log</button>
          <button
            className="btn btn-primary"
            onClick={handleDownload}
          >
            {dirty ? '⬇ Download *' : '⬇ Download'}
          </button>
        </div>
      </header>

      <main className="page">
        {page === 'soldiers' && (
          <SoldiersPage ctx={ctx} onDirty={handleDirty} />
        )}
        {page === 'economy' && (
          <EconomyPage ctx={ctx} onDirty={handleDirty} />
        )}
      </main>
    </>
  )
}
