import { useState, useEffect, useRef } from 'react'
import { Chat } from './Chat/Chat'
import { FileExplorer } from './FileExplorer/FileExplorer'
import { Editor } from './Editor/Editor'
import { Terminal } from './Terminal/Terminal'
import { Preview } from './Preview/Preview'
import { useIdeStore } from '../store/ideStore'
import { useAgentStore } from '../store/agentStore'
import { useFilesystemSync } from '../hooks/useFilesystemSync'
import { useServerBridge } from '../hooks/useServerBridge'
import { fileWatcher } from '../core/fileWatcher'
import { memoryStore } from '../core/memoryStore'
import { eventBus, IDE_EVENTS } from '../core/eventBus'
import type { FileChange } from '../types/ai'
import { Code2, Download, Eye, LayoutPanelLeft, Loader2, Undo2, Bot, Zap } from 'lucide-react'

type View = 'code' | 'split' | 'preview'

export function IDELayout() {
  const [view, setView]               = useState<View>('split')
  const [showExplorer, setShowExplorer] = useState(true)
  const [chatW, setChatW]             = useState(320)
  const [explorerW, setExplorerW]     = useState(220)
  const dragging = useRef<'chat'|'explorer'|null>(null)
  const dragStart = useRef({ x: 0, val: 0 })

  const { status, autopilotEnabled, setAutopilotEnabled, undoLast, undoStack } = useIdeStore()
  const { isRunning } = useAgentStore()

  useEffect(() => {
    const move = (e: MouseEvent) => {
      if (!dragging.current) return
      const dx = e.clientX - dragStart.current.x
      if (dragging.current === 'chat')
        setChatW(Math.min(480, Math.max(260, dragStart.current.val + dx)))
      if (dragging.current === 'explorer')
        setExplorerW(Math.min(340, Math.max(160, dragStart.current.val + dx)))
    }
    const up = () => {
      dragging.current = null
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
    return () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up) }
  }, [])

  const startDrag = (which: 'chat'|'explorer') => (e: React.MouseEvent) => {
    e.preventDefault()
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    dragging.current = which
    dragStart.current = { x: e.clientX, val: which === 'chat' ? chatW : explorerW }
  }

  useFilesystemSync()
  useServerBridge()
  useEffect(() => {
    fileWatcher.start()
    memoryStore.setProjectName(useIdeStore.getState().projectName)
    return () => fileWatcher.stop()
  }, [])

  useEffect(() => {
    return eventBus.on<FileChange>(IDE_EVENTS.AI_FILE_CHANGE, (change) => {
      if (change.type === 'create' && change.path) {
        useIdeStore.getState().openFile(change.path)
        useIdeStore.getState().setActiveFile(change.path)
        setView(v => v === 'preview' ? 'split' : v)
      }
    })
  }, [])

  const downloadZip = async () => {
    try {
      const session = (await import('../core/session')).getSession()
      const BASE = import.meta.env.VITE_SERVER_URL || 'http://localhost:3001'
      const resp = await fetch(`${BASE}/api/filesystem/${session.id}/download.zip`)
      if (!resp.ok) throw new Error()
      const blob = await resp.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url; a.download = `project-${session.id}.zip`
      document.body.appendChild(a); a.click(); a.remove()
      URL.revokeObjectURL(url)
    } catch { alert('Não consegui gerar o ZIP') }
  }

  const statusDot: Record<string, { color: string; label: string; pulse: boolean }> = {
    booting:  { color: 'bg-amber-400',  label: 'Iniciando',  pulse: true },
    building: { color: 'bg-accent',     label: 'Compilando', pulse: true },
    ready:    { color: 'bg-emerald-400', label: 'Pronto',    pulse: false },
    error:    { color: 'bg-red-400',     label: 'Erro',      pulse: false },
  }
  const s = statusDot[status] || statusDot.ready

  const views: { id: View; icon: React.ReactNode; label: string }[] = [
    { id: 'code',    icon: <Code2 size={13} />,           label: 'Código'  },
    { id: 'split',   icon: <LayoutPanelLeft size={13} />, label: 'Split'   },
    { id: 'preview', icon: <Eye size={13} />,             label: 'Preview' },
  ]

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-surface">

      {/* ── Chat sidebar ── */}
      <aside className="flex flex-col shrink-0 bg-panel border-r border-line" style={{ width: chatW }}>
        {/* Brand */}
        <div className="flex items-center justify-between h-14 px-4 bg-surface border-b border-line shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 shadow-card"
              style={{ background: 'linear-gradient(135deg, #6366f1, #8b5cf6)', boxShadow: '0 4px 12px rgba(99,102,241,0.3)' }}>
              <Zap size={14} color="#fff" strokeWidth={2.5} />
            </div>
            <div>
              <span className="font-bold text-ink tracking-tight text-[13px] block">IDE</span>
              <span className="text-[10px] text-ink-3 font-medium">No-Code</span>
            </div>
          </div>
          {isRunning && (
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-accent-bg border border-accent-border shadow-xs">
              <Loader2 size={11} className="text-accent animate-spin" />
              <span className="text-[10px] font-semibold text-accent">Processando</span>
            </div>
          )}
        </div>
        <div className="flex-1 min-h-0"><Chat /></div>
      </aside>

      {/* Resizer */}
      <div className="w-px bg-line hover:bg-accent shrink-0 cursor-col-resize transition-colors"
        onMouseDown={startDrag('chat')} />

      {/* ── Main IDE ── */}
      <div className="flex flex-col flex-1 min-w-0 bg-surface">

        {/* Toolbar */}
        <div className="flex items-center gap-3 h-14 px-4 border-b border-line bg-surface shrink-0">
          {/* Explorer toggle */}
          <button onClick={() => setShowExplorer(v => !v)}
            className={`flex items-center justify-center w-8 h-8 rounded-lg transition-all ${showExplorer ? 'bg-accent-bg text-accent shadow-xs' : 'text-ink-3 hover:bg-hover hover:text-ink-2'}`}>
            <LayoutPanelLeft size={16} strokeWidth={1.5} />
          </button>

          {/* View switcher — pill centered */}
          <div className="flex-1 flex justify-center">
            <div className="inline-flex items-center gap-1 p-1.5 rounded-lg bg-panel border border-line shadow-xs">
              {views.map(v => (
                <button key={v.id} onClick={() => setView(v.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[12px] font-semibold transition-all ${
                    view === v.id
                      ? 'bg-surface text-ink shadow-card border border-line'
                      : 'text-ink-3 hover:text-ink-2 hover:bg-hover'
                  }`}>
                  {v.icon}{v.label}
                </button>
              ))}
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-2">
            <button onClick={() => void undoLast()} disabled={!undoStack?.length}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold border border-line bg-surface text-ink-2 hover:bg-hover hover:border-line-2 disabled:opacity-40 disabled:cursor-not-allowed transition-all shadow-xs">
              <Undo2 size={13} strokeWidth={1.8} /> Desfazer
            </button>
            <button onClick={() => setAutopilotEnabled(!autopilotEnabled)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold border transition-all shadow-xs ${
                autopilotEnabled
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                  : 'bg-surface border-line text-ink-2 hover:bg-hover hover:border-line-2'
              }`}>
              <Bot size={13} strokeWidth={1.8} /> Autopilot
              <span className={`w-2 h-2 rounded-full shrink-0 ${autopilotEnabled ? 'bg-emerald-500' : 'bg-ink-4'}`} />
            </button>
            <button onClick={downloadZip}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold border border-line bg-surface text-ink-2 hover:bg-hover hover:border-line-2 transition-all shadow-xs">
              <Download size={13} strokeWidth={1.8} /> Download
            </button>

            {/* Status */}
            <div className="flex items-center gap-2 pl-3 border-l border-line">
              <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${s.color} ${s.pulse ? 'animate-pulse-slow' : ''} shadow-xs`} />
              <span className="text-[12px] font-semibold text-ink-2">{s.label}</span>
            </div>
          </div>
        </div>

        {/* Content */}
        <div className="flex flex-1 min-h-0">
          {/* File Explorer */}
          {showExplorer && (view === 'code' || view === 'split') && (
            <>
              <div className="shrink-0 border-r border-line bg-panel" style={{ width: explorerW }}>
                <FileExplorer />
              </div>
              <div className="w-px bg-line hover:bg-accent shrink-0 cursor-col-resize transition-colors"
                onMouseDown={startDrag('explorer')} />
            </>
          )}

          {/* Editor + Terminal */}
          {(view === 'code' || view === 'split') && (
            <div className="flex flex-col flex-1 min-w-0 min-h-0">
              <div className="flex-1 min-h-0"><Editor /></div>
              <div className="h-48 shrink-0 border-t border-line"><Terminal /></div>
            </div>
          )}

          {/* Split divider */}
          {view === 'split' && (
            <div className="w-px bg-line shrink-0" />
          )}

          {/* Preview */}
          {(view === 'preview' || view === 'split') && (
            <div className={`flex flex-col min-w-0 min-h-0 ${view === 'split' ? 'w-[42%] shrink-0' : 'flex-1'}`}>
              <Preview />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
