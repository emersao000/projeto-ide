/**
 * useDepsInstaller
 *
 * Two triggers:
 * 1. DEP_MISSING event → install the specific missing package immediately
 * 2. AI_FILE_CHANGE on package.json → diff old vs new deps, install what's new
 */
import { useEffect, useRef, useCallback } from 'react'
import { eventBus, IDE_EVENTS } from '../core/eventBus'
import { webcontainerManager } from '../webcontainer/webcontainerManager'
import { processManager } from '../webcontainer/processManager'
import { useAgentStore } from '../store/agentStore'
import { useIdeStore } from '../store/ideStore'
import type { FileChange } from '../types/ai'

export type DepInstallStatus =
  | { pkg: string; state: 'installing' }
  | { pkg: string; state: 'done' }
  | { pkg: string; state: 'failed'; error: string }

export function useDepsInstaller(
  onStatus?: (status: DepInstallStatus) => void
) {
  const { addLog } = useAgentStore()
  const installing = useRef<Set<string>>(new Set())
  const queue = useRef<string[]>([])
  const isRunning = useRef(false)
  const lastPkgJson = useRef<string>('')

  const installOne = useCallback(async (pkg: string) => {
    if (!webcontainerManager.isReady) {
      addLog({ agent: 'debugger', type: 'error', content: `WebContainer não pronto para instalar ${pkg}` })
      return
    }

    installing.current.add(pkg)
    addLog({ agent: 'debugger', type: 'action', content: `📦 Instalando ${pkg}...` })
    onStatus?.({ pkg, state: 'installing' })
    eventBus.emit(IDE_EVENTS.DEP_INSTALLING, { pkg })

    eventBus.emit(IDE_EVENTS.TERMINAL_OUTPUT, {
      id: 'deps',
      data: `\r\n\x1b[33m$ npm install ${pkg}\x1b[0m\r\n`,
    })

    try {
      const container = webcontainerManager.container!
      const proc = await container.spawn('npm', ['install', pkg])

      proc.output.pipeTo(new WritableStream({
        write(chunk) {
          eventBus.emit(IDE_EVENTS.TERMINAL_OUTPUT, { id: 'deps', data: chunk })
        },
      }))

      const exitCode = await proc.exit

      if (exitCode === 0) {
        installing.current.delete(pkg)
        addLog({ agent: 'debugger', type: 'result', content: `✅ ${pkg} instalado` })
        onStatus?.({ pkg, state: 'done' })
        eventBus.emit(IDE_EVENTS.DEP_INSTALLED, { pkg })
        eventBus.emit(IDE_EVENTS.TERMINAL_OUTPUT, {
          id: 'deps', data: `\x1b[32m✓ ${pkg} instalado com sucesso\x1b[0m\r\n`,
        })
        await restartDevServer()
      } else {
        throw new Error(`npm install saiu com código ${exitCode}`)
      }
    } catch (err) {
      const msg = (err as Error).message
      installing.current.delete(pkg)
      addLog({ agent: 'debugger', type: 'error', content: `❌ Falha ao instalar ${pkg}: ${msg}` })
      onStatus?.({ pkg, state: 'failed', error: msg })
      eventBus.emit(IDE_EVENTS.DEP_FAILED, { pkg, error: msg })
      eventBus.emit(IDE_EVENTS.TERMINAL_OUTPUT, {
        id: 'deps', data: `\x1b[31m✗ Falha: ${pkg}: ${msg}\x1b[0m\r\n`,
      })
    }
  }, [addLog, onStatus])

  const processQueue = useCallback(async () => {
    if (isRunning.current) return
    isRunning.current = true
    while (queue.current.length > 0) {
      const pkg = queue.current.shift()!
      await installOne(pkg)
      await new Promise(r => setTimeout(r, 400))
    }
    isRunning.current = false
  }, [installOne])

  const enqueue = useCallback((pkg: string) => {
    if (installing.current.has(pkg) || queue.current.includes(pkg)) return
    queue.current.push(pkg)
    processQueue()
  }, [processQueue])

  // Trigger 1: explicit missing package error
  useEffect(() => {
    const unsub = eventBus.on<{ pkg: string }>(IDE_EVENTS.DEP_MISSING, ({ pkg }) => enqueue(pkg))
    return unsub
  }, [enqueue])

  // Trigger 2: AI wrote package.json — diff and install new deps proactively
  useEffect(() => {
    const unsub = eventBus.on<FileChange>(IDE_EVENTS.AI_FILE_CHANGE, (change) => {
      if (change.path !== 'package.json' && !change.path.endsWith('/package.json')) return
      if (!change.content) return

      try {
        const newPkg = JSON.parse(change.content)
        const allNew: Record<string, string> = {
          ...(newPkg.dependencies ?? {}),
          ...(newPkg.devDependencies ?? {}),
        }

        // Parse previous package.json from store
        const prevContent = lastPkgJson.current
        const prevPkg = prevContent ? JSON.parse(prevContent) : {}
        const allPrev: Record<string, string> = {
          ...(prevPkg.dependencies ?? {}),
          ...(prevPkg.devDependencies ?? {}),
        }

        lastPkgJson.current = change.content

        // Skip built-in packages that don't need installing
        const BUILT_IN = new Set(['react', 'react-dom', 'typescript', 'vite',
          '@vitejs/plugin-react', 'tailwindcss', 'postcss', 'autoprefixer'])

        // Find packages that are new (not in previous)
        const toInstall = Object.keys(allNew).filter(
          p => !allPrev[p] && !BUILT_IN.has(p)
        )

        if (toInstall.length > 0) {
          addLog({ agent: 'debugger', type: 'action',
            content: `📦 Novos pacotes em package.json: ${toInstall.join(', ')}` })
          toInstall.forEach(p => enqueue(p))
        }
      } catch { /* invalid JSON, skip */ }
    })

    // Init lastPkgJson from current store
    const currentPkg = useIdeStore.getState().files['package.json'] ?? ''
    lastPkgJson.current = currentPkg

    return unsub
  }, [enqueue, addLog])

  return { installPackage: enqueue }
}

async function restartDevServer() {
  eventBus.emit(IDE_EVENTS.TERMINAL_OUTPUT, {
    id: 'deps', data: '\r\n\x1b[36m↻ Reiniciando dev server...\x1b[0m\r\n',
  })
  processManager.kill('dev-server').catch(() => {})
  await new Promise(r => setTimeout(r, 800))
  processManager.startDevServer().catch(console.error)
}
