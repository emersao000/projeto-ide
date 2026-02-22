import { Code2, Download, Eye, LayoutPanelLeft, Undo2, Bot } from 'lucide-react'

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
          aria-label="Toggle file explorer"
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
              aria-pressed={viewMode === option.id}
            >
              {option.icon}
              <span>{option.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Right Section - Action Buttons */}
      <div className="topbar-right">
        {/* Undo Button */}
        <button
          onClick={onUndo}
          disabled={!undoAvailable}
          className="topbar-action-button topbar-undo-button"
          title="Undo last action"
        >
          <Undo2 size={14} strokeWidth={1.8} />
          <span>Undo</span>
        </button>

        {/* Autopilot Button - Changes color when enabled */}
        <button
          onClick={onToggleAutopilot}
          className={`topbar-action-button ${autopilotEnabled ? 'topbar-autopilot-button-active' : 'topbar-autopilot-button'}`}
          title={autopilotEnabled ? 'Disable Autopilot' : 'Enable Autopilot'}
        >
          <Bot size={14} strokeWidth={1.8} />
          <span>Autopilot</span>
          <span className={`status-indicator ${autopilotEnabled ? 'active' : 'inactive'}`} />
        </button>

        {/* Download Button */}
        <button
          onClick={onDownload}
          className="topbar-action-button topbar-download-button"
          title="Download project as ZIP"
        >
          <div className="download-icon-wrapper">
            <Download size={14} strokeWidth={2.5} />
          </div>
          <span>Download</span>
        </button>

        {/* Status Indicator */}
        <div className="topbar-status" title={`Status: ${statusInfo.label}`}>
          <span className={`status-dot ${statusInfo.color} ${statusInfo.pulse ? 'animate-pulse' : ''}`} />
          <span className="status-label">{statusInfo.label}</span>
        </div>
      </div>
    </div>
  )
}
