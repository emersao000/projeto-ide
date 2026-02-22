/**
 * useAI — streaming AI hook with RAF-batched React updates
 *
 * Key design decisions:
 * 1. All in-progress data lives in refs (no state mutation per token)
 * 2. React state is updated via requestAnimationFrame — max ~60fps renders
 * 3. Thinking throttled to 150ms updates (was firing on every token)
 * 4. parseSSE processes raw bytes immediately, never waits for \n\n boundaries
 * 5. [FIX] Dep/server messages injected directly into messages[] for true ordering
 * 6. [FIX] Todo list is driven by structured events (plan / plan_update)
 */
import { webcontainerManager } from '../webcontainer/webcontainerManager'
import { buildFileTree } from '../webcontainer/fileSystem'
import { useState, useCallback, useRef, useEffect } from 'react'
import type { ChatMessage, FileChange, FileChatCard, PlanStep, LiveActivity } from '../types/ai'
import { useIdeStore } from '../store/ideStore'
import { executionMachine } from '../core/executionStateMachine'
import { useAgentStore } from '../store/agentStore'
import { eventBus, IDE_EVENTS } from '../core/eventBus'
import { getSession } from '../core/session'
import { memoryStore } from '../core/memoryStore'
import type { AgentType } from '../types/agent'
import { getCollectedErrors } from '../agents/errorCollector'

let msgId = 0

// ─── Raw SSE byte-level parser ───────────────────────────────
async function* streamSSE(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buf = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })

    let boundary = buf.indexOf('\n\n')
    while (boundary !== -1) {
      const block = buf.slice(0, boundary)
      buf = buf.slice(boundary + 2)
      boundary = buf.indexOf('\n\n')

      const eventLine = block.match(/^event:\s*(.+)$/m)
      const dataLine  = block.match(/^data:\s*(.+)$/m)
      if (!eventLine || !dataLine) continue
      try {
        yield { event: eventLine[1].trim(), data: JSON.parse(dataLine[1].trim()) }
      } catch { /* skip malformed JSON */ }
    }
  }
}

function detectLang(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? ''
  const langMap: Record<string, string> = {
    tsx: 'tsx', ts: 'typescript', jsx: 'jsx', js: 'javascript',
    css: 'css', html: 'html', json: 'json', md: 'markdown', yaml: 'yaml',
  }
  return langMap[ext] ?? 'text'
}

function stripImportExtension(p: string): string {
  return p.replace(/\.(tsx?|jsx?|css|json|md)$/i, '')
}

// Best-effort cleanup: when deleting a file, remove obvious imports/usages to avoid broken builds.
function cleanupDeletedReferences(deletedPath: string, allFiles: Record<string, string>): { changed: Record<string, string> } {
  const changed: Record<string, string> = {}
  const deletedNoExt = stripImportExtension(deletedPath)
  const deletedBase = deletedNoExt.split('/').pop() || deletedNoExt

  for (const [path, content] of Object.entries(allFiles)) {
    if (!content) continue
    if (path === deletedPath) continue

    // Cheap pre-check
    if (!content.includes(deletedBase) && !content.includes(deletedNoExt)) continue

    const lines = content.split('\n')
    const next = lines.filter((ln) => {
      const s = ln.trim()
      // Remove import lines referring to the deleted file (relative or absolute-ish)
      if (/^import\s/.test(s) || /^export\s/.test(s)) {
        if (s.includes(deletedNoExt) || s.includes(deletedBase) || s.includes(deletedPath)) return false
      }
      // Remove route entries / JSX usage with the same component name (very best-effort)
      if (deletedBase && (s.includes(`<${deletedBase}`) || s.includes(`${deletedBase} />`) || s.includes(`${deletedBase}/>`))) return false
      return true
    }).join('\n')

    if (next !== content) changed[path] = next
  }

  return { changed }
}

// NOTE: Todo list steps are delivered by the server as structured SSE events
// (event: plan / plan_update). We intentionally avoid brittle plan parsing here.

