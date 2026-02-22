import { useState, useEffect, useRef } from 'react'
import { Chat } from './Chat/Chat'
import { FileExplorer } from './FileExplorer/FileExplorer'
import { Editor } from './Editor/Editor'
import { Terminal } from './Terminal/Terminal'
import { Preview } from './Preview/Preview'
import { TopBar } from './TopBar/TopBar'
import './TopBar/TopBar.css'
import { useIdeStore } from '../store/ideStore'
import { useAgentStore } from '../store/agentStore'
import { useFilesystemSync } from '../hooks/useFilesystemSync'
import { useServerBridge } from '../hooks/useServerBridge'
import { fileWatcher } from '../core/fileWatcher'
import { memoryStore } from '../core/memoryStore'
import { eventBus, IDE_EVENTS } from '../core/eventBus'
import type { FileChange } from '../types/ai'
import { Loader2, Zap } from 'lucide-react'
import { Badge } from './ui'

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
        {/* TopBar with Lovable-style buttons */}
        <TopBar
          showExplorer={showExplorer}
          onToggleExplorer={() => setShowExplorer(v => !v)}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          onUndo={() => void undoLast()}
          undoAvailable={!!undoStack?.length}
          autopilotEnabled={autopilotEnabled}
          onToggleAutopilot={() => setAutopilotEnabled(!autopilotEnabled)}
          onDownload={downloadZip}
          status={status}
        />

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
