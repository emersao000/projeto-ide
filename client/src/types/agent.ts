export type AgentType =
  | 'orchestrator'
  | 'builder'
  | 'debugger'
  | 'reviewer'
  | 'refactor'
  | 'ui'

export interface AgentAction {
  type: 'file_create' | 'file_update' | 'file_delete' | 'command' | 'message'
  description: string
  path?: string
  content?: string
  command?: string
  timestamp: Date
}

export interface AgentResult {
  success: boolean
  agent: AgentType
  actions: AgentAction[]
  message?: string
  error?: string
}
