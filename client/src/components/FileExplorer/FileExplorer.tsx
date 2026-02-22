import { useState, useEffect, useRef } from 'react'
import { useIdeStore } from '../../store/ideStore'
import type { FileNode } from '../../webcontainer/fileSystem'
import { eventBus, IDE_EVENTS } from '../../core/eventBus'
import type { FileChange } from '../../types/ai'
import { ChevronRight, ChevronDown, Search, FolderOpen, Folder } from 'lucide-react'
import { Badge, ScrollArea } from '../ui'

const FILE_EXTENSION_COLORS: Record<string, [string, string]> = {
  tsx:  ['#dbeafe','#1d4ed8'], ts:   ['#dbeafe','#2563eb'],
  jsx:  ['#fef3c7','#b45309'], js:   ['#fef9c3','#a16207'],
  css:  ['#ede9fe','#6d28d9'], html: ['#fee2e2','#b91c1c'],
  json: ['#fef3c7','#92400e'], md:   ['#f3f4f6','#374151'],
  svg:  ['#fce7f3','#9d174d'], env:  ['#dcfce7','#166534'],
}

function FileExtensionBadge({ name }: { name: string }) {
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  const [bg, fg] = FILE_EXTENSION_COLORS[ext] ?? ['#f3f4f6','#52525c']
  const label = (FILE_EXTENSION_COLORS[ext] ? ext.toUpperCase() : ext.toUpperCase().slice(0, 4) || '?')
  return (
    <span className="inline-flex items-center h-4 px-1 rounded text-[9px] font-bold tracking-wide shrink-0"
      style={{ background: bg, color: fg }}>
      {label}
    </span>
  )
}

function FileTreeNode({ 
  node, 
  depth = 0, 
  onSelect, 
  activeFile, 
  newFiles 
}: {
  node: FileNode
  depth?: number
  onSelect: (p: string) => void
  activeFile: string | null
  newFiles: Set<string>
}) {
  const [isOpen, setIsOpen] = useState(depth < 2)
  const isActive = activeFile === node.path
  const isNew = newFiles.has(node.path)
  const paddingLeft = `${12 + depth * 14}px`

  if (node.type === 'directory') {
    return (
      <div>
        <button
          onClick={() => setIsOpen(v => !v)}
          className="w-full flex items-center gap-1.5 py-1 px-2 rounded-md hover:bg-[#efeee8] transition-colors text-[#5c574f] text-[12px] font-medium"
          style={{ paddingLeft }}>
          {isOpen
            ? <ChevronDown size={12} className="text-[#a6a095] shrink-0" />
            : <ChevronRight size={12} className="text-[#a6a095] shrink-0" />}
          {isOpen
            ? <FolderOpen size={13} className="text-[#d97706] shrink-0" />
            : <Folder size={13} className="text-[#d97706] shrink-0" />}
          <span className="truncate text-[#2d2a26]">{node.name}</span>
        </button>
        {isOpen && node.children?.map(c => (
          <FileTreeNode
            key={c.path}
            node={c}
            depth={depth + 1}
            onSelect={onSelect}
            activeFile={activeFile}
            newFiles={newFiles}
          />
        ))}
      </div>
    )
  }

  return (
    <button
      onClick={() => onSelect(node.path)}
      className={`w-full flex items-center gap-2 py-1 px-2 rounded-md transition-colors text-[12px] ${
        isActive
          ? 'bg-[#efeee8] text-[#2d2a26] font-semibold'
          : isNew
          ? 'bg-green-50 text-green-700'
          : 'text-[#5c574f] hover:bg-[#f5f5f0] hover:text-[#2d2a26]'
      }`}
      style={{ paddingLeft: `${12 + depth * 14 + 17}px` }}>
      <FileExtensionBadge name={node.name} />
      <span className="flex-1 truncate text-left">{node.name}</span>
      {isActive && <span className="w-1.5 h-1.5 rounded-full bg-[#2d2a26] shrink-0" />}
      {isNew && !isActive && <span className="w-1.5 h-1.5 rounded-full bg-green-400 shrink-0" />}
    </button>
  )
}

export function FileExplorer() {
  const { fileTree, activeFile, setActiveFile, projectName, files } = useIdeStore()
  const [newFiles, setNewFiles] = useState<Set<string>>(new Set())
  const [showSearch, setShowSearch] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())

  const searchResults = (() => {
    if (!showSearch || searchQuery.trim().length < 2) return []
    const needle = searchQuery.toLowerCase()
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
    <div className="h-full flex flex-col bg-[#fbfaf7] border-r border-[#e6e2d6]">
      {/* Header */}
      <div className="flex items-center h-12 px-4 gap-3 border-b border-[#e6e2d6] shrink-0 bg-[#fbfaf7]">
        <span className="flex-1 text-[10px] font-bold text-[#8c8579] uppercase tracking-widest truncate">
          {projectName || 'Files'}
        </span>
        {newFiles.size > 0 && (
          <Badge variant="success" size="sm">
            +{newFiles.size}
          </Badge>
        )}
        <button
          onClick={() => setShowSearch(v => !v)}
          className={`w-7 h-7 flex items-center justify-center rounded-lg transition-colors ${
            showSearch ? 'bg-[#efeee8] text-[#2d2a26]' : 'text-[#8c8579] hover:bg-[#efeee8] hover:text-[#5c574f]'
          }`}>
          <Search size={14} />
        </button>
      </div>

      {/* Search */}
      {showSearch && (
        <div className="px-3 py-2 border-b border-[#e6e2d6] shrink-0 bg-[#f5f5f0]">
          <input
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search files…"
            autoFocus
            className="w-full px-3 py-1.5 rounded-lg border border-[#e6e2d6] bg-white text-sm text-[#2d2a26] placeholder-[#a6a095] outline-none focus:ring-4 focus:ring-[#2d2a26]/5 transition-all"
          />
          {searchQuery.trim().length >= 2 && (
            <div className="mt-2 max-h-40 overflow-y-auto space-y-0.5">
              {searchResults.length === 0
                ? <p className="text-[10px] text-[#8c8579] px-2 py-1">No results found</p>
                : searchResults.map((r, i) => (
                  <button
                    key={i}
                    onClick={() => {
                      setActiveFile(r.path)
                      eventBus.emit(IDE_EVENTS.OPEN_FILE_AT, { path: r.path, line: r.line })
                    }}
                    className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-[#efeee8] text-xs transition-colors group">
                    <div className="flex justify-between gap-2 mb-0.5">
                      <span className="text-[#2d2a26] truncate font-semibold">{r.path}</span>
                      <span className="text-[#8c8579] shrink-0 font-mono">:{r.line}</span>
                    </div>
                    <div className="text-[#5c574f] truncate text-[11px] opacity-70">{r.preview}</div>
                  </button>
                ))
              }
            </div>
          )}
        </div>
      )}

      {/* Tree */}
      <ScrollArea className="flex-1">
        <div className="py-1 px-1">
          {fileTree.length === 0
            ? <p className="text-center text-xs text-slate-500 py-8">No files yet</p>
            : fileTree.map(n => (
              <FileTreeNode 
                key={n.path} 
                node={n} 
                onSelect={setActiveFile} 
                activeFile={activeFile} 
                newFiles={newFiles} 
              />
            ))
          }
        </div>
      </ScrollArea>
    </div>
  )
}
