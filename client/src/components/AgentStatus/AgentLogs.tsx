import { useAgentStore } from '../../store/agentStore'
import { clsx } from 'clsx'
import { Trash2 } from 'lucide-react'

export function AgentLogs() {
  const { logs, clearLogs } = useAgentStore()

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-3 py-2 border-b border-gray-800">
        <span className="text-xs text-gray-400 font-medium">Agent Logs</span>
        <button
          onClick={clearLogs}
          className="p-1 text-gray-600 hover:text-gray-400 rounded transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1 font-mono">
        {logs.map(log => (
          <div
            key={log.id}
            className={clsx('flex gap-2 text-xs py-0.5', {
              'text-gray-500': log.type === 'thinking',
              'text-blue-400': log.type === 'action',
              'text-green-400': log.type === 'result',
              'text-red-400': log.type === 'error',
            })}
          >
            <span className="text-gray-600 shrink-0">
              {log.timestamp.toLocaleTimeString('en', { hour12: false })}
            </span>
            <span className="shrink-0 text-gray-500">[{log.agent}]</span>
            <span className="flex-1 truncate">{log.content}</span>
          </div>
        ))}
        {logs.length === 0 && (
          <p className="text-xs text-gray-600 text-center py-4">No agent activity yet</p>
        )}
      </div>
    </div>
  )
}
