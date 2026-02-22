import { useEffect, useRef } from 'react'
import { getSession } from '../core/session'
import { useIdeStore } from '../store/ideStore'
import { webcontainerManager } from '../webcontainer/webcontainerManager'
import { eventBus, IDE_EVENTS } from '../core/eventBus'

const WS_URL = import.meta.env.VITE_WS_URL || 'ws://localhost:3001/ws'

/**
 * Persistent WebSocket connection to backend.
 * Handles server-pushed file writes (from agents) and terminal commands (deps install).
 */
export function useServerBridge() {
  const wsRef = useRef<WebSocket | null>(null)
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const session = getSession()

  useEffect(() => {
    let alive = true

    function connect() {
      if (!alive) return
      const ws = new WebSocket(`${WS_URL}?sessionId=${session.id}`)
      wsRef.current = ws

      ws.onopen = () => {
        console.log('[Bridge] WebSocket connected')
        eventBus.emit(IDE_EVENTS.TERMINAL_OUTPUT, { id: 'bridge', data: '\r\n\x1b[32m✓ Backend connected\x1b[0m\r\n' })
      }

      ws.onmessage = async (ev) => {
        try {
          const payload = JSON.parse(ev.data) as {
            type: string
            path?: string
            content?: string
            command?: string
            packages?: string[]
          }

          switch (payload.type) {
            case 'file_write': {
              // Agent wrote a file — apply to WebContainer and store
              if (payload.path && payload.content !== undefined) {
                useIdeStore.getState().updateFile(payload.path, payload.content)
                if (webcontainerManager.isReady) {
                  const dir = payload.path.split('/').slice(0, -1).join('/')
                  if (dir) await webcontainerManager.mkdir(dir).catch(() => {})
                  await webcontainerManager.writeFile(payload.path, payload.content).catch(console.error)
                  eventBus.emit(IDE_EVENTS.AI_FILE_CHANGE, { type: 'update', path: payload.path, content: payload.content })
                }
              }
              break
            }

            case 'file_delete': {
              if (payload.path) {
                useIdeStore.getState().deleteFile(payload.path)
                // Note: WebContainer doesn't expose delete directly; just remove from store
                eventBus.emit(IDE_EVENTS.AI_FILE_CHANGE, { type: 'delete', path: payload.path })
              }
              break
            }

            case 'run_command': {
              // Install packages or run any terminal command in WebContainer
              if (payload.command && webcontainerManager.isReady) {
                const [cmd, ...args] = payload.command.split(' ')
                eventBus.emit(IDE_EVENTS.TERMINAL_OUTPUT, {
                  id: 'bridge',
                  data: `\r\n\x1b[33m$ ${payload.command}\x1b[0m\r\n`,
                })
                const process = await webcontainerManager.container!.spawn(cmd, args)
                process.output.pipeTo(new WritableStream({
                  write(data) {
                    eventBus.emit(IDE_EVENTS.TERMINAL_OUTPUT, { id: 'bridge', data })
                  },
                }))
                const exit = await process.exit
                if (exit === 0) {
                  eventBus.emit(IDE_EVENTS.TERMINAL_OUTPUT, {
                    id: 'bridge',
                    data: `\x1b[32m✓ Installed successfully\x1b[0m\r\n`,
                  })
                } else {
                  eventBus.emit(IDE_EVENTS.TERMINAL_OUTPUT, {
                    id: 'bridge',
                    data: `\x1b[31m✗ Command exited with code ${exit}\x1b[0m\r\n`,
                  })
                }
              }
              break
            }
          }
        } catch (e) {
          console.error('[Bridge] message parse error', e)
        }
      }

      ws.onclose = () => {
        console.log('[Bridge] WebSocket disconnected, reconnecting...')
        if (alive) {
          reconnectTimer.current = setTimeout(connect, 3000)
        }
      }

      ws.onerror = (e) => console.error('[Bridge] WebSocket error', e)
    }

    connect()

    return () => {
      alive = false
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current)
      wsRef.current?.close()
    }
  }, [session.id])

  return wsRef
}
