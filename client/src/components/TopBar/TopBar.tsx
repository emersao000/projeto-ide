import { Code2, Download, Eye, LayoutPanelLeft, Undo2, Bot } from 'lucide-react'
import { Button } from '../ui'

type ViewMode = 'code' | 'split' | 'preview'

interface ViewOption {
  id: ViewMode
  icon: React.ReactNode
  label: string
}

interface TopBarProps {
  showExplorer: boolean
  onToggleExplorer: () => void
  viewMode: ViewMode
  onViewModeChange: (mode: ViewMode) => void
  onUndo: () => void
  undoAvailable: boolean
  autopilotEnabled: boolean
  onToggleAutopilot: () => void
  onDownload: () => void
  status: 'booting' | 'building' | 'ready' | 'error'
}

const VIEW_OPTIONS: ViewOption[] = [
  { id: 'code', icon: <Code2 size={14} strokeWidth={2.5} />, label: 'Code' },
  { id: 'split', icon: <LayoutPanelLeft size={14} strokeWidth={2.5} />, label: 'Split' },
  { id: 'preview', icon: <Eye size={14} strokeWidth={2.5} />, label: 'Preview' },
]

const STATUS_CONFIG: Record<string, { color: string; label: string; pulse: boolean }> = {
  booting: { color: 'bg-amber-400', label: 'Booting', pulse: true },
  building: { color: 'bg-slate-900', label: 'Building', pulse: true },
  ready: { color: 'bg-green-500', label: 'Ready', pulse: false },
  error: { color: 'bg-red-500', label: 'Error', pulse: false },
}

export function TopBar({
  showExplorer,
  onToggleExplorer,
  viewMode,
  onViewModeChange,
  onUndo,
  undoAvailable,
  autopilotEnabled,
  onToggleAutopilot,
  onDownload,
  status,
}: TopBarProps) {
  const statusInfo = STATUS_CONFIG[status] || STATUS_CONFIG.ready

  return (
    <div className="topbar-container">
      {/* Left Section - Explorer Toggle */}
      <div className="topbar-left">
        <button
          onClick={onToggleExplorer}
          className={`topbar-button ${showExplorer ? 'topbar-button-active' : 'topbar-button-inactive'}`}
          title="Toggle explorer"
        >
          <LayoutPanelLeft size={16} strokeWidth={1.5} />
        </button>
      </div>

      {/* Center Section - View Mode Selector */}
      <div className="topbar-center">
        <div className="view-mode-group">
          {VIEW_OPTIONS.map(option => (
            <button
              key={option.id}
              onClick={() => onViewModeChange(option.id)}
              className={`view-mode-button ${viewMode === option.id ? 'view-mode-button-active' : 'view-mode-button-inactive'}`}
            >
              {option.icon}
              <span>{option.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Right Section - Action Buttons */}
      <div className="topbar-right">
        <Button
          size="sm"
          variant="outline"
          className="topbar-button-outline"
          onClick={onUndo}
          disabled={!undoAvailable}
        >
          <Undo2 size={14} strokeWidth={1.8} />
          Undo
        </Button>

        <Button
          size="sm"
          variant={autopilotEnabled ? 'accent' : 'outline'}
          className={autopilotEnabled ? '' : 'topbar-button-outline'}
          onClick={onToggleAutopilot}
        >
          <Bot size={14} strokeWidth={1.8} />
          Autopilot
          <span className={`w-2 h-2 rounded-full shrink-0 ${autopilotEnabled ? 'bg-green-400' : 'bg-[#d6d2c9]'}`} />
        </Button>

        <Button
          size="sm"
          variant="outline"
          className="topbar-button-outline topbar-download-button"
          onClick={onDownload}
        >
          <div className="download-icon-bg">
            <Download size={14} strokeWidth={2.5} className="download-icon" />
          </div>
          <span>Download</span>
        </Button>

        {/* Status Indicator */}
        <div className="topbar-status">
          <span className={`status-dot ${statusInfo.color} ${statusInfo.pulse ? 'animate-pulse' : ''}`} />
          <span className="status-label">{statusInfo.label}</span>
        </div>
      </div>
    </div>
  )
}
