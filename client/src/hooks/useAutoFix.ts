import { useCallback, useEffect, useRef } from 'react'
import { eventBus, IDE_EVENTS } from '../core/eventBus'
import { useIdeStore } from '../store/ideStore'
import { useAgentStore } from '../store/agentStore'
import { webcontainerManager } from '../webcontainer/webcontainerManager'
import { getSession } from '../core/session'
import type { FileChange } from '../types/ai'

const MAX_RETRIES = 3
const RETRY_COOLDOWN_MS = 12_000  // don't re-fix same error within 12s
const AGENT_BUSY_WAIT_MS = 3_000  // if agent is busy, retry autofix after 3s

export function useAutoFix(
  enabled: boolean,
  onAutofixMessage?: (msg: { error: string; changes: FileChange[]; success: boolean }) => void,
  isAgentBusy?: () => boolean   // callback to check if the main AI agent is running
) {
  const { files, updateFile } = useIdeStore()
  const { deleteFile } = useIdeStore()
  const { addLog } = useAgentStore()
  const retryCount = useRef(0)
  const lastErrorRef = useRef<string>('')
  const lastFixTime = useRef<number>(0)
  const isFixing = useRef(false)
  const pendingRetryTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const fixError = useCallback(async (errorText: string) => {
    // ── Emit 'detected' IMMEDIATELY so the chat card appears right away ──────
    // This fires before any guards so the user always sees "Problema encontrado"
    const errorKey = errorText.slice(0, 80)
    const isSameErrorKey = errorKey === lastErrorRef.current.slice(0, 80)
    if (!isSameErrorKey && !isFixing.current) {
      eventBus.emit(IDE_EVENTS.AUTOFIX_PROGRESS, { step: 'detected', error: errorText })
    }

    // ── Gap 2: Don't run autofix while the main AI agent is processing ──────
    // This prevents conflicting file writes and confusing UX.
    if (isAgentBusy?.()) {
      // Retry after a delay — by then the agent may have already fixed the issue
      if (pendingRetryTimer.current) clearTimeout(pendingRetryTimer.current)
      pendingRetryTimer.current = setTimeout(() => fixError(errorText), AGENT_BUSY_WAIT_MS)
      return
    }

    // Circuit breaker: same error within cooldown window
    const now = Date.now()
    const isSameError = errorKey === lastErrorRef.current.slice(0, 80)
    if (isSameError && now - lastFixTime.current < RETRY_COOLDOWN_MS) return
    if (isFixing.current) return
    if (retryCount.current >= MAX_RETRIES) {
      addLog({ agent: 'debugger', type: 'error', content: `AutoFix desistiu após ${MAX_RETRIES} tentativas` })
      retryCount.current = 0
      return
    }

    isFixing.current = true
    lastErrorRef.current = errorKey
    lastFixTime.current = now
    retryCount.current++

    addLog({ agent: 'debugger', type: 'action', content: `🔍 Detectei erro, iniciando AutoFix... (tentativa ${retryCount.current}/${MAX_RETRIES})` })
    eventBus.emit(IDE_EVENTS.AUTOFIX_START, { error: errorText })
    eventBus.emit(IDE_EVENTS.AUTOFIX_PROGRESS, { step: 'triggered', error: errorText })

    // Special case: missing module → delegate to useDepsInstaller via event
    // (handles install directly in WebContainer — no server roundtrip)
    const moduleMatch = errorText.match(
      /Cannot find module ['"]([^'"]+)['"]|Failed to resolve import ['"]([^'"]+)['"]/
    )
    if (moduleMatch) {
      const raw = moduleMatch[1] || moduleMatch[2]
      // Resolve to package name (strip subpath: "lucide-react/icons" → "lucide-react")
      const pkg = raw.startsWith('@')
        ? raw.split('/').slice(0, 2).join('/')
        : raw.split('/')[0]

      addLog({ agent: 'debugger', type: 'action', content: `📦 Delegando instalação de ${pkg} ao installer` })
      // useDepsInstaller listens to this event and handles the install
      eventBus.emit(IDE_EVENTS.DEP_MISSING, { pkg })
      isFixing.current = false
      return
    }

    const session = getSession()

    try {
      const response = await fetch(`${import.meta.env.VITE_SERVER_URL || 'http://localhost:3001'}/api/autofix/fix-error`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ error: errorText, files, sessionId: session.id }),
      })

      if (!response.body) throw new Error('No stream')

      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      const changes: FileChange[] = []

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })

        const blocks = buffer.split('\n\n')
        buffer = blocks.pop() ?? ''

        for (const block of blocks) {
          const eventLine = block.match(/^event: (.+)$/m)
          const dataLine = block.match(/^data: (.+)$/m)
          if (!eventLine || !dataLine) continue

          const eventType = eventLine[1].trim()
          let data: Record<string, unknown>
          try { data = JSON.parse(dataLine[1]) } catch { continue }

          if (eventType === 'thinking') {
            const text = (data as { text: string }).text
            addLog({ agent: 'debugger', type: 'thinking', content: text.slice(0, 100) })
            eventBus.emit(IDE_EVENTS.AUTOFIX_PROGRESS, { step: 'thinking', text })
          }

          if (eventType === 'file_change') {
            const change = data as FileChange
            if (change.type !== 'delete' && change.content) {
              // ✅ FIX: Write to WebContainer so dev server picks it up
              updateFile(change.path, change.content)
              if (webcontainerManager.isReady) {
                const dir = change.path.split('/').slice(0, -1).join('/')
                if (dir) await webcontainerManager.mkdir(dir).catch(() => {})
                await webcontainerManager.writeFile(change.path, change.content).catch(console.error)
              }
              changes.push(change)
              addLog({ agent: 'debugger', type: 'action', content: `✏️ Corrigindo ${change.path}` })
              eventBus.emit(IDE_EVENTS.AUTOFIX_PROGRESS, { step: 'file_fixed', path: change.path })
            } else if (change.type === 'delete') {
              deleteFile(change.path)
              if (webcontainerManager.isReady) {
                await webcontainerManager.deleteFile(change.path).catch(() => {})
              }
              changes.push(change)
              addLog({ agent: 'debugger', type: 'action', content: `🗑️ Removendo ${change.path}` })
            }
          }

          if (eventType === 'done') {
            eventBus.emit(IDE_EVENTS.AUTOFIX_DONE, { changes })
            addLog({ agent: 'debugger', type: 'result', content: `✅ AutoFix concluído: ${changes.length} arquivo(s) corrigido(s)` })
            onAutofixMessage?.({ error: errorText, changes, success: true })
            retryCount.current = 0 // reset on success
          }

          if (eventType === 'error') {
            onAutofixMessage?.({ error: errorText, changes, success: false })
          }
        }
      }
    } catch (err) {
      addLog({ agent: 'debugger', type: 'error', content: `AutoFix falhou: ${(err as Error).message}` })
      onAutofixMessage?.({ error: errorText, changes: [], success: false })
    } finally {
      isFixing.current = false
    }
  }, [files, updateFile, addLog, onAutofixMessage])

  // Listen for terminal/build errors
  useEffect(() => {
    const unsub = eventBus.on<{ error: string }>(IDE_EVENTS.ERROR_DETECTED, ({ error }) => {
      if (!enabled) return
      // Small delay to let the terminal accumulate the full error context
      const timer = setTimeout(() => fixError(error), 1500)
      return () => clearTimeout(timer)
    })
    return unsub
  }, [enabled, fixError])

  // Listen for iframe runtime errors (window.onerror via ideBridge)
  useEffect(() => {
    const unsub = eventBus.on<{ message: string; stack?: string }>(IDE_EVENTS.IFRAME_ERROR, ({ message, stack }) => {
      if (!enabled) return
      // Include stack for better autofix context
      const fullError = stack ? `${message}\n${stack}` : message
      fixError(fullError)
    })
    return unsub
  }, [enabled, fixError])

  return { fixError }
}
