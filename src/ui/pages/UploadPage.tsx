import React, { useState, useCallback, useRef, DragEvent } from 'react'

interface Props {
  onLoad: (file: File) => Promise<void>
  error:  string | null
}

export function UploadPage({ onLoad, error }: Props) {
  const [dragOver, setDragOver]   = useState(false)
  const [loading,  setLoading]    = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const handleFile = useCallback(async (file: File) => {
    if (!file.name.endsWith('.json')) return
    setLoading(true)
    try {
      await onLoad(file)
    } finally {
      setLoading(false)
    }
  }, [onLoad])

  const onDrop = useCallback((e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setDragOver(false)
    const file = e.dataTransfer.files[0]
    if (file) handleFile(file)
  }, [handleFile])

  const onDragOver = useCallback((e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setDragOver(true)
  }, [])

  const onDragLeave = useCallback(() => setDragOver(false), [])

  const onInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) handleFile(file)
  }, [handleFile])

  return (
    <div className="upload-center">
      <div
        className={`drop-zone${dragOver ? ' drag-over' : ''}`}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onClick={() => inputRef.current?.click()}
      >
        <div className="drop-icon">📁</div>
        <div className="drop-title">
          {loading ? 'Parsing…' : 'Drop save file here'}
        </div>
        <div className="drop-sub">
          or click to browse &nbsp;·&nbsp; .json format
        </div>
        <button
          className="btn btn-primary"
          onClick={e => { e.stopPropagation(); inputRef.current?.click() }}
          disabled={loading}
        >
          {loading ? 'Loading…' : 'Open save file'}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".json"
          style={{ display: 'none' }}
          onChange={onInputChange}
        />
      </div>

      {error && <div className="error-box">Error: {error}</div>}
    </div>
  )
}
