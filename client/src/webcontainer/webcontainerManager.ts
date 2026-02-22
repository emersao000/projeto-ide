import type { WebContainer, FileSystemTree } from '@webcontainer/api'
import { eventBus, IDE_EVENTS } from '../core/eventBus'

class WebContainerManager {
  private instance: WebContainer | null = null
  private ready = false
  private initPromise: Promise<void> | null = null

  async init(): Promise<void> {
    if (this.initPromise) return this.initPromise

    this.initPromise = this._init()
    return this.initPromise
  }

  private async _init(): Promise<void> {
    try {
      const { WebContainer } = await import('@webcontainer/api')
      this.instance = await WebContainer.boot()
      this.ready = true
      console.log('[WebContainer] Booted successfully')
    } catch (err) {
      console.error('[WebContainer] Failed to boot:', err)
      throw err
    }
  }

  get isReady(): boolean {
    return this.ready
  }

  get container(): WebContainer | null {
    return this.instance
  }

  async mountFiles(files: FileSystemTree): Promise<void> {
    if (!this.instance) throw new Error('WebContainer not initialized')
    await this.instance.mount(files)
  }

  async writeFile(path: string, content: string): Promise<void> {
    if (!this.instance) throw new Error('WebContainer not initialized')
    await this.instance.fs.writeFile(path, content)
    eventBus.emit(IDE_EVENTS.FILE_UPDATED, { path, content })
  }

  async readFile(path: string): Promise<string> {
    if (!this.instance) throw new Error('WebContainer not initialized')
    return await this.instance.fs.readFile(path, 'utf-8')
  }

  async mkdir(path: string): Promise<void> {
    if (!this.instance) throw new Error('WebContainer not initialized')
    await this.instance.fs.mkdir(path, { recursive: true })
  }

  async readdir(path: string): Promise<string[]> {
    if (!this.instance) throw new Error('WebContainer not initialized')
    return await this.instance.fs.readdir(path)
  }

  async deleteFile(path: string): Promise<void> {
    if (!this.instance) throw new Error('WebContainer not initialized')
    // rm supports files and folders; keep it safe for files
    await this.instance.fs.rm(path, { recursive: true, force: true } as any)
    eventBus.emit(IDE_EVENTS.FILE_DELETED, { path })
  }

  onServerReady(callback: (port: number, url: string) => void): void {
    this.instance?.on('server-ready', callback)
  }

  onError(callback: (error: Error) => void): void {
    this.instance?.on('error', ({ message }) => callback(new Error(message)))
  }
}

export const webcontainerManager = new WebContainerManager()
