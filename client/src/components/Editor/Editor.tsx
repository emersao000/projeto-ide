import { useRef, useCallback, useEffect, useMemo, useState } from 'react'
import MonacoEditor from '@monaco-editor/react'
import type * as Monaco from 'monaco-editor'
import { useIdeStore } from '../../store/ideStore'
import { eventBus, IDE_EVENTS } from '../../core/eventBus'
import { X, FileCode } from 'lucide-react'
import { webcontainerManager } from '../../webcontainer/webcontainerManager'

const LANGUAGE_MAP: Record<string, string> = {
  ts: 'typescript', tsx: 'typescript', js: 'javascript', jsx: 'javascript',
  css: 'css', html: 'html', json: 'json', md: 'markdown', py: 'python', sh: 'shell', yaml: 'yaml', yml: 'yaml', env: 'ini',
}

const FILE_COLOR: Record<string, string> = {
  tsx: '#6366f1', ts: '#3b82f6', jsx: '#f59e0b', js: '#eab308',
  css: '#8b5cf6', html: '#ef4444', json: '#f59e0b', md: '#6b7280',
}

const getFileExtension = (filePath: string) => filePath.split('.').pop()?.toLowerCase() ?? ''
const getFileColor = (filePath: string) => FILE_COLOR[getFileExtension(filePath)] ?? '#a1a1aa'
const getLanguage = (filePath: string) => LANGUAGE_MAP[getFileExtension(filePath)] ?? 'plaintext'

