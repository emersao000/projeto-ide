/**
 * ExecutionStateMachine
 *
 * A formal state machine for the AI execution pipeline.
 * Replaces the boolean `isLoading` with a structured state that:
 *  - Prevents invalid transitions (e.g. EXECUTING → CLASSIFYING)
 *  - Drives UI precisely (no thinking during DONE, no summary during PLANNING)
 *  - Eliminates duplicate events and glitches
 *
 * States:
 *   IDLE           → nothing running, ready for input
 *   CLASSIFYING    → Layer 1: intent classifier LLM call in flight
 *   ANALYZING      → Layer 2: scope analyzer LLM call in flight
 *   PLANNING       → generating plan steps / blueprint
 *   EXECUTING      → file generation streaming in progress
 *   AUTOFIX        → error detected, autofix pipeline running
 *   DONE           → execution completed successfully
 *   ERROR          → execution failed
 *
 * Valid transitions:
 *   IDLE         → CLASSIFYING
 *   CLASSIFYING  → ANALYZING | IDLE (if chat)
 *   ANALYZING    → PLANNING
 *   PLANNING     → EXECUTING
 *   EXECUTING    → AUTOFIX | DONE | ERROR
 *   AUTOFIX      → EXECUTING | DONE | ERROR
 *   DONE         → IDLE
 *   ERROR        → IDLE
 */

export type ExecutionState =
  | 'IDLE'
  | 'CLASSIFYING'
  | 'ANALYZING'
  | 'PLANNING'
  | 'EXECUTING'
  | 'AUTOFIX'
  | 'DONE'
  | 'ERROR'

export interface ExecutionContext {
  state: ExecutionState
  mode?: 'chat' | 'full_app' | 'feature'
  complexity?: number           // 1-5 from ScopeAnalyzer
  currentPhase?: string         // human-readable phase label
  errorMessage?: string
  startedAt?: number            // timestamp
  fileCount?: number            // files generated so far
}

// Which UI behaviors are allowed in each state
export const STATE_PERMISSIONS: Record<ExecutionState, {
  showThinking: boolean
  showPlan: boolean
  showFileCards: boolean
  showSummary: boolean
  acceptInput: boolean
  showComplexityBadge: boolean
}> = {
  IDLE:        { showThinking: false, showPlan: false, showFileCards: false, showSummary: false, acceptInput: true,  showComplexityBadge: false },
  CLASSIFYING: { showThinking: false, showPlan: false, showFileCards: false, showSummary: false, acceptInput: false, showComplexityBadge: false },
  ANALYZING:   { showThinking: false, showPlan: false, showFileCards: false, showSummary: false, acceptInput: false, showComplexityBadge: false },
  PLANNING:    { showThinking: false, showPlan: true,  showFileCards: false, showSummary: false, acceptInput: false, showComplexityBadge: true  },
  EXECUTING:   { showThinking: true,  showPlan: true,  showFileCards: true,  showSummary: false, acceptInput: false, showComplexityBadge: true  },
  AUTOFIX:     { showThinking: true,  showPlan: true,  showFileCards: true,  showSummary: false, acceptInput: false, showComplexityBadge: false },
  DONE:        { showThinking: false, showPlan: true,  showFileCards: true,  showSummary: true,  acceptInput: true,  showComplexityBadge: false },
  ERROR:       { showThinking: false, showPlan: true,  showFileCards: true,  showSummary: false, acceptInput: true,  showComplexityBadge: false },
}

const VALID_TRANSITIONS: Partial<Record<ExecutionState, ExecutionState[]>> = {
  IDLE:        ['CLASSIFYING'],
  CLASSIFYING: ['ANALYZING', 'PLANNING', 'EXECUTING', 'IDLE'],   // IDLE when chat detected early
  ANALYZING:   ['PLANNING'],
  PLANNING:    ['EXECUTING'],
  EXECUTING:   ['AUTOFIX', 'DONE', 'ERROR'],
  AUTOFIX:     ['EXECUTING', 'DONE', 'ERROR'],
  DONE:        ['IDLE'],
  ERROR:       ['IDLE'],
}

export class ExecutionStateMachine {
  private _context: ExecutionContext = { state: 'IDLE' }
  private listeners: Array<(ctx: ExecutionContext) => void> = []

  get context(): ExecutionContext {
    return { ...this._context }
  }

  get state(): ExecutionState {
    return this._context.state
  }

  get permissions() {
    return STATE_PERMISSIONS[this._context.state]
  }

  subscribe(listener: (ctx: ExecutionContext) => void): () => void {
    this.listeners.push(listener)
    return () => { this.listeners = this.listeners.filter(l => l !== listener) }
  }

  transition(to: ExecutionState, patch?: Partial<ExecutionContext>): boolean {
    const allowed = VALID_TRANSITIONS[this._context.state] ?? []
    if (!allowed.includes(to)) {
      console.warn(`[StateMachine] Invalid transition: ${this._context.state} → ${to}`)
      return false
    }
    this._context = {
      ...this._context,
      ...patch,
      state: to,
      ...(to === 'IDLE' ? { errorMessage: undefined, currentPhase: undefined } : {}),
      ...(to === 'CLASSIFYING' ? { startedAt: Date.now(), fileCount: 0 } : {}),
    }
    this.listeners.forEach(l => l(this.context))
    return true
  }

  // Convenience: force reset to IDLE regardless of current state (for stop/abort)
  reset(): void {
    this._context = { state: 'IDLE' }
    this.listeners.forEach(l => l(this.context))
  }

  // Map SSE phase_start events to state transitions
  handlePhaseStart(phaseName: string): void {
    const phaseMap: Record<string, ExecutionState> = {
      analyzing:  'ANALYZING',
      planning:   'PLANNING',
      execution:  'EXECUTING',
    }
    const next = phaseMap[phaseName]
    if (!next) return
    this.transition(next, { currentPhase: phaseName })
  }

  // Map SSE phase_done events
  handlePhaseDone(phaseName: string, ok: boolean): void {
    if (!ok && phaseName === 'execution') {
      this.transition('ERROR')
    }
    // Phase completions don't trigger transitions themselves —
    // we wait for the next phase_start or 'done'/'error' events.
  }
}

// Singleton — shared across the whole app
export const executionMachine = new ExecutionStateMachine()
