import { useRef, useCallback } from 'react'
import { usePreviewStore } from '../store/previewStore'
import { previewManager } from '../webcontainer/previewManager'

export function usePreview() {
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const { url, status, isVisible, toggle } = usePreviewStore()

  const setIframeRef = useCallback((el: HTMLIFrameElement | null) => {
    (iframeRef as React.MutableRefObject<HTMLIFrameElement | null>).current = el
    previewManager.setIframe(el)
  }, [])

  const reload = useCallback(() => {
    previewManager.reload()
  }, [])

  const takeScreenshot = useCallback(async () => {
    return previewManager.takeScreenshot()
  }, [])

  return {
    iframeRef,
    setIframeRef,
    url,
    status,
    isVisible,
    toggle,
    reload,
    takeScreenshot,
  }
}
