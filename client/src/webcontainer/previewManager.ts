import { usePreviewStore } from '../store/previewStore'
import { eventBus, IDE_EVENTS } from '../core/eventBus'
import { captureIframeScreenshot } from '../utils/screenshot'

class PreviewManager {
  private iframeRef: HTMLIFrameElement | null = null

  setIframe(iframe: HTMLIFrameElement | null): void {
    this.iframeRef = iframe
  }

  reload(): void {
    if (this.iframeRef) {
      this.iframeRef.src = this.iframeRef.src
      eventBus.emit(IDE_EVENTS.PREVIEW_RELOAD)
    }
  }

  navigateTo(url: string): void {
    usePreviewStore.getState().setUrl(url)
    if (this.iframeRef) {
      this.iframeRef.src = url
    }
  }

  takeScreenshot(): Promise<string | null> {
    if (!this.iframeRef) return Promise.resolve(null)
    return captureIframeScreenshot(this.iframeRef)
  }
}

export const previewManager = new PreviewManager()
