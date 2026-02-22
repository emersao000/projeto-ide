/**
 * useAgentCommands.ts
 *
 * Hook que ouve eventos run_command do agente e os executa no WebContainer.
 * Conecta o loop agêntico do servidor com o terminal real do cliente.
 *
 * Uso no Chat.tsx ou useAI.ts:
 *   const { queueCommand } = useAgentCommands()
 *
 *   // No callback onRunCommand do agentClient:
 *   onRunCommand: (cmd) => queueCommand(cmd)
 */

import { useCallback, useRef } from 'react'
import { useWebContainer } from './useWebContainer'

export function useAgentCommands() {
  const { webcontainerInstance } = useWebContainer()
  const queue = useRef<string[]>([])
  const running = useRef(false)

  const runNext = useCallback(async () => {
    if (running.current || queue.current.length === 0) return
    if (!webcontainerInstance) return

    running.current = true
    const cmd = queue.current.shift()!

    try {
      console.log(`[AgentCommand] Executando: ${cmd}`)

      // Divide em partes: "npm install react-router-dom" → ["npm", "install", "react-router-dom"]
      const parts = cmd.trim().split(/\s+/)
      const [bin, ...args] = parts

      const process = await webcontainerInstance.spawn(bin, args, {
        output: true,
      })

      // Aguarda conclusão (com timeout de 120s para npm install)
      const exitCode = await Promise.race([
        process.exit,
        new Promise<number>((_, reject) =>
          setTimeout(() => reject(new Error('Timeout')), 120_000)
        ),
      ]).catch(() => -1)

      console.log(`[AgentCommand] "${cmd}" concluído com código ${exitCode}`)
    } catch (err) {
      console.error(`[AgentCommand] Erro ao executar "${cmd}":`, err)
    } finally {
      running.current = false
      // Processa próximo da fila
      runNext()
    }
  }, [webcontainerInstance])

  const queueCommand = useCallback((cmd: string) => {
    // Filtra comandos perigosos
    const safe = isSafeCommand(cmd)
    if (!safe) {
      console.warn(`[AgentCommand] Comando bloqueado por segurança: ${cmd}`)
      return
    }

    queue.current.push(cmd)
    runNext()
  }, [runNext])

  return { queueCommand }
}

/**
 * Permite apenas comandos npm/node seguros.
 * Bloqueia rm -rf, git push, curl, wget, etc.
 */
function isSafeCommand(cmd: string): boolean {
  const trimmed = cmd.trim().toLowerCase()

  // Permitidos
  const allowed = [
    /^npm (install|i|run |start|build|test)/,
    /^npx /,
    /^node /,
    /^pnpm (install|run |add)/,
    /^yarn (install|add|run)/,
  ]
  if (allowed.some(r => r.test(trimmed))) return true

  // Bloqueados explicitamente
  const blocked = ['rm ', 'rmdir', 'del ', 'git push', 'curl ', 'wget ', 'chmod', 'sudo']
  if (blocked.some(b => trimmed.includes(b))) return false

  return true
}