export function useAI() {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const abortRef = useRef<AbortController | null>(null)

  const { files, updateFile, deleteFile } = useIdeStore()
  const { setRunning, setActiveAgent, setThinking, addLog } = useAgentStore()

  // ─── In-progress message data lives in refs (no re-render per token) ─
  const draftRef = useRef<ChatMessage | null>(null)
  const rafRef   = useRef<number | null>(null)
  const dirtyRef = useRef(false)

  const commitDraft = useCallback(() => {
    rafRef.current = null
    if (!draftRef.current || !dirtyRef.current) return
    dirtyRef.current = false
    const snapshot = { ...draftRef.current }
    setMessages(prev => prev.map(m => m.id === snapshot.id ? snapshot : m))
  }, [])

  const scheduleDraftFlush = useCallback(() => {
    dirtyRef.current = true
    if (rafRef.current !== null) return
    rafRef.current = requestAnimationFrame(commitDraft)
  }, [commitDraft])

  const flushNow = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    if (draftRef.current && dirtyRef.current) {
      dirtyRef.current = false
      const snapshot = { ...draftRef.current }
      setMessages(prev => prev.map(m => m.id === snapshot.id ? snapshot : m))
    }
  }, [])

  const addMessage = useCallback((msg: Omit<ChatMessage, 'id' | 'timestamp'>) => {
    const m: ChatMessage = { ...msg, id: `m${++msgId}`, timestamp: new Date() }
    setMessages(prev => [...prev, m])
    return m.id
  }, [])

  // ─── [FIX 3] Inject dep/server messages directly into messages[] ─────────
  useEffect(() => {
    // Dep installing → add a dep message into messages[]
    const unsubInstalling = eventBus.on<{ pkg: string }>(IDE_EVENTS.DEP_INSTALLING, ({ pkg }) => {
      addMessage({
        role: 'assistant',
        content: '',
        isDepInstall: true,
        depPkg: pkg,
        depState: 'installing',
      } as any)
    })

    // Dep installed → update the existing dep message
    const unsubInstalled = eventBus.on<{ pkg: string }>(IDE_EVENTS.DEP_INSTALLED, ({ pkg }) => {
      setMessages(prev => prev.map(m =>
        (m as any).isDepInstall && (m as any).depPkg === pkg && (m as any).depState === 'installing'
          ? { ...m, depState: 'done', content: '' } as any
          : m
      ))
    })

    // Dep failed → update the existing dep message
    const unsubFailed = eventBus.on<{ pkg: string; error: string }>(IDE_EVENTS.DEP_FAILED, ({ pkg, error }) => {
      setMessages(prev => prev.map(m =>
        (m as any).isDepInstall && (m as any).depPkg === pkg && (m as any).depState === 'installing'
          ? { ...m, depState: 'failed', depError: error } as any
          : m
      ))
    })

    // Server restarting → add server status message
    const unsubRestarting = eventBus.on(IDE_EVENTS.DEP_INSTALLING, () => {
      addMessage({
        role: 'assistant',
        content: '',
        isServerStatus: true,
        serverStatus: 'restarting',
      } as any)
    })

    // Server ready → update the last restarting message
    const unsubReady = eventBus.on(IDE_EVENTS.DEP_INSTALLED, () => {
      setMessages(prev => {
        const last = [...prev].reverse().find(m => (m as any).isServerStatus && (m as any).serverStatus === 'restarting')
        if (!last) return prev
        return prev.map(m => m.id === last.id ? { ...m, serverStatus: 'ready' } as any : m)
      })
    })

    // Command cards (npm/devserver/etc) — injected into messages[] (stage-2)
const cmdMsgById = new Map<string, string>()
const unsubCmdStart = eventBus.on<{ id: string; command: string; args?: string[]; cwd?: string }>(IDE_EVENTS.CMD_START, (p) => {
  const label = `$ ${p.command}${(p.args && p.args.length) ? ' ' + p.args.join(' ') : ''}`
  const mid = addMessage({
    role: 'assistant',
    content: '',
    isCommand: true,
    cmdId: p.id,
    cmdLabel: label,
    cmdState: 'running',
    cmdOutput: '',
  } as any)
  cmdMsgById.set(p.id, mid)
})

const unsubCmdOut = eventBus.on<{ id: string; data: string }>(IDE_EVENTS.CMD_OUTPUT, ({ id, data }) => {
  const mid = cmdMsgById.get(id)
  if (!mid) return
  if (typeof data !== 'string') return
  setMessages(prev => prev.map(m =>
    (m as any).isCommand && (m as any).cmdId === id
      ? ({ ...m, cmdOutput: ((m as any).cmdOutput ?? '') + String(data) } as any)
      : m
  ))
})

const unsubCmdDone = eventBus.on<{ id: string; code: number; error?: string }>(IDE_EVENTS.CMD_DONE, ({ id, code, error }) => {
  const mid = cmdMsgById.get(id)
  if (!mid) return
  setMessages(prev => prev.map(m =>
    (m as any).isCommand && (m as any).cmdId === id
      ? ({ ...m, cmdState: error ? 'error' : 'done', cmdExitCode: code } as any)
      : m
  ))
})

// Phase cards — emitted by server (SSE) and can also be emitted locally (stage-2)
const unsubPhaseStart = eventBus.on<{ name: string; label?: string }>(IDE_EVENTS.PHASE_START, ({ name, label }) => {
  addMessage({
    role: 'assistant',
    content: '',
    isPhase: true,
    phaseName: label || name,
    phaseState: 'running',
  } as any)
})

const unsubPhaseDone = eventBus.on<{ name: string; ok?: boolean; label?: string }>(IDE_EVENTS.PHASE_DONE, ({ name, ok, label }) => {
  // Update the last matching phase message
  setMessages(prev => {
    const idx = [...prev].reverse().findIndex(m => (m as any).isPhase && (m as any).phaseName === (label || name) && (m as any).phaseState === 'running')
    if (idx === -1) return prev
    const real = prev.length - 1 - idx
    return prev.map((m, i) => i === real ? ({ ...m, phaseState: ok === false ? 'error' : 'done' } as any) : m)
  })
})

return () => {
      unsubCmdStart?.();
      unsubCmdOut?.();
      unsubCmdDone?.();
      unsubPhaseStart?.();
      unsubPhaseDone?.();
      unsubInstalling(); unsubInstalled(); unsubFailed()
      unsubRestarting(); unsubReady()
    }
  }, [addMessage])

  // Autofix → inject result message
  useEffect(() => {
    let runningMsgId: string | null = null

    const unsub = eventBus.on<{ step: string; changes?: FileChange[]; error?: string }>(
      IDE_EVENTS.AUTOFIX_PROGRESS, (p) => {
        if (p.step === 'detected') {
          // Show "Problema encontrado" card IMMEDIATELY, before any fix guards
          if (!runningMsgId) {
            runningMsgId = addMessage({
              role: 'assistant',
              content: '',
              isAutoFix: true,
              autofixRunning: true,
              autofixDetected: true,
              fileChanges: [],
              isStreaming: false,
            } as any)
          }
        } else if (p.step === 'triggered') {
          // Fix actually starting — update or create card
          if (runningMsgId) {
            const rid = runningMsgId
            setMessages(prev => prev.map(m =>
              m.id === rid
                ? { ...m, autofixDetected: false, autofixRunning: true } as any
                : m
            ))
          } else {
            runningMsgId = addMessage({
              role: 'assistant',
              content: '',
              isAutoFix: true,
              autofixRunning: true,
              fileChanges: [],
              isStreaming: false,
            } as any)
          }
        } else if (p.step === 'done' || p.step === 'failed') {
          if (runningMsgId) {
            const rid = runningMsgId
            setMessages(prev => prev.map(m =>
              m.id === rid
                ? { ...m, autofixRunning: false, autofixDetected: false, autofixDone: true, autofixError: p.error, fileChanges: p.changes ?? [] } as any
                : m
            ))
            runningMsgId = null
          } else {
            addMessage({ role: 'assistant', content: '', isAutoFix: true,
              autofixDone: true, autofixError: p.error, fileChanges: p.changes ?? [], isStreaming: false } as any)
          }
        }
      })
    return unsub
  }, [addMessage, setMessages])

  // Screenshot → inject thumbnail into chat
  useEffect(() => {
    // Screenshot automático DESABILITADO.
    // DeepSeek não enxerga imagens, então capturar screenshot a cada execução só polui o chat.
    // Mantemos o event hook aqui apenas como “off switch” caso você queira reativar manualmente no futuro.
    return () => {}
  }, [addMessage])

  
  const sendMessage = useCallback(async (userMsg: string, screenshot?: string) => {
    if (!executionMachine.permissions.acceptInput) return
    const session = getSession()

    addMessage({ role: 'user', content: userMsg })

    // We stream "SAY" text as a sequence of separate assistant messages (one paragraph per message),
    // and file operations as separate compact cards, interleaved in the chat.
    let currentSayId: string | null = null
    const ensureSayMessage = () => {
      if (currentSayId) return currentSayId
      currentSayId = addMessage({
        role: 'assistant',
        content: '',
        isStreaming: true,
        fileChanges: [],
        fileCards: [],
        liveActivities: [],
        plan: [],
        // Do NOT set thinking by default.
        // Empty-string thinking causes the UI to render "Thinking" blocks
        // even for normal chat mode ("Olá", small-talk, etc.).
        thinking: undefined as any,
      })
      draftRef.current = {
        id: currentSayId,
        role: 'assistant',
        content: '',
        isStreaming: true,
        fileChanges: [],
        fileCards: [],
        liveActivities: [],
        plan: [],
        thinking: undefined as any,
        timestamp: new Date(),
      }
      return currentSayId
    }

    const updateMessageById = (id: string, fn: (m: ChatMessage) => ChatMessage) => {
      setMessages(prev => prev.map(m => (m.id === id ? fn(m) : m)))
    }

    const closeCurrentSay = () => {
      if (!currentSayId || !draftRef.current) return
      draftRef.current.isStreaming = false
      flushNow()
      currentSayId = null
      draftRef.current = null
    }

    setIsLoading(true)
    setRunning(true)
    executionMachine.transition('CLASSIFYING', { startedAt: Date.now(), fileCount: 0 })
    abortRef.current = new AbortController()

    let accText = ''
    let displayText = ''
    let lastDisplayLen = 0
    let sayBuf = ''
    let isChatMode = false  // set by server 'mode' event; prevents paragraph splitting in chat
    let isBuildMode = false // true when server sends mode = 'feature' | 'full_app'
    // Pending build summary: stored after 'done', shown after DEVSERVER_READY (or timeout)
    let pendingBuildSummary: { files: { created: string[]; updated: string[]; deleted: string[] }; narrative?: string } | null = null

    // ── Action sentence extraction from thinking ───────────────────────────
    // When the model thinks "Agora vou criar X" / "Vou atualizar Y",
    // we extract these lines and emit them as individual chat bubbles IMMEDIATELY.
    // This gives the real-time "narrative → card" flow the user expects.
    // ── Action sentence extraction DISABLED ───────────────────────────────────
    // Previously extracted "Vou criar X" sentences from thinking and emitted them as
    // separate bubbles. This caused DUPLICATE MESSAGES because the same sentences also
    // appear in the model's text SSE stream. The plan steps (todo list) already convey
    // this information. So: kept for type-compat but never populated.
    const emittedActionSentences = new Set<string>()

    const fcList: FileChange[] = []
    const cardMsgByPath = new Map<string, string>()
    const cardMsgByBase = new Map<string, string>()
    const normPath = (pp: string) => (pp || '').replace(/\\/g, '/').replace(/^\.?\//, '')
    const baseName = (pp: string) => {
      const n = normPath(pp)
      const parts = n.split('/')
      return parts[parts.length - 1] || n
    }

    // ── RAF-batched file_progress accumulator ──────────────────────────────
    // Instead of calling setMessages on every line of code (could be 100+/sec),
    // we buffer content per path and flush in a single RAF frame (~60fps max).
    const fpBuf = new Map<string, string>()  // path → accumulated new content
    let fpRaf: number | null = null
    const flushFileProgress = () => {
      fpRaf = null
      if (fpBuf.size === 0) return
      const snapshot = new Map(fpBuf)
      fpBuf.clear()
      setMessages(prev => prev.map(m => {
        const card = (m as any).fileCards?.[0]
        if (!card?.isStreaming) return m
        const extra = snapshot.get(card.path)
        if (!extra) return m
        return { ...m, fileCards: [{ ...card, content: (card.content ?? '') + extra, isStreaming: true }] } as any
      }))
    }
    const scheduleFileProgress = (path: string, chunk: string) => {
      fpBuf.set(path, (fpBuf.get(path) ?? '') + chunk)
      if (fpRaf === null) fpRaf = requestAnimationFrame(flushFileProgress)
    }
    let plan: PlanStep[] | null = null
    let planExtracted = false
    let planIdx = 0
    let thinkingLast = 0
    let planMessageId: string | null = null

    const ensurePlanMessage = (steps: PlanStep[]) => {
      if (planMessageId) {
        updateMessageById(planMessageId, m => ({ ...m, plan: [...steps] }))
        return
      }
      planMessageId = addMessage({
        role: 'assistant',
        content: '',
        plan: [...steps],
        isStreaming: true,
        timestamp: new Date(),
      } as any)
    }

    const finalizedParagraphs = new Set<string>() // dedup guard

    const finalizeSayParagraph = (paragraph: string) => {
      const text = paragraph.trim()
      if (!text) return
      // Dedup: never emit the same paragraph twice (caused by thinking→text overlap)
      if (finalizedParagraphs.has(text)) {
        currentSayId = null
        draftRef.current = null
        return
      }
      finalizedParagraphs.add(text)
      // Finalize into its own completed assistant message.
      const id = ensureSayMessage()
      if (draftRef.current) {
        draftRef.current.content = text
        draftRef.current.isStreaming = false
        flushNow()
      } else {
        updateMessageById(id, m => ({ ...m, content: text, isStreaming: false }))
      }
      currentSayId = null
      draftRef.current = null
    }

    const updateStreamingSay = (partial: string) => {
      const text = partial.trimStart()
      if (!text) return
      ensureSayMessage()
      if (!draftRef.current) return
      draftRef.current.content = text
      draftRef.current.isStreaming = true
      scheduleDraftFlush()
    }

    try {
      const BASE = import.meta.env.VITE_SERVER_URL || 'http://localhost:3001'
      const endpoint = '/api/agents/run'
      const memory = memoryStore.get()
      // Build a clean history: only real user/assistant text messages.
      // Exclude file cards, plan cards, autoFix messages, and any message
      // without meaningful text — these pollute the LLM context and can cause
      // the model to hallucinate project context from a previous session.
      const cleanHistory = messages
        .slice(-12)
        .filter(m =>
          (m.role === 'user' || m.role === 'assistant') &&
          m.content?.trim().length > 0 &&
          !m.fileCards?.length &&
          !m.isAutoFix &&
          !m.planSteps?.length
        )
        .slice(-8)
        .map(m => ({ role: m.role, content: m.content }))

      const body = screenshot
        ? { intent: 'improve_ui', message: userMsg, files, sessionId: session.id, screenshot, memory,
            history: cleanHistory }
        : { message: userMsg, files, sessionId: session.id, memory,
            history: cleanHistory }

      const resp = await fetch(`${BASE}${endpoint}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body), signal: abortRef.current.signal,
      })
      if (!resp.body) throw new Error('No stream')

      let stopStream = false
      for await (const { event, data } of streamSSE(resp.body)) {
        switch (event) {
          case 'mode': {
            // Server tells us if this is a chat (conversational) or build response.
            isChatMode = (data as any).mode === 'chat'
            isBuildMode = ['feature', 'full_app'].includes((data as any).mode)
            const sseMode = (data as any).mode as 'chat' | 'full_app' | 'feature'
            if (isChatMode) {
              // Chat detected early — skip to EXECUTING (no scope analysis shown)
              executionMachine.transition('ANALYZING', { mode: sseMode })
              executionMachine.transition('PLANNING',  { mode: sseMode })
              executionMachine.transition('EXECUTING', { mode: sseMode })
            }
            break
          }

          case 'plan': {
            const steps = (data as any)?.steps as PlanStep[] | undefined
            if (Array.isArray(steps) && steps.length) {
              plan = steps
              planExtracted = true
              planIdx = 0
              ensurePlanMessage(steps)
            }
            break
          }

          case 'plan_update': {
            const steps = (data as any)?.steps as PlanStep[] | undefined
            if (Array.isArray(steps) && steps.length) {
              plan = steps
              planExtracted = true
              ensurePlanMessage(steps)
              // Close spinner when ALL steps are done
              const allDone = steps.every((s: any) => s.status === 'done' || s.status === 'error')
              if (allDone && planMessageId) {
                updateMessageById(planMessageId, m => ({ ...m, isStreaming: false }))
              }
            }
            break
          }

          
case 'phase_start': {
  const p = data as { name: string; label?: string }
  addMessage({
    role: 'assistant',
    content: '',
    isPhase: true,
    phaseName: p.label || p.name,
    phaseState: 'running',
  } as any)
  executionMachine.handlePhaseStart(p.name)
  break
}

case 'phase_done': {
  const p = data as { name: string; ok?: boolean; label?: string }
  setMessages(prev => {
    const target = (p.label || p.name)
    const idx = [...prev].reverse().findIndex(m => (m as any).isPhase && (m as any).phaseName === target && (m as any).phaseState === 'running')
    if (idx === -1) return prev
    const real = prev.length - 1 - idx
    return prev.map((m, i) => i === real ? ({ ...m, phaseState: p.ok === false ? 'error' : 'done' } as any) : m)
  })
  executionMachine.handlePhaseDone(p.name, p.ok !== false)
  break
}

case 'cmd_start': {
  const c = data as { id: string; label: string }
  addMessage({
    role: 'assistant',
    content: '',
    isCommand: true,
    cmdId: c.id,
    cmdLabel: c.label,
    cmdState: 'running',
    cmdOutput: '',
  } as any)
  break
}

case 'cmd_output': {
  const c = data as { id: string; data: string }
  if (typeof (c as any).data !== 'string') break
  setMessages(prev => prev.map(m =>
    (m as any).isCommand && (m as any).cmdId === c.id
      ? ({ ...m, cmdOutput: ((m as any).cmdOutput ?? '') + String(c.data) } as any)
      : m
  ))
  break
}

case 'cmd_done': {
  const c = data as { id: string; code: number; error?: string }
  setMessages(prev => prev.map(m =>
    (m as any).isCommand && (m as any).cmdId === c.id
      ? ({ ...m, cmdState: c.error ? 'error' : 'done', cmdExitCode: c.code } as any)
      : m
  ))
  break
}

case 'complexity': {
  const c = data as { score: number; maxSteps: number; maxTokens: number }
  // Update context with complexity score so UI can show it
  if (executionMachine.state !== 'IDLE') {
    executionMachine.transition(executionMachine.state, { complexity: c.score })
  }
  break
}

case 'blueprint': {
  const { blueprint } = data as { blueprint: any }
  // Persist product type so future requests know what we're building
  if (blueprint?.appType) {
    memoryStore.setProjectType(blueprint.appType)
  }
  addMessage({
    role: 'assistant',
    content: '',
    isBlueprint: true,
    blueprint,
  } as any)
  break
}

case 'phase': {
  const p = data as { name: string; state: 'running' | 'done' | 'error' }
  let pFound = false
  setMessages(prev => {
    const idx = [...prev].reverse().findIndex(m => (m as any).isPhase && (m as any).phaseName === p.name)
    if (idx === -1) return prev
    pFound = true
    const real = prev.length - 1 - idx
    return prev.map((m, i) => i === real ? ({ ...m, phaseState: p.state } as any) : m)
  })
  if (!pFound && p.state === 'running') {
    addMessage({
      role: 'assistant',
      content: '',
      isPhase: true,
      phaseName: p.name,
      phaseState: 'running',
    } as any)
  }
  break
}

case 'thinking': {
            const raw = (data as { text: string }).text
            // Client-side sanitization: strip complete AND incomplete code blocks.
            let text = String(raw || '').replace(/```[\s\S]*?```/g, '')
            const tks = [...text.matchAll(/```/g)]
            if (tks.length % 2 !== 0) text = text.slice(0, tks[tks.length - 1].index!)
            text = text
              .replace(/<think>[\s\S]*?<\/think>/gi, '')
              .replace(/^\s*"?(?:create|update|delete|file):[^\n]*$/gmi, '')
              .split(/\r?\n/)
              .filter((ln) => {
                const s = ln.trim()
                if (!s) return true
                if (/^(import|export)\b/.test(s)) return false
                if (/^(const|let|var|function|class)\b/.test(s)) return false
                if (/^<\/?[A-Za-z]/.test(s)) return false
                if (/[\/].+\.(tsx?|jsx?|css|html|json|md|yml|yaml)\b/i.test(s)) return false
                const sym = (s.match(/[{}()[\];<>:=]/g) || []).length
                if (sym >= 6) return false
                return true
              })
              .join('\n')
              .replace(/\n{3,}/g, '\n\n')
              .trim()

            setThinking(text)

            // Attach thinking to the current streaming assistant message (draftRef).
            ensureSayMessage()
            if (draftRef.current) {
              draftRef.current.thinking = text

              // Throttle UI updates — thinking can stream rapidly.
              const now = Date.now()
              if (now - thinkingLast >= 150) {
                thinkingLast = now
                scheduleDraftFlush()
              }
            }
            break
          }

          case 'text': {
            const raw = (data as { text: string }).text
            const clean = raw
              .replace(/^```(?:create|update|delete|file):[^\n]*\n?/gm, '')
              .replace(/^```[a-zA-Z]+\n?/gm, '')
              .replace(/^```\s*$/gm, '')

            if (!clean) break

            accText += clean
            // Strip SUMMARY: block (model announcement at top) AND PLAN: block AND final summary markers
            // WITHOUT this, the SUMMARY: text appears as a message AND again as announcement before files
            displayText = stripFinalSummaryBlock(stripSummaryBlock(stripPlanBlock(accText)))

            // No action sentence filtering needed (extractAndEmitActionSentences disabled)
            const filteredDisplay = displayText

            const nextPart = filteredDisplay.slice(lastDisplayLen)
            lastDisplayLen = filteredDisplay.length
            if (!nextPart) break

            sayBuf += nextPart

            if (isChatMode) {
              // CHAT MODE: accumulate everything in a single message (no paragraph splitting)
              updateStreamingSay(sayBuf)
            } else {
              // BUILD MODE: each sentence/paragraph becomes its own chat message bubble.
              // We split on:
              //   1. Double newline (\n\n) — original blank-line boundary
              //   2. Single newline after a complete sentence (ends with . ! ?)
              //      This handles model output like "Vou criar X.\nAgora vou criar Y."
              //      where each announcement sentence should be its own bubble.

              let splitFound = true
              while (splitFound) {
                splitFound = false

                // Priority 1: blank line boundary
                const nnIdx = sayBuf.indexOf('\n\n')
                if (nnIdx !== -1) {
                  const para = sayBuf.slice(0, nnIdx)
                  sayBuf = sayBuf.slice(nnIdx + 2)
                  finalizeSayParagraph(para)
                  splitFound = true
                  continue
                }

                // Priority 2: sentence boundary (`. \n` or `.\n`) — split after completed sentence
                // Only split if there is actual content after the newline (not trailing whitespace)
                const sentenceMatch = sayBuf.match(/^(.*?[.!?])\n(.)/s)
                if (sentenceMatch) {
                  const para = sentenceMatch[1]
                  const rest = sayBuf.slice(para.length + 1) // skip the \n
                  sayBuf = rest
                  finalizeSayParagraph(para)
                  splitFound = true
                  continue
                }
              }

              if (sayBuf.trim().length) {
                updateStreamingSay(sayBuf)
              } else {
                if (draftRef.current && (draftRef.current.content ?? '').trim().length === 0) {
                  closeCurrentSay()
                }
              }
            }
            break
          }

          case 'file_open': {
            // ─── CRITICAL FIX: flush any pending narrative text BEFORE the file card ───
            // Without this, the "Vou criar X..." text stays in the streaming bubble
            // and the file card appears visually detached below it.
            if (sayBuf.trim().length) {
              finalizeSayParagraph(sayBuf)
              sayBuf = ''
              lastDisplayLen = displayText.length
            }
            closeCurrentSay() // close streaming bubble so file card is clearly separate

            const info = data as { type: FileChange['type']; path: string }
            const openCard = {
              type: info.type,
              path: normPath(info.path),
              content: '',
              baseContent: info.type === 'update' ? (useIdeStore.getState().files[normPath(info.path)] ?? '') : undefined,
              isStreaming: true,
              language: detectLang(normPath(info.path)),
            } as any

            const mid = addMessage({
              role: 'assistant',
              content: '',
              fileCards: [openCard],
              isStreaming: false,
            } as any)
            cardMsgByPath.set(normPath(info.path), mid)
            cardMsgByBase.set(baseName(info.path), mid)

            // Step progress comes from server-driven plan_update events.

            addLog({ agent: 'builder', type: 'action', content: `${info.type} ${normPath(info.path)}` })
            break
          }

          case 'file_progress': {
            const prog = data as any
            const chunk = typeof prog?.content === 'string' ? prog.content : (typeof prog?.line === 'string' ? prog.line : '')
            if (!prog || !chunk) break
            const path = normPath(prog.path)
            // RAF-batched: accumulate content per path, single setMessages per frame
            scheduleFileProgress(path, chunk)
            break
          }

          case 'file_change': {
            const change = data as FileChange
            fcList.push(change)

            const mid = cardMsgByPath.get(normPath(change.path)) || cardMsgByBase.get(baseName(change.path))
            if (mid) cardMsgByPath.set(normPath(change.path), mid)

            const base = (useIdeStore.getState().files[normPath(change.path)] ?? '')
            const changedLines = (change.type === 'update' && change.content)
              ? (() => {
                  const a = (base ?? '').split('\n')
                  const b = (change.content ?? '').split('\n')
                  const out: number[] = []
                  const n = Math.max(a.length, b.length)
                  for (let i = 0; i < n; i++) if ((a[i] ?? '') !== (b[i] ?? '')) out.push(i + 1)
                  return out.slice(0, 400)
                })()
              : undefined

            const doneCard = {
              type: change.type,
              path: normPath(change.path),
              content: change.content,
              baseContent: change.type === 'update' ? base : undefined,
              changedLines,
              isStreaming: false,
              language: detectLang(change.path),
            } as any

            if (mid) {
              updateMessageById(mid, m => ({ ...m, fileCards: [doneCard] } as any))
            } else {
              addMessage({ role: 'assistant', content: '', fileCards: [doneCard] } as any)
            }

            // Track in memory (persists across reloads)
            memoryStore.push({
              type: change.type === 'create' ? 'create_file' : change.type === 'delete' ? 'delete_file' : 'update_file',
              path: normPath(change.path),
            })

            // Apply to store + WebContainer
            if (change.type !== 'delete' && change.content) {
              updateFile(normPath(change.path), change.content)
              const updated = { ...useIdeStore.getState().files, [change.path]: change.content }
              useIdeStore.getState().setFileTree(buildFileTree(updated))
              if (webcontainerManager.isReady) {
                const dir = change.path.split('/').slice(0, -1).join('/')
                if (dir) webcontainerManager.mkdir(dir).catch(() => {})
                webcontainerManager.writeFile(change.path, change.content).catch(console.error)
              }
              eventBus.emit(IDE_EVENTS.AI_FILE_CHANGE, change)
            } else if (change.type === 'delete') {
              deleteFile(normPath(change.path))
              const remaining = { ...useIdeStore.getState().files }
              delete remaining[change.path]
              const { changed } = cleanupDeletedReferences(change.path, remaining)
              for (const [p, c] of Object.entries(changed)) {
                updateFile(p, c)
                if (webcontainerManager.isReady) webcontainerManager.writeFile(p, c).catch(() => {})
              }
              useIdeStore.getState().setFileTree(buildFileTree(useIdeStore.getState().files))
              if (webcontainerManager.isReady) webcontainerManager.deleteFile(normPath(change.path)).catch(() => {})
            }
            break
          }

          case 'done': {
            const payload: any = data || {}

            // Flush any remaining text buffer into its own message.
            if (sayBuf.trim().length) {
              if (isChatMode) {
                // In chat mode the entire response is one message — finalize it now
                const id = ensureSayMessage()
                if (draftRef.current) {
                  draftRef.current.content = sayBuf.trim()
                  draftRef.current.isStreaming = false
                  flushNow()
                } else {
                  updateMessageById(id, m => ({ ...m, content: sayBuf.trim(), isStreaming: false }))
                }
                currentSayId = null
                draftRef.current = null
              } else {
                finalizeSayParagraph(sayBuf)
              }
              sayBuf = ''
            }

            // Suggestions mode: show options + wait for confirmation click.
            if (Array.isArray(payload.suggestions) && payload.suggestions.length) {
              addMessage({
                role: 'assistant',
                content: payload.intro || 'Sugestões (clique para aplicar):',
                suggestions: payload.suggestions,
              } as any)
            }

            // ── Build Summary: delay until DEVSERVER_READY (or 25s timeout) ──
            // In chat mode: NEVER show the summary card.
            // In build mode: hold it until the dev server is ready so the user
            // sees the summary only when the app is actually running.
            if (isBuildMode && payload.summary && typeof payload.summary === 'object') {
              pendingBuildSummary = {
                files: payload.summary as { created: string[]; updated: string[]; deleted: string[] },
                narrative: payload.narrative,
              }

              const flushPendingSummary = () => {
                if (!pendingBuildSummary) return
                const { files, narrative } = pendingBuildSummary
                pendingBuildSummary = null
                const total = (files.created?.length ?? 0) + (files.updated?.length ?? 0) + (files.deleted?.length ?? 0)
                if (total === 0) return

                // ── DEDUP FIX: remove any text-only messages that are part of the narrative.
                // The model streams its closing summary text as regular chat bubbles,
                // then the server also sends it as payload.narrative in the 'done' event.
                // Without this, the summary text appears twice (raw bubble + green card).
                if (narrative && narrative.trim().length > 0) {
                  const narrativeLines = narrative.trim().split('\n')
                    .map(l => l.trim().replace(/^[-•*]\s+/, '').toLowerCase())
                    .filter(l => l.length > 10)

                  setMessages(prev => prev.filter(msg => {
                    if (msg.role !== 'assistant') return true
                    if ((msg as any).isStreaming) return true
                    if ((msg as any).isSummary || (msg as any).isAutoFix || (msg as any).isDepInstall
                      || (msg as any).isCommand || (msg as any).isPhase || (msg as any).isServerStatus
                      || (msg as any).isBlueprint || (msg as any).isScreenshot) return true
                    if ((msg.fileCards?.length ?? 0) > 0 || (msg.plan?.length ?? 0) > 0) return true

                    const msgText = (msg.content ?? '').trim()
                    if (!msgText || msgText.length < 10) return true

                    // Check if this message's content overlaps significantly with the narrative
                    const msgLines = msgText.split('\n')
                      .map(l => l.trim().replace(/^[-•*]\s+/, '').toLowerCase())
                      .filter(l => l.length > 10)

                    const overlapCount = msgLines.filter(ml =>
                      narrativeLines.some(nl => nl.includes(ml.slice(0, 40)) || ml.includes(nl.slice(0, 40)))
                    ).length

                    // If >50% of message lines overlap with narrative, it's a dupe → remove
                    if (msgLines.length > 0 && overlapCount / msgLines.length > 0.5) return false
                    return true
                  }))
                }

                addMessage({
                  role: 'assistant',
                  content: '',
                  isSummary: true,
                  summary: files,
                  narrative,
                } as any)
              }

              // Listen for dev server ready
              const unsubReady = eventBus.on(IDE_EVENTS.DEVSERVER_READY, () => {
                unsubReady()
                clearTimeout(fallbackTimer)
                flushPendingSummary()
              })
              // Fallback: show after 25s even if devserver never fires (e.g. no npm install needed)
              const fallbackTimer = setTimeout(() => {
                unsubReady()
                flushPendingSummary()
              }, 25_000)
            } else if (!isBuildMode && payload.summary && typeof payload.summary === 'string' && payload.summary.trim()) {
              // Backwards compatibility: string summary in chat mode
              addMessage({ role: 'assistant', content: payload.summary.trim() })
            }

            // Persist build summary to memory
            if (payload.summary && typeof payload.summary === 'object') {
              const s = payload.summary as { created?: string[]; updated?: string[]; deleted?: string[] }
              const parts: string[] = []
              if (s.created?.length) parts.push(`Created: ${s.created.slice(0, 4).join(', ')}`)
              if (s.updated?.length) parts.push(`Updated: ${s.updated.slice(0, 4).join(', ')}`)
              if (parts.length) memoryStore.setSummary(parts.join(' | '))
            }
            executionMachine.transition('DONE')
            stopStream = true
            break
          }

          case 'error': {
            const msg = `❌ Erro: ${(data as { message: string }).message}`
            addMessage({ role: 'assistant', content: msg })
            executionMachine.transition('ERROR', { errorMessage: (data as any).message })
            stopStream = true
            break
          }
        }
        if (stopStream) break
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        addMessage({ role: 'assistant', content: `❌ Erro: ${(err as Error).message}` })
        eventBus.emit(IDE_EVENTS.AI_ERROR, err)
      }
    } finally {
      closeCurrentSay()
      // Close plan spinner if still open
      if (planMessageId) {
        updateMessageById(planMessageId, m => ({ ...m, isStreaming: false }))
      }
      // Flush any pending file progress
      if (fpRaf !== null) { cancelAnimationFrame(fpRaf); fpRaf = null; flushFileProgress() }
      setIsLoading(false); setRunning(false); setThinking('')
      abortRef.current = null
      // Ensure machine returns to IDLE after any terminal state
      if (['DONE', 'ERROR', 'EXECUTING', 'PLANNING', 'ANALYZING', 'CLASSIFYING', 'AUTOFIX'].includes(executionMachine.state)) {
        executionMachine.reset()
      }
    }
  }, [isLoading, messages, files, addMessage, updateFile, deleteFile, setRunning, setActiveAgent, setThinking,
      addLog, scheduleDraftFlush, flushNow])

  const stop = useCallback(() => {
    abortRef.current?.abort()
    if (draftRef.current) { draftRef.current.isStreaming = false; flushNow() }
    setIsLoading(false); setRunning(false)
    executionMachine.reset()
  }, [setRunning, flushNow])

  const clear = useCallback(() => setMessages([]), [])
  return { messages, isLoading, sendMessage, stop, clear }
}

function stripSummaryBlock(text: string): string {
  // Strip the SUMMARY: block at the top of the model's response (build mode announcement).
  // Without this, the summary text appears TWICE: once as the SUMMARY: block content,
  // and again as the announcement sentence the model repeats before the file blocks.
  const idx = text.indexOf('SUMMARY:')
  if (idx < 0) return text

  const after = text.slice(idx)
  // The SUMMARY: block ends at a double newline (before PLAN: or first file block)
  const endMatch = after.match(/^SUMMARY:[^\n]*\n([\s\S]*?)(\n\n|(?=PLAN:)|$)/)
  if (endMatch) {
    const blockLen = endMatch[0].length
    return (text.slice(0, idx) + text.slice(idx + blockLen)).trimStart()
  }

  // Fallback: remove from SUMMARY: to end of paragraph
  const nl2 = after.indexOf('\n\n')
  if (nl2 !== -1) {
    return (text.slice(0, idx) + text.slice(idx + nl2 + 2)).trimStart()
  }

  return text
}

function stripPlanBlock(text: string): string {
  // Remove ALL PLAN: blocks from the text (server suppresses them, this is a client-side backup).
  // Handles double-newline terminators and numbered-list blocks with no trailing blank line.
  let result = text
  let safety = 0

  while (safety++ < 5) {
    const idx = result.indexOf('PLAN:')
    if (idx < 0) break

    const before = result.slice(0, idx)
    const after  = result.slice(idx)

    // Strategy 1: double newline terminator
    const m1 = after.match(/^PLAN:[^\n]*\n((?:[\s\S]*?\n)*?)(\n|$)/)
    if (m1) {
      result = (before + result.slice(idx + m1[0].length)).trimStart()
      continue
    }

    // Strategy 2: consume until first non-numbered, non-blank, non-indented line
    const lines = after.split('\n')
    let consumed = 1 // skip "PLAN:" line
    for (let i = 1; i < lines.length; i++) {
      const l = lines[i]
      if (l.trim() === '' || /^\d+\.\s+/.test(l) || /^\s{2,}/.test(l)) {
        consumed++
      } else {
        break
      }
    }
    result = (before + lines.slice(consumed).join('\n')).trimStart()
  }

  return result
}

function stripFinalSummaryBlock(text: string): string {
  // Some models may still output a final "✅" summary or "O que foi ..." section.
  // The UI generates a separate Summary message, so we remove these from the main bubble.
  const markers = [
    '\n✅',
    '\n**O que foi criado',
    '\n**O que foi ajustado',
    '\nO que foi criado',
    '\nO que foi ajustado',
    '\nComo usar:',
  ]
  let cut = -1
  for (const m of markers) {
    const idx = text.indexOf(m)
    if (idx >= 0) cut = cut === -1 ? idx : Math.min(cut, idx)
  }
  if (cut >= 0) return text.slice(0, cut).trimEnd()
  return text
}

function extractPackagesFromPlan(plan: PlanStep[]): string[] {
  const pkgs = new Set<string>()
  for (const step of plan) {
    const text = (step as any).text ?? (step as any).label ?? ''
    const t = String(text).toLowerCase()
    // Matches: "instalar react-router-dom", "install zustand", "add shadcn" etc.
    const re = /(install|instalar|adicionar|add)\s+([@\w][@\w./-]{1,60})/gi
    let m: RegExpExecArray | null
    while ((m = re.exec(String(text))) !== null) {
      const pkg = m[2]
      // Skip obvious non-packages
      if (pkg.includes('/') && !pkg.startsWith('@')) continue
      pkgs.add(pkg)
    }
    // Also support inline backticks: `react-router-dom`
    const bt = String(text).match(/`([^`]{2,60})`/g) || []
    bt.forEach(s => {
      const pkg = s.replace(/`/g, '').trim()
      if (pkg && /^[A-Za-z0-9@][A-Za-z0-9@._/-]*$/.test(pkg)) pkgs.add(pkg)
    })
  }
  return [...pkgs]
}
