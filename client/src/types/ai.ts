export type AppBlueprint = {
  appType: string
  description: string
  pages: string[]
  layout: string
  theme: string
  colorPalette: string
  visualStyle: string
  dataLayer: string
  stateManagement: string
  features: string[]
  components: string[]
}

export type PlanStep = {
  id: string
  label: string
  status: 'pending' | 'running' | 'done' | 'error'
}

export type SuggestionAction = {
  id: string
  label: string
  message: string
}

export type LiveActivity = {
  type: 'thinking' | 'opening_file' | 'editing_file' | 'running_cmd' | 'autofix' | 'searching' | 'installing'
  label: string
  file?: string
  detail?: string
  ts: number
}

// A file change card in the chat — carries the code for syntax display
export type FileChatCard = {
  type: 'create' | 'update' | 'delete'
  path: string
  content?: string
  /** Snapshot of the file BEFORE the change (used to highlight edited lines) */
  baseContent?: string
  /** 1-based line numbers that changed (best-effort) */
  changedLines?: number[]
  /** true while the AI is still writing to this file */
  isStreaming: boolean
  language: string
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  timestamp: Date
  thinking?: string
  fileChanges?: FileChange[]
  /** Rich file cards shown in chat with code viewer */
  fileCards?: FileChatCard[]
  isStreaming?: boolean
  plan?: PlanStep[]
  suggestions?: SuggestionAction[]
  liveActivities?: LiveActivity[]
  isAutoFix?: boolean
  autofixError?: string

  // Full app blueprint
  isBlueprint?: boolean
  blueprint?: AppBlueprint

  // Dep install message
  isDepInstall?: boolean
  depPkg?: string
  depState?: 'installing' | 'done' | 'failed'
  depError?: string

  // Server status message
  isServerStatus?: boolean
  serverStatus?: string

  // Command message (npm/devserver/etc)
  isCommand?: boolean
  cmdId?: string
  cmdLabel?: string
  cmdState?: 'running' | 'done' | 'error'
  cmdOutput?: string
  cmdExitCode?: number

  // Phase message (pipeline)
  isPhase?: boolean
  phaseName?: string
  phaseState?: 'running' | 'done' | 'error'

  // Preview screenshot message
  isScreenshot?: boolean
  screenshotBase64?: string
  screenshotSummary?: string
}

export interface FileChange {
  type: 'create' | 'update' | 'delete'
  path: string
  content?: string
  description?: string
}

export interface AIStreamEvent {
  type:
    | 'start'
    | 'thinking'
    | 'text'
    | 'file_change'
    | 'done'
    | 'error'
    | 'agent_switch'
    | 'plan'
    | 'plan_update'
    | 'activity'
    | 'phase_start'
    | 'phase_done'
    | 'cmd_start'
    | 'cmd_output'
    | 'cmd_done'
  data: unknown
}
