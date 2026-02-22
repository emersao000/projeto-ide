import { useRef, useCallback, useEffect, useMemo, useState } from 'react'
import MonacoEditor from '@monaco-editor/react'
import type * as Monaco from 'monaco-editor'
import { useIdeStore } from '../../store/ideStore'
import { eventBus, IDE_EVENTS } from '../../core/eventBus'
import { X, FileCode } from 'lucide-react'
import { webcontainerManager } from '../../webcontainer/webcontainerManager'

const LANG: Record<string, string> = {
  ts:'typescript',tsx:'typescript',js:'javascript',jsx:'javascript',
  css:'css',html:'html',json:'json',md:'markdown',py:'python',sh:'shell',yaml:'yaml',yml:'yaml',env:'ini',
}
const DOT: Record<string, string> = {
  tsx:'#6366f1',ts:'#3b82f6',jsx:'#f59e0b',js:'#eab308',
  css:'#8b5cf6',html:'#ef4444',json:'#f59e0b',md:'#6b7280',
}
const ext = (f: string) => f.split('.').pop()?.toLowerCase() ?? ''
const dotColor = (f: string) => DOT[ext(f)] ?? '#a1a1aa'
const lang = (f: string) => LANG[ext(f)] ?? 'plaintext'

export function Editor() {
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null)
  const { files, activeFile, openFiles, setActiveFile, closeFile, updateFile } = useIdeStore()
  const [qo, setQo] = useState(false)
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const allPaths = useMemo(() => Object.keys(files).sort(), [files])
  const results = useMemo(() => {
    const ql = q.trim().toLowerCase()
    if (!ql) return allPaths.slice(0, 30)
    return allPaths.filter(p => p.toLowerCase().includes(ql)).slice(0, 30)
  }, [allPaths, q])

  useEffect(() => {
    if (!qo) return
    setSel(0)
    setTimeout(() => inputRef.current?.focus(), 0)
  }, [qo])

  const save = useCallback(async () => {
    if (!activeFile) return
    const content = files[activeFile] ?? ''
    if (webcontainerManager.isReady) {
      const dir = activeFile.split('/').slice(0, -1).join('/')
      if (dir) await webcontainerManager.mkdir(dir).catch(() => {})
      await webcontainerManager.writeFile(activeFile, content)
    }
  }, [activeFile, files])

  const onMount = useCallback((ed: Monaco.editor.IStandaloneCodeEditor, monaco: typeof Monaco) => {
    editorRef.current = ed
    try { ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => void save()) } catch {}
    try { ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyP, () => setQo(true)) } catch {}
  }, [save])

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey
      if (!meta) return
      if (e.key.toLowerCase() === 's') { e.preventDefault(); void save() }
      if (e.key.toLowerCase() === 'p') { e.preventDefault(); setQo(true) }
    }
    window.addEventListener('keydown', h, { capture: true })
    return () => window.removeEventListener('keydown', h, { capture: true } as any)
  }, [save])

  useEffect(() => {
    return eventBus.on<{ path: string; line?: number }>(IDE_EVENTS.OPEN_FILE_AT, ({ path, line }) => {
      setActiveFile(path)
      setTimeout(() => {
        const ed = editorRef.current
        if (!ed || !line) return
        try { ed.revealLineInCenter(line); ed.setPosition({ lineNumber: line, column: 1 }); ed.focus() } catch {}
      }, 60)
    })
  }, [setActiveFile])

  const pick = (path: string) => { setActiveFile(path); setQo(false); setQ('') }

  const QuickOpen = () => (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-16 bg-black/20 backdrop-blur-sm"
      onClick={() => { setQo(false); setQ('') }}>
      <div className="w-[560px] max-w-[90vw] bg-surface rounded-xl shadow-modal overflow-hidden"
        onClick={e => e.stopPropagation()}>
        <div className="px-4 py-3 border-b border-line">
          <input ref={inputRef} value={q} onChange={e => setQ(e.target.value)}
            placeholder="Buscar arquivo…"
            className="w-full text-[13px] text-ink bg-transparent outline-none"
            onKeyDown={e => {
              if (e.key === 'Escape') { setQo(false); setQ('') }
              if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(s + 1, results.length - 1)) }
              if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(0, s - 1)) }
              if (e.key === 'Enter') { const p = results[sel]; if (p) pick(p) }
            }}
          />
        </div>
        <div className="max-h-72 overflow-y-auto py-1">
          {results.length === 0
            ? <p className="px-4 py-6 text-center text-[12px] text-ink-3">Nenhum arquivo encontrado</p>
            : results.map((p, i) => (
              <button key={p} onClick={() => pick(p)} onMouseEnter={() => setSel(i)}
                className={`w-full flex items-center gap-3 px-3 py-2 mx-1 rounded-lg transition-colors text-left ${i === sel ? 'bg-accent-bg' : 'hover:bg-hover'}`}
                style={{ width: 'calc(100% - 8px)' }}>
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: dotColor(p) }} />
                <span className={`text-[12px] font-medium ${i === sel ? 'text-accent' : 'text-ink'}`}>
                  {p.split('/').pop()}
                </span>
                <span className="text-[11px] text-ink-3 truncate">{p}</span>
              </button>
            ))
          }
        </div>
        <div className="px-4 py-2 border-t border-line flex gap-4">
          {['Enter: abrir', 'Esc: fechar', '↑↓: navegar'].map(h => (
            <span key={h} className="text-[11px] text-ink-3">{h}</span>
          ))}
        </div>
      </div>
    </div>
  )

  if (openFiles.length === 0 || !activeFile) return (
    <div className="flex flex-col items-center justify-center h-full bg-surface gap-3">
      {qo && <QuickOpen />}
      <FileCode size={32} className="text-ink-4" />
      <p className="text-[13px] font-medium text-ink-3">Nenhum arquivo aberto</p>
      <p className="text-[11px] text-ink-4">Selecione um arquivo ou Ctrl/Cmd + P</p>
    </div>
  )

  return (
    <div className="flex flex-col h-full bg-surface">
      {qo && <QuickOpen />}

      {/* Tabs */}
      <div className="flex items-center overflow-x-auto shrink-0 bg-panel border-b border-line">
        {openFiles.map(fp => {
          const fn = fp.split('/').pop() || fp
          const isActive = fp === activeFile
          const dc = dotColor(fp)
          return (
            <div key={fp} onClick={() => setActiveFile(fp)}
              className={`group flex items-center gap-2 px-4 h-9 shrink-0 cursor-pointer border-r border-line transition-colors ${
                isActive ? 'bg-surface border-b-2 border-b-accent' : 'text-ink-2 hover:bg-hover'
              }`}
              style={{ borderBottomColor: isActive ? dc : 'transparent' }}>
              <span className="w-2 h-2 rounded-full shrink-0" style={{ background: dc, opacity: isActive ? 1 : 0.5 }} />
              <span className={`text-[12px] whitespace-nowrap ${isActive ? 'text-ink font-medium' : 'text-ink-2'}`}>{fn}</span>
              <button onClick={e => { e.stopPropagation(); closeFile(fp) }}
                className="opacity-0 group-hover:opacity-100 text-ink-3 hover:text-ink transition-all -mr-1">
                <X size={11} />
              </button>
            </div>
          )
        })}
      </div>

      {/* Breadcrumb */}
      <div className="flex items-center gap-1 px-4 h-7 shrink-0 border-b border-line bg-surface">
        {activeFile.split('/').map((p, i, arr) => (
          <span key={i} className="flex items-center gap-1 text-[11px]">
            {i > 0 && <span className="text-ink-4">›</span>}
            <span className={i === arr.length - 1 ? 'text-ink-2 font-medium' : 'text-ink-3'}>{p}</span>
          </span>
        ))}
      </div>

      {/* Monaco */}
      <div className="flex-1 min-h-0">
        <MonacoEditor
          key={activeFile}
          defaultLanguage={lang(activeFile)}
          value={files[activeFile] || ''}
          onChange={v => { if (activeFile && v !== undefined) updateFile(activeFile, v) }}
          onMount={onMount}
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
          }}
        />
      </div>
    </div>
  )
}
