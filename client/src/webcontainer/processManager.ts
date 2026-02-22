import type { WebContainerProcess } from '@webcontainer/api'
import { webcontainerManager } from './webcontainerManager'
import { eventBus, IDE_EVENTS } from '../core/eventBus'

export class ProcessManager {
  private processes = new Map<string, WebContainerProcess>()

  async spawn(
    id: string,
    command: string,
    args: string[] = [],
    options?: { cwd?: string; env?: Record<string, string> }
  ): Promise<WebContainerProcess> {
    const container = webcontainerManager.container
    if (!container) throw new Error('WebContainer not initialized')

    const existing = this.processes.get(id)
    if (existing) {
      existing.kill()
      this.processes.delete(id)
    }

    const process = await container.spawn(command, args, options)
    this.processes.set(id, process)

    eventBus.emit(IDE_EVENTS.CMD_START, { id, command, args, cwd: options?.cwd, ts: Date.now() })

    // Pipe output to terminal
    process.output.pipeTo(
      new WritableStream({
        write(data) {
          eventBus.emit(IDE_EVENTS.TERMINAL_OUTPUT, { id, data })
          eventBus.emit(IDE_EVENTS.CMD_OUTPUT, { id, data, ts: Date.now() })
        },
      })
    )



    ;(async () => {
      try {
        const code = await process.exit
        eventBus.emit(IDE_EVENTS.CMD_DONE, { id, code, ts: Date.now() })
      } catch (e) {
        eventBus.emit(IDE_EVENTS.CMD_DONE, { id, code: -1, error: (e as Error).message, ts: Date.now() })
      }
    })()
    return process
  }

  async kill(id: string): Promise<void> {
    const process = this.processes.get(id)
    if (process) {
      process.kill()
      this.processes.delete(id)
    }
  }

  async installDeps(): Promise<number> {
    const container = webcontainerManager.container
    if (!container) throw new Error('WebContainer not initialized')

    const process = await this.spawn('npm-install', 'npm', ['install'])
    return process.exit
  }

  async startDevServer(): Promise<void> {
    await this.spawn('dev-server', 'npm', ['run', 'dev'])
  }

  isRunning(id: string): boolean {
    return this.processes.has(id)
  }

  killAll(): void {
    for (const [, process] of this.processes) {
      process.kill()
    }
    this.processes.clear()
  }
}

export const processManager = new ProcessManager()
