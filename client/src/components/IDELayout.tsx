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
import { Button, Badge } from './ui'

type ViewMode = 'code' | 'split' | 'preview'

export function IDELayout() {
  const [viewMode, setViewMode] = useState<ViewMode>('split')
  const [showExplorer, setShowExplorer] = useState(true)
  const [chatWidth, setChatWidth] = useState(320)
  const [explorerWidth, setExplorerWidth] = useState(220)
  const draggingRef = useRef<'chat' | 'explorer' | null>(null)
  const dragStartRef = useRef({ x: 0, val: 0 })

  const { status, autopilotEnabled, setAutopilotEnabled, undoLast, undoStack } = useIdeStore()
  const { isRunning } = useAgentStore()

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!draggingRef.current) return
      const dx = e.clientX - dragStartRef.current.x
      if (draggingRef.current === 'chat') {
        setChatWidth(Math.min(480, Math.max(260, dragStartRef.current.val + dx)))
      }
      if (draggingRef.current === 'explorer') {
        setExplorerWidth(Math.min(340, Math.max(160, dragStartRef.current.val + dx)))
      }
    }

    const handleMouseUp = () => {
      draggingRef.current = null
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }

    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('mouseup', handleMouseUp)
    return () => {
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseup', handleMouseUp)
    }
  }, [])

  const startDrag = (which: 'chat' | 'explorer') => (e: React.MouseEvent) => {
    e.preventDefault()
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    draggingRef.current = which
    dragStartRef.current = {
      x: e.clientX,
      val: which === 'chat' ? chatWidth : explorerWidth,
    }
  }

  useFilesystemSync()
  useServerBridge()

  useEffect(() => {
    fileWatcher.start()
    memoryStore.setProjectName(useIdeStore.getState().projectName)
    return () => fileWatcher.stop()
  }, [])

  useEffect(() => {
    return eventBus.on<FileChange>(IDE_EVENTS.AI_FILE_CHANGE, change => {
      if (change.type === 'create' && change.path) {
        useIdeStore.getState().openFile(change.path)
        useIdeStore.getState().setActiveFile(change.path)
        setViewMode(v => (v === 'preview' ? 'split' : v))
      }
    })
  }, [])

  const downloadZip = async () => {
    try {
      const session = (await import('../core/session')).getSession()
      const BASE = import.meta.env.VITE_SERVER_URL || 'http://localhost:3001'
      const response = await fetch(`${BASE}/api/filesystem/${session.id}/download.zip`)
      if (!response.ok) throw new Error()
      const blob = await response.blob()
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `project-${session.id}.zip`
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
    } catch {
      alert('Could not generate ZIP')
    }
  }

  const statusConfig: Record<string, { color: string; label: string; pulse: boolean }> = {
    booting: { color: 'bg-amber-400', label: 'Booting', pulse: true },
    building: { color: 'bg-slate-900', label: 'Building', pulse: true },
    ready: { color: 'bg-green-500', label: 'Ready', pulse: false },
    error: { color: 'bg-red-500', label: 'Error', pulse: false },
  }
  const statusInfo = statusConfig[status] || statusConfig.ready

  const viewOptions: { id: ViewMode; icon: React.ReactNode; label: string }[] = [
    { id: 'code', icon: <Code2 size={14} strokeWidth={2.5} />, label: 'Code' },
    { id: 'split', icon: <LayoutPanelLeft size={14} strokeWidth={2.5} />, label: 'Split' },
    { id: 'preview', icon: <Eye size={14} strokeWidth={2.5} />, label: 'Preview' },
  ]

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#f5f5f2]">
      {/* Chat Sidebar */}
      <aside className="flex flex-col shrink-0 bg-[#fbfaf7] border-r border-[#e6e2d6]" style={{ width: chatWidth }}>
        {/* Header */}
        <div className="flex items-center justify-between h-14 px-4 bg-[#fbfaf7] border-b border-[#e6e2d6] shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-gradient-to-br from-[#3d3a35] to-[#24221f] shadow-sm">
              <Zap size={16} color="#fff" strokeWidth={2.5} />
            </div>
            <div>
              <span className="font-bold text-[#2d2a26] tracking-tight text-sm block">IDE</span>
              <span className="text-[10px] text-[#8c8579] font-bold uppercase tracking-wider">Builder</span>
            </div>
          </div>
          {isRunning && (
            <Badge variant="info" size="sm" className="flex items-center gap-1">
              <Loader2 size={10} className="animate-spin" />
              <span>Processing</span>
            </Badge>
          )}
        </div>

        {/* Chat */}
        <div className="flex-1 min-h-0">
          <Chat />
        </div>
      </aside>

      {/* Resizer */}
      <div
        className="w-px bg-[#e6e2d6] hover:bg-[#c9c4b7] shrink-0 cursor-col-resize transition-colors"
        onMouseDown={startDrag('chat')}
      />

      {/* Main IDE */}
      <div className="flex flex-col flex-1 min-w-0 bg-[#fbfaf7]">
        {/* Toolbar */}
        <div className="flex items-center gap-3 h-14 px-4 border-b border-[#e6e2d6] bg-[#fbfaf7] shrink-0">
          {/* Explorer Toggle */}
          <button
            onClick={() => setShowExplorer(v => !v)}
            className={`flex items-center justify-center w-8 h-8 rounded-lg transition-all ${
              showExplorer
                ? 'bg-[#efeee8] text-[#2d2a26]'
                : 'text-[#a6a095] hover:bg-[#efeee8] hover:text-[#5c574f]'
            }`}
          >
            <LayoutPanelLeft size={16} strokeWidth={1.5} />
          </button>

          {/* View Mode Selector */}
          <div className="flex-1 flex justify-center">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#efeee8] border border-[#e6e2d6]/50">
              {viewOptions.map(option => (
                <button
                  key={option.id}
                  onClick={() => setViewMode(option.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    viewMode === option.id
                      ? 'bg-white text-[#2d2a26] shadow-sm border border-[#e6e2d6]'
                      : 'text-[#8c8579] hover:text-[#2d2a26] hover:bg-[#f5f5f2]'
                  }`}
                >
                  {option.icon}
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              className="border-[#e6e2d6] text-[#5c574f] hover:bg-[#f5f5f2]"
              onClick={() => void undoLast()}
              disabled={!undoStack?.length}
            >
              <Undo2 size={14} strokeWidth={1.8} />
              Undo
            </Button>

            <Button
              size="sm"
              variant={autopilotEnabled ? 'primary' : 'outline'}
              className={autopilotEnabled ? '' : 'border-[#e6e2d6] text-[#5c574f] hover:bg-[#f5f5f2]'}
              onClick={() => setAutopilotEnabled(!autopilotEnabled)}
            >
              <Bot size={14} strokeWidth={1.8} />
              Autopilot
              <span className={`w-2 h-2 rounded-full shrink-0 ${autopilotEnabled ? 'bg-green-400' : 'bg-[#d6d2c9]'}`} />
            </Button>

            <Button
              size="sm"
              variant="outline"
              className="border-[#e6e2d6] text-[#5c574f] hover:bg-[#f5f5f2] group overflow-hidden relative"
              onClick={downloadZip}
            >
              <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/5 to-transparent -translate-x-full group-hover:translate-x-full transition-transform duration-1000" />
              <div className="p-1 rounded bg-[#f5f5f2] group-hover:bg-[#efeee8] transition-colors mr-1 relative">
                <Download size={14} strokeWidth={2.5} className="text-[#2d2a26]" />
              </div>
              <span className="relative">Download</span>
            </Button>

            {/* Status */}
            <div className="flex items-center gap-2 pl-3 border-l border-[#e6e2d6]">
              <span
                className={`w-2.5 h-2.5 rounded-full shrink-0 ${statusInfo.color} ${statusInfo.pulse ? 'animate-pulse' : ''}`}
              />
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#8c8579]">{statusInfo.label}</span>
            </div>
          </div>
        </div>

        {/* Content */}
        <div className="flex flex-1 min-h-0 bg-[#f5f5f2]">
          {/* File Explorer */}
          {showExplorer && (viewMode === 'code' || viewMode === 'split') && (
            <>
              <div className="shrink-0 border-r border-[#e6e2d6] bg-[#fbfaf7]" style={{ width: explorerWidth }}>
                <FileExplorer />
              </div>
              <div
                className="w-px bg-[#e6e2d6] hover:bg-[#c9c4b7] shrink-0 cursor-col-resize transition-colors"
                onMouseDown={startDrag('explorer')}
              />
            </>
          )}

          {/* Editor + Terminal */}
          {(viewMode === 'code' || viewMode === 'split') && (
            <div className="flex flex-col flex-1 min-w-0 min-h-0">
              <div className="flex-1 min-h-0 bg-[#1e1e1e]">
                <Editor />
              </div>
              <div className="h-48 shrink-0 border-t border-[#e6e2d6]">
                <Terminal />
              </div>
            </div>
          )}

          {/* Split Divider */}
          {viewMode === 'split' && <div className="w-px bg-[#e6e2d6] shrink-0" />}

          {/* Preview */}
          {(viewMode === 'preview' || viewMode === 'split') && (
            <div
              className={`flex flex-col min-w-0 min-h-0 bg-white ${viewMode === 'split' ? 'w-[42%] shrink-0' : 'flex-1'}`}
            >
              <Preview />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
