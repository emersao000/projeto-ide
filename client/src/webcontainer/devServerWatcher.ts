import { webcontainerManager } from './webcontainerManager'
import { usePreviewStore } from '../store/previewStore'
import { eventBus, IDE_EVENTS } from '../core/eventBus'

class DevServerWatcher {
  private watching = false

  start(): void {
    if (this.watching) return
    this.watching = true

    webcontainerManager.onServerReady((port, url) => {
      console.log(`[DevServer] Ready on port ${port}: ${url}`)
      usePreviewStore.getState().setUrl(url)
      usePreviewStore.getState().setStatus('ready')
      eventBus.emit(IDE_EVENTS.DEVSERVER_READY, { port, url })
    })

    webcontainerManager.onError((err) => {
      console.error('[DevServer] Error:', err)
      usePreviewStore.getState().setStatus('error')
    })
  }

  stop(): void {
    this.watching = false
  }
}

export const devServerWatcher = new DevServerWatcher()
