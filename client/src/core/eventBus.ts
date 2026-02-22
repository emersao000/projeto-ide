type EventHandler<T = unknown> = (data: T) => void

class EventBus {
  private listeners = new Map<string, Set<EventHandler>>()

  on<T>(event: string, handler: EventHandler<T>): () => void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set())
    }
    this.listeners.get(event)!.add(handler as EventHandler)
    return () => this.off(event, handler)
  }

  off<T>(event: string, handler: EventHandler<T>): void {
    this.listeners.get(event)?.delete(handler as EventHandler)
  }

  emit<T>(event: string, data?: T): void {
    this.listeners.get(event)?.forEach(handler => handler(data))
  }

  once<T>(event: string, handler: EventHandler<T>): void {
    const wrapper: EventHandler<T> = (data) => {
      handler(data)
      this.off(event, wrapper)
    }
    this.on(event, wrapper)
  }
}

export const eventBus = new EventBus()

export const IDE_EVENTS = {
  FILE_CREATED: 'file:created',
  FILE_UPDATED: 'file:updated',
  FILE_DELETED: 'file:deleted',
  FILE_SELECTED: 'file:selected',
  TERMINAL_OUTPUT: 'terminal:output',
  TERMINAL_CLEAR: 'terminal:clear',
  PREVIEW_RELOAD: 'preview:reload',
  AI_THINKING: 'ai:thinking',
  AI_FILE_CHANGE: 'ai:file_change',
  AI_DONE: 'ai:done',
  AI_ERROR: 'ai:error',
  AGENT_SWITCH: 'agent:switch',
  ERROR_DETECTED: 'error:detected',
  DEP_MISSING: 'dep:missing',           // NEW: missing npm package detected
  DEP_INSTALLING: 'dep:installing',     // NEW: install started
  DEP_INSTALLED: 'dep:installed',       // NEW: install finished
  DEP_FAILED: 'dep:failed',             // NEW: install failed
  AUTOFIX_START: 'autofix:start',
  AUTOFIX_DONE: 'autofix:done',
  AUTOFIX_PROGRESS: 'autofix:progress',
  IFRAME_ERROR: 'iframe:error',
  IFRAME_CONSOLE: 'iframe:console',
  PLAN_UPDATE: 'plan:update',
  ACTIVITY_UPDATE: 'activity:update',
  DEVSERVER_READY: 'devserver:ready',
  // Structured command + phase events (stage-2)
  CMD_START: 'cmd:start',
  CMD_OUTPUT: 'cmd:output',
  CMD_DONE: 'cmd:done',
  PHASE_START: 'phase:start',
  PHASE_DONE: 'phase:done',
  SCREENSHOT_REQUEST: 'preview:screenshot_request',
  SCREENSHOT_CAPTURED: 'preview:screenshot_captured',

  // Navigation helpers
  OPEN_FILE_AT: 'editor:open_file_at',
} as const
