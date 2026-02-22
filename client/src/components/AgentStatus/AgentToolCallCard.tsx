/**
 * AgentToolCallCard.tsx
 *
 * Card visual que aparece no chat para cada ação do agente — exatamente como
 * no builder.io. Mostra:
 *  ✓ Criando src/components/Sidebar.tsx      (write_file done)
 *  ↓ Lendo src/App.tsx para checar imports   (read_file running)
 *  $ npm install                              (run_command)
 *  📋 Listando arquivos em src/components    (list_files)
 */

import { useState } from 'react'
import {
  FileCode, FilePlus, Eye, Terminal, FolderSearch,
  CheckCircle, Loader2, XCircle, ChevronDown, ChevronUp
} from 'lucide-react'
import type { ToolCallEvent } from '../agents/agentClient'

interface AgentToolCallCardProps {
  event: ToolCallEvent
  /** conteúdo do arquivo (se write_file e showContent=true) */
  fileContent?: string
}

const TOOL_CONFIG: Record<string, {
  icon: React.ComponentType<{ className?: string }>
  color: string
  label: (e: ToolCallEvent) => string
}> = {
  write_file: {
    icon: FilePlus,
    color: 'text-emerald-400',
    label: (e) => e.label || `${e.path}`,
  },
  read_file: {
    icon: Eye,
    color: 'text-blue-400',
    label: (e) => e.label || `Lendo ${e.path}`,
  },
  list_files: {
    icon: FolderSearch,
    color: 'text-violet-400',
    label: (e) => e.label || 'Listando arquivos',
  },
  run_command: {
    icon: Terminal,
    color: 'text-amber-400',
    label: (e) => e.command ? `$ ${e.command}` : e.label,
  },
  finish: {
    icon: CheckCircle,
    color: 'text-emerald-400',
    label: () => 'Construção concluída',
  },
}

function StatusIcon({ status }: { status: ToolCallEvent['status'] }) {
  if (status === 'running') {
    return <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-400 flex-shrink-0" />
  }
  if (status === 'done') {
    return <CheckCircle className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" />
  }
  return <XCircle className="w-3.5 h-3.5 text-rose-400 flex-shrink-0" />
}

export function AgentToolCallCard({ event, fileContent }: AgentToolCallCardProps) {
  const [expanded, setExpanded] = useState(false)
  const config = TOOL_CONFIG[event.tool] ?? {
    icon: FileCode,
    color: 'text-zinc-400',
    label: (e: ToolCallEvent) => e.label,
  }

  const Icon = config.icon
  const canExpand = event.tool === 'write_file' && fileContent && event.status === 'done'

  return (
    <div
      className={[
        'group flex flex-col rounded-md border transition-all duration-150',
        'bg-zinc-900/60 border-zinc-800',
        event.status === 'running' && 'border-zinc-700',
        event.status === 'error' && 'border-rose-800/50',
        canExpand && 'cursor-pointer hover:border-zinc-600',
      ].filter(Boolean).join(' ')}
      onClick={canExpand ? () => setExpanded(v => !v) : undefined}
    >
      {/* Row principal */}
      <div className="flex items-center gap-2.5 px-3 py-2">
        <Icon className={`w-3.5 h-3.5 flex-shrink-0 ${config.color}`} />
        <span className="flex-1 text-xs text-zinc-300 truncate font-mono">
          {config.label(event)}
        </span>
        <StatusIcon status={event.status} />
        {canExpand && (
          expanded
            ? <ChevronUp className="w-3 h-3 text-zinc-500" />
            : <ChevronDown className="w-3 h-3 text-zinc-500" />
        )}
      </div>

      {/* Preview do conteúdo do arquivo (expansível) */}
      {canExpand && expanded && fileContent && (
        <div className="border-t border-zinc-800 px-3 py-2 max-h-48 overflow-auto">
          <pre className="text-[10px] text-zinc-400 font-mono whitespace-pre-wrap leading-relaxed">
            {fileContent.slice(0, 2000)}{fileContent.length > 2000 ? '\n...' : ''}
          </pre>
        </div>
      )}
    </div>
  )
}

// ── AgentToolCallList: lista de cards para usar no Chat ────────────────────────

interface AgentToolCallListProps {
  events: ToolCallEvent[]
  fileContents?: Record<string, string>  // path → content
}

export function AgentToolCallList({ events, fileContents = {} }: AgentToolCallListProps) {
  if (events.length === 0) return null

  // Deduplica: mantém o evento mais recente de cada id
  const deduped = events.reduce<Record<string, ToolCallEvent>>((acc, e) => {
    acc[e.id] = e
    return acc
  }, {})

  return (
    <div className="flex flex-col gap-1 my-2">
      {Object.values(deduped).map(event => (
        <AgentToolCallCard
          key={event.id}
          event={event}
          fileContent={event.path ? fileContents[event.path] : undefined}
        />
      ))}
    </div>
  )
}
