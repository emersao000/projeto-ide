// MemoryStore
// -----------------------------------------------------------------------------
// Persistent session memory so the agent never "forgets" what it built.
//
// v2 changes:
//   - Uses localStorage (survives tab reloads) instead of sessionStorage
//   - Tracks recentFiles: last 10 files edited (ordered most-recent first)
//   - Tracks projectType: what kind of product is being built
//   - buildContextSummary() generates a compact string for LLM injection
// -----------------------------------------------------------------------------

export type MemoryActionType =
  | 'create_file'
  | 'update_file'
  | 'delete_file'
  | 'install_dep'
  | 'autofix'
  | 'run_dev'
  | 'other'

export interface MemoryAction {
  type: MemoryActionType
  path?: string
  detail?: string
  ts: number
}

export interface ProjectSnapshot {
  fileCount: number
  keyFiles: string[]
  dependencies: string[]
  activeFile?: string | null
  updatedAt: number
}

export interface SessionMemory {
  projectName?: string
  projectType?: string          // e.g. "SaaS Dashboard", "E-commerce", "Landing Page"
  activeFile?: string | null
  summary?: string
  actions: MemoryAction[]
  recentFiles: string[]         // last 10 files touched, ordered most-recent first
  snapshot?: ProjectSnapshot
  sessionId?: string
  lastBuiltAt?: number
}

const KEY = 'buildercode.session.memory.v2'
const MAX_ACTIONS = 50
const MAX_RECENT_FILES = 10

function safeParse<T>(raw: string | null): T | null {
  if (!raw) return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

function load(): SessionMemory {
  if (typeof localStorage === 'undefined') return { actions: [], recentFiles: [] }
  const parsed = safeParse<SessionMemory>(localStorage.getItem(KEY))
  if (!parsed || !Array.isArray(parsed.actions)) return { actions: [], recentFiles: [] }
  if (!Array.isArray(parsed.recentFiles)) parsed.recentFiles = []
  return parsed
}

function save(mem: SessionMemory) {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(KEY, JSON.stringify(mem))
  } catch {
    try {
      localStorage.removeItem(KEY)
      localStorage.setItem(KEY, JSON.stringify(mem))
    } catch { /* ignore */ }
  }
}

let state: SessionMemory = load()

export const memoryStore = {
  get(): SessionMemory {
    return state
  },

  reset() {
    state = { actions: [], recentFiles: [] }
    save(state)
  },

  setSessionId(sessionId: string) {
    state.sessionId = sessionId
    save(state)
  },

  setProjectName(projectName: string) {
    state.projectName = projectName
    save(state)
  },

  setProjectType(projectType: string) {
    state.projectType = projectType
    save(state)
  },

  setActiveFile(activeFile: string | null) {
    state.activeFile = activeFile
    if (state.snapshot) state.snapshot.activeFile = activeFile
    if (activeFile) this.touchFile(activeFile)
    save(state)
  },

  setSummary(summary: string) {
    state.summary = summary
    save(state)
  },

  setSnapshot(snapshot: ProjectSnapshot) {
    state.snapshot = snapshot
    save(state)
  },

  /** Touch a file path — adds to front of recentFiles, deduplicating */
  touchFile(path: string) {
    if (!path) return
    const prev = state.recentFiles.filter(f => f !== path)
    state.recentFiles = [path, ...prev].slice(0, MAX_RECENT_FILES)
    save(state)
  },

  push(action: Omit<MemoryAction, 'ts'> & { ts?: number }) {
    const a: MemoryAction = { ...action, ts: action.ts ?? Date.now() }
    state.actions = [a, ...(state.actions || [])].slice(0, MAX_ACTIONS)
    if (a.path && (a.type === 'create_file' || a.type === 'update_file')) {
      this.touchFile(a.path)
    }
    state.lastBuiltAt = Date.now()
    save(state)
  },

  /**
   * Generates a compact context string to inject into LLM prompts.
   * Tells the model: what type of project, what was recently worked on,
   * so features are always integrated — not created in isolation.
   */
  buildContextSummary(): string {
    const lines: string[] = []
    if (state.projectType) lines.push(`Project type: ${state.projectType}`)
    if (state.projectName) lines.push(`Project name: ${state.projectName}`)
    if (state.summary) lines.push(`Last build summary: ${state.summary}`)
    if (state.recentFiles.length > 0) {
      lines.push(`Recently edited (most recent first): ${state.recentFiles.slice(0, 8).join(', ')}`)
    }
    const recentActions = (state.actions || [])
      .slice(0, 5)
      .filter(a => a.path)
      .map(a => `${a.type.replace('_', ' ')} ${a.path}`)
    if (recentActions.length > 0) lines.push(`Recent actions: ${recentActions.join(' → ')}`)
    if (state.snapshot?.dependencies?.length) {
      lines.push(`Installed deps: ${state.snapshot.dependencies.slice(0, 8).join(', ')}`)
    }
    return lines.join('\n')
  },
}
