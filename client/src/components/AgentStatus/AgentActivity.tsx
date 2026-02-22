import { useAgentStore } from '../../store/agentStore'
import { clsx } from 'clsx'
import { Loader2, Brain, Code2, Bug, Palette, RefreshCw } from 'lucide-react'
import type { AgentType } from '../../types/agent'

// IMPORTANT: do not expose internal agent names ("orchestrator", "debugger" etc.) to end users.
// Keep only subtle visual feedback that something is running.
const AGENT_CONFIG: Record<AgentType, { bg: string; text: string; dot: string; icon: React.ReactNode }> = {
  orchestrator: { bg: 'bg-violet-50', text: 'text-violet-600', dot: 'bg-violet-400', icon: <Brain className="w-3.5 h-3.5" /> },
  builder:      { bg: 'bg-blue-50',   text: 'text-blue-600',   dot: 'bg-blue-400',   icon: <Code2 className="w-3.5 h-3.5" /> },
  debugger:     { bg: 'bg-orange-50', text: 'text-orange-600', dot: 'bg-orange-400', icon: <Bug className="w-3.5 h-3.5" /> },
  reviewer:     { bg: 'bg-emerald-50',text: 'text-emerald-600',dot: 'bg-emerald-400',icon: <Code2 className="w-3.5 h-3.5" /> },
  refactor:     { bg: 'bg-cyan-50',   text: 'text-cyan-600',   dot: 'bg-cyan-400',   icon: <RefreshCw className="w-3.5 h-3.5" /> },
  ui:           { bg: 'bg-pink-50',   text: 'text-pink-600',   dot: 'bg-pink-400',   icon: <Palette className="w-3.5 h-3.5" /> },
}

export function AgentActivity() {
  const { isRunning, activeAgent, currentThinking } = useAgentStore()

  if (!isRunning || !activeAgent) return null

  const cfg = AGENT_CONFIG[activeAgent]

  return (
    <div className={clsx('mx-3 mb-2 mt-2 rounded-xl border border-[#f0f0f1] overflow-hidden shadow-sm', cfg.bg)}>
      <div className="flex items-center gap-2 px-3 py-2">
        <div className={clsx('flex items-center gap-1.5', cfg.text)}>
          <Loader2 className="w-3 h-3 animate-spin" />
          {cfg.icon}
          <span className="text-xs font-semibold">Processando…</span>
        </div>
        <div className="flex-1" />
        <div className="flex gap-0.5">
          {[0, 150, 300].map(delay => (
            <span key={delay} className={clsx('w-1.5 h-1.5 rounded-full animate-bounce opacity-60', cfg.dot)} style={{ animationDelay: `${delay}ms` }} />
          ))}
        </div>
      </div>
      {currentThinking && (
        <div className="px-3 pb-2.5 border-t border-[#f0f0f1]">
          <p className={clsx('text-xs font-mono leading-relaxed line-clamp-2 mt-1.5 opacity-70', cfg.text)}>
            {currentThinking}
          </p>
        </div>
      )}
    </div>
  )
}
