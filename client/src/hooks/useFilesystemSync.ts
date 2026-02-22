import { useEffect, useRef, useCallback } from 'react'
import { useIdeStore } from '../store/ideStore'
import { getSession } from '../core/session'
import { eventBus, IDE_EVENTS } from '../core/eventBus'
import { memoryStore } from '../core/memoryStore'

const SERVER = import.meta.env.VITE_SERVER_URL || 'http://localhost:3001'

/**
 * Syncs the WebContainer file system to the backend so agents
 * always have an up-to-date view of the project.
 *
 * v2: Also syncs memory fields (projectType, recentFiles, etc.) so the
 * server's sessionMeta is always current, independent of per-request memory.
 */
export function useFilesystemSync() {
  const { files } = useIdeStore()
  const session = getSession()
  const syncDebounce = useRef<ReturnType<typeof setTimeout> | null>(null)

  const syncToServer = useCallback(async (currentFiles: Record<string, string>) => {
    try {
      let templateId: string | undefined
      let stackId: string | undefined
      try { templateId = sessionStorage.getItem('ide-template-id') || undefined } catch {}
      try { stackId = sessionStorage.getItem('ide-stack-id') || templateId || undefined } catch {}

      // Include current memory in every sync so the server always has fresh context
      const mem = memoryStore.get()

      await fetch(`${SERVER}/api/filesystem/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: session.id,
          files: currentFiles,
          templateId,
          stackId,
          // Memory fields
          projectType: mem.projectType,
          projectName: mem.projectName,
          recentFiles: mem.recentFiles,
          lastSummary: mem.summary,
          installedDeps: mem.snapshot?.dependencies,
        }),
      })
    } catch {
      // non-critical, server may be starting up
    }
  }, [session.id])

  // Debounced sync on file changes
  useEffect(() => {
    if (Object.keys(files).length === 0) return
    if (syncDebounce.current) clearTimeout(syncDebounce.current)
    syncDebounce.current = setTimeout(() => syncToServer(files), 600)
    return () => { if (syncDebounce.current) clearTimeout(syncDebounce.current) }
  }, [files, syncToServer])

  // Immediate sync after AI writes files
  useEffect(() => {
    const unsub = eventBus.on(IDE_EVENTS.AI_DONE, () => {
      const latestFiles = useIdeStore.getState().files
      syncToServer(latestFiles)
    })
    return unsub
  }, [syncToServer])

  return { syncToServer }
}

/**
 * Install npm packages via the backend → WebContainer.
 * Returns a promise that resolves when the command was dispatched.
 */
export async function installPackages(packages: string[], dev = false, sessionId: string): Promise<void> {
  await fetch(`${SERVER}/api/deps/install`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, packages, dev }),
  })
}
