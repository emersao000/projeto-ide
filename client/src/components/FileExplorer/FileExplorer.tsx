import { useState, useEffect, useRef } from 'react'
import { useIdeStore } from '../../store/ideStore'
import type { FileNode } from '../../webcontainer/fileSystem'
import { eventBus, IDE_EVENTS } from '../../core/eventBus'
import type { FileChange } from '../../types/ai'
import { ChevronRight, ChevronDown, Search, FolderOpen, Folder } from 'lucide-react'

const EXT: Record<string, [string, string]> = {
  tsx:  ['#dbeafe','#1d4ed8'], ts:   ['#dbeafe','#2563eb'],
  jsx:  ['#fef3c7','#b45309'], js:   ['#fef9c3','#a16207'],
  css:  ['#ede9fe','#6d28d9'], html: ['#fee2e2','#b91c1c'],
  json: ['#fef3c7','#92400e'], md:   ['#f3f4f6','#374151'],
  svg:  ['#fce7f3','#9d174d'], env:  ['#dcfce7','#166534'],
}

function Badge({ name }: { name: string }) {
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  const [bg, fg] = EXT[ext] ?? ['#f3f4f6','#52525c']
  const label = (EXT[ext] ? ext.toUpperCase() : ext.toUpperCase().slice(0, 4) || '?')
  return (
    <span className="inline-flex items-center h-4 px-1 rounded text-[9px] font-bold tracking-wide shrink-0"
      style={{ background: bg, color: fg }}>
      {label}
    </span>
  )
}

function Node({ node, depth = 0, onSelect, activeFile, newFiles }: {
  node: FileNode; depth?: number; onSelect: (p: string) => void
  activeFile: string | null; newFiles: Set<string>
}) {
  const [open, setOpen] = useState(depth < 2)
  const isActive = activeFile === node.path
  const isNew = newFiles.has(node.path)
  const pl = `${12 + depth * 14}px`

  if (node.type === 'directory') return (
    <div>
      <button onClick={() => setOpen(v => !v)}
        className="w-full flex items-center gap-1.5 py-1 rounded-md hover:bg-hover transition-colors text-ink-2 text-[12px] font-medium"
        style={{ paddingLeft: pl, paddingRight: 8 }}>
        {open
          ? <><ChevronDown size={12} className="text-ink-4 shrink-0" /><FolderOpen size={13} className="text-accent shrink-0" /></>
          : <><ChevronRight size={12} className="text-ink-4 shrink-0" /><Folder size={13} className="text-accent shrink-0" /></>}
        <span className="truncate text-ink">{node.name}</span>
      </button>
      {open && node.children?.map(c => (
        <Node key={c.path} node={c} depth={depth + 1}
          onSelect={onSelect} activeFile={activeFile} newFiles={newFiles} />
      ))}
    </div>
  )

  return (
    <button onClick={() => onSelect(node.path)}
      className={`w-full flex items-center gap-2 py-1 rounded-md transition-colors text-[12px] ${
        isActive ? 'bg-accent-bg text-accent font-medium'
        : isNew ? 'bg-emerald-50 text-emerald-700'
        : 'text-ink-2 hover:bg-hover hover:text-ink'
      }`}
      style={{ paddingLeft: `${12 + depth * 14 + 17}px`, paddingRight: 8 }}>
      <Badge name={node.name} />
      <span className="flex-1 truncate text-left">{node.name}</span>
      {isActive && <span className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" />}
      {isNew && !isActive && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />}
    </button>
  )
}

export function FileExplorer() {
  const { fileTree, activeFile, setActiveFile, projectName, files } = useIdeStore()
  const [newFiles, setNewFiles] = useState<Set<string>>(new Set())
  const [showSearch, setShowSearch] = useState(false)
  const [q, setQ] = useState('')
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())

  const results = (() => {
    if (!showSearch || q.trim().length < 2) return []
    const needle = q.toLowerCase()
    const out: { path: string; line: number; preview: string }[] = []
    for (const [path, content] of Object.entries(files || {})) {
      if (!content) continue
      const lines = content.split('\n')
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].toLowerCase().includes(needle)) {
          out.push({ path, line: i + 1, preview: lines[i].trim().slice(0, 100) })
          if (out.length >= 50) return out
        }
      }
    }
    return out
  })()

  useEffect(() => {
    return eventBus.on<FileChange>(IDE_EVENTS.AI_FILE_CHANGE, change => {
      if (change.type === 'create') {
        setNewFiles(prev => new Set([...prev, change.path]))
        const t = setTimeout(() => {
          setNewFiles(prev => { const s = new Set(prev); s.delete(change.path); return s })
        }, 4000)
        timers.current.set(change.path, t)
      }
    })
  }, [])

  return (
    <div className="h-full flex flex-col bg-panel">
      {/* Header */}
      <div className="flex items-center h-9 px-3 gap-2 border-b border-line shrink-0">
        <span className="flex-1 text-[11px] font-semibold text-ink-3 uppercase tracking-widest truncate">
          {projectName || 'Arquivos'}
        </span>
        {newFiles.size > 0 && (
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
            +{newFiles.size}
          </span>
        )}
        <button onClick={() => setShowSearch(v => !v)}
          className={`w-6 h-6 flex items-center justify-center rounded-md transition-colors ${
            showSearch ? 'bg-accent-bg text-accent' : 'text-ink-3 hover:bg-hover hover:text-ink-2'
          }`}>
          <Search size={13} />
        </button>
      </div>

      {/* Search */}
      {showSearch && (
        <div className="px-2 py-2 border-b border-line shrink-0">
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar no projeto…"
            autoFocus
            className="w-full px-2.5 py-1.5 rounded-md border border-line bg-surface text-[12px] text-ink outline-none focus:border-accent transition-colors"
          />
          {q.trim().length >= 2 && (
            <div className="mt-2 max-h-40 overflow-y-auto space-y-0.5">
              {results.length === 0
                ? <p className="text-[11px] text-ink-3 px-1">Nada encontrado</p>
                : results.map((r, i) => (
                  <button key={i} onClick={() => { setActiveFile(r.path); eventBus.emit(IDE_EVENTS.OPEN_FILE_AT, { path: r.path, line: r.line }) }}
                    className="w-full text-left px-2 py-1 rounded hover:bg-hover text-[11px] transition-colors">
                    <div className="flex justify-between gap-2">
                      <span className="text-ink truncate font-medium">{r.path}</span>
                      <span className="text-ink-3 shrink-0">:{r.line}</span>
                    </div>
                    <div className="text-ink-3 truncate">{r.preview}</div>
                  </button>
                ))
              }
            </div>
          )}
        </div>
      )}

      {/* Tree */}
      <div className="flex-1 overflow-y-auto py-1 px-1">
        {fileTree.length === 0
          ? <p className="text-center text-[12px] text-ink-3 py-8">Nenhum arquivo ainda</p>
          : fileTree.map(n => (
            <Node key={n.path} node={n} onSelect={setActiveFile} activeFile={activeFile} newFiles={newFiles} />
          ))
        }
      </div>
    </div>
  )
}