export function Editor() {
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null)
  const { files, activeFile, openFiles, setActiveFile, closeFile, updateFile } = useIdeStore()
  const [showQuickOpen, setShowQuickOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const allFilePaths = useMemo(() => Object.keys(files).sort(), [files])
  const searchResults = useMemo(() => {
    const queryLower = searchQuery.trim().toLowerCase()
    if (!queryLower) return allFilePaths.slice(0, 30)
    return allFilePaths.filter(p => p.toLowerCase().includes(queryLower)).slice(0, 30)
  }, [allFilePaths, searchQuery])

  useEffect(() => {
    if (!showQuickOpen) return
    setSelectedIndex(0)
    setTimeout(() => inputRef.current?.focus(), 0)
  }, [showQuickOpen])

  const saveFile = useCallback(async () => {
    if (!activeFile) return
    const content = files[activeFile] ?? ''
    if (webcontainerManager.isReady) {
      const dir = activeFile.split('/').slice(0, -1).join('/')
      if (dir) await webcontainerManager.mkdir(dir).catch(() => {})
      await webcontainerManager.writeFile(activeFile, content)
    }
  }, [activeFile, files])

  const onEditorMount = useCallback((editor: Monaco.editor.IStandaloneCodeEditor, monaco: typeof Monaco) => {
    editorRef.current = editor
    try { 
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => void saveFile()) 
    } catch {}
    try { 
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyP, () => setShowQuickOpen(true)) 
    } catch {}
  }, [saveFile])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isMetaKey = e.metaKey || e.ctrlKey
      if (!isMetaKey) return
      if (e.key.toLowerCase() === 's') { 
        e.preventDefault()
        void saveFile() 
      }
      if (e.key.toLowerCase() === 'p') { 
        e.preventDefault()
        setShowQuickOpen(true) 
      }
    }
    window.addEventListener('keydown', handleKeyDown, { capture: true })
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true } as any)
  }, [saveFile])

  useEffect(() => {
    return eventBus.on<{ path: string; line?: number }>(IDE_EVENTS.OPEN_FILE_AT, ({ path, line }) => {
      setActiveFile(path)
      setTimeout(() => {
        const editor = editorRef.current
        if (!editor || !line) return
        try { 
          editor.revealLineInCenter(line)
          editor.setPosition({ lineNumber: line, column: 1 })
          editor.focus() 
        } catch {}
      }, 60)
    })
  }, [setActiveFile])

  const selectFile = (path: string) => { 
    setActiveFile(path)
    setShowQuickOpen(false)
    setSearchQuery('') 
  }

  const QuickOpenDialog = () => (
    <div 
      className="fixed inset-0 z-50 flex items-start justify-center pt-16 bg-black/30 backdrop-blur-sm"
      onClick={() => { setShowQuickOpen(false); setSearchQuery('') }}>
      <div 
        className="w-[560px] max-w-[90vw] bg-white rounded-xl shadow-2xl overflow-hidden border border-slate-200"
        onClick={e => e.stopPropagation()}>
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
          <input 
            ref={inputRef} 
            value={searchQuery} 
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Find file…"
            className="w-full text-sm text-slate-900 bg-transparent outline-none placeholder-slate-400"
            onKeyDown={e => {
              if (e.key === 'Escape') { 
                setShowQuickOpen(false)
                setSearchQuery('') 
              }
              if (e.key === 'ArrowDown') { 
                e.preventDefault()
                setSelectedIndex(s => Math.min(s + 1, searchResults.length - 1)) 
              }
              if (e.key === 'ArrowUp') { 
                e.preventDefault()
                setSelectedIndex(s => Math.max(0, s - 1)) 
              }
              if (e.key === 'Enter') { 
                const path = searchResults[selectedIndex]
                if (path) selectFile(path) 
              }
            }}
          />
        </div>
        <div className="max-h-72 overflow-y-auto py-1">
          {searchResults.length === 0
            ? <p className="px-4 py-6 text-center text-sm text-slate-500">No files found</p>
            : searchResults.map((filePath, i) => (
              <button 
                key={filePath} 
                onClick={() => selectFile(filePath)} 
                onMouseEnter={() => setSelectedIndex(i)}
                className={`w-full flex items-center gap-3 px-3 py-2 mx-1 rounded-lg transition-colors text-left ${
                  i === selectedIndex 
                    ? 'bg-slate-100' 
                    : 'hover:bg-slate-50'
                }`}
                style={{ width: 'calc(100% - 8px)' }}>
                <span 
                  className="w-2 h-2 rounded-full shrink-0" 
                  style={{ background: getFileColor(filePath) }} 
                />
                <span className={`text-sm font-medium ${
                  i === selectedIndex 
                    ? 'text-slate-900' 
                    : 'text-slate-700'
                }`}>
                  {filePath.split('/').pop()}
                </span>
                <span className="text-xs text-slate-500 truncate">{filePath}</span>
              </button>
            ))
          }
        </div>
        <div className="px-4 py-2 border-t border-slate-200 bg-slate-50 flex gap-4">
          {['Enter: open', 'Esc: close', '↑↓: navigate'].map(hint => (
            <span key={hint} className="text-xs text-slate-500">{hint}</span>
          ))}
        </div>
      </div>
    </div>
  )

  if (openFiles.length === 0 || !activeFile) return (
    <div className="flex flex-col items-center justify-center h-full bg-slate-50 gap-3">
      {showQuickOpen && <QuickOpenDialog />}
      <FileCode size={32} className="text-slate-400" />
      <p className="text-sm font-medium text-slate-700">No file open</p>
      <p className="text-xs text-slate-500">Select a file or press Ctrl/Cmd + P</p>
    </div>
  )

  return (
    <div className="flex flex-col h-full bg-white">
      {showQuickOpen && <QuickOpenDialog />}

      {/* Tabs */}
      <div className="flex items-center overflow-x-auto shrink-0 bg-white border-b border-slate-200">
        {openFiles.map(filePath => {
          const fileName = filePath.split('/').pop() || filePath
          const isActive = filePath === activeFile
          const fileColor = getFileColor(filePath)
          
          return (
            <div 
              key={filePath} 
              onClick={() => setActiveFile(filePath)}
              className={`group flex items-center gap-2 px-4 h-11 shrink-0 cursor-pointer border-r border-slate-200 transition-colors ${
                isActive 
                  ? 'bg-white border-b-2' 
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
              style={{ borderBottomColor: isActive ? fileColor : 'transparent' }}>
              <span 
                className="w-2 h-2 rounded-full shrink-0" 
                style={{ background: fileColor, opacity: isActive ? 1 : 0.5 }} 
              />
              <span className={`text-sm whitespace-nowrap ${
                isActive 
                  ? 'text-slate-900 font-medium' 
                  : 'text-slate-600'
              }`}>
                {fileName}
              </span>
              <button 
                onClick={e => { 
                  e.stopPropagation()
                  closeFile(filePath) 
                }}
                className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-slate-600 transition-all -mr-1">
                <X size={14} />
              </button>
            </div>
          )
        })}
      </div>

      {/* Breadcrumb */}
      <div className="flex items-center gap-1 px-4 h-8 shrink-0 border-b border-slate-200 bg-slate-50">
        {activeFile.split('/').map((part, i, arr) => (
          <span key={i} className="flex items-center gap-1 text-xs">
            {i > 0 && <span className="text-slate-400">›</span>}
            <span className={i === arr.length - 1 ? 'text-slate-700 font-medium' : 'text-slate-500'}>
              {part}
            </span>
          </span>
        ))}
      </div>

      {/* Editor */}
      <div className="flex-1 min-h-0 bg-white">
        <MonacoEditor
          key={activeFile}
          defaultLanguage={getLanguage(activeFile)}
          value={files[activeFile] || ''}
          onChange={v => { 
            if (activeFile && v !== undefined) 
              updateFile(activeFile, v) 
          }}
          onMount={onEditorMount}
          theme="vs"
          options={{
            fontSize: 13,
            fontFamily: "'JetBrains Mono', 'Cascadia Code', monospace",
            fontLigatures: true,
            lineNumbers: 'on',
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            wordWrap: 'on',
            tabSize: 2,
            insertSpaces: true,
            renderLineHighlight: 'line',
            cursorBlinking: 'smooth',
            smoothScrolling: true,
            padding: { top: 16, bottom: 16 },
            scrollbar: { verticalScrollbarSize: 3, horizontalScrollbarSize: 3 },
            background: 0xffffff,
          }}
        />
      </div>
    </div>
  )
}
