import { useState, useCallback } from 'react'
import { webcontainerManager } from '../webcontainer/webcontainerManager'
import { buildFileSystemTree, writeFilesToContainer, buildFileTree } from '../webcontainer/fileSystem'
import { processManager } from '../webcontainer/processManager'
import { devServerWatcher } from '../webcontainer/devServerWatcher'
import { useIdeStore } from '../store/ideStore'
import { usePreviewStore } from '../store/previewStore'

type ContainerState = 'idle' | 'booting' | 'installing' | 'starting' | 'ready' | 'error'

export function useWebContainer() {
  const [containerState, setContainerState] = useState<ContainerState>('idle')
  const [error, setError] = useState<string | null>(null)

  const { files, setFileTree } = useIdeStore()
  const { setStatus: setPreviewStatus } = usePreviewStore()

  const loadTemplate = useCallback(async (templateId: string) => {
    try {
      setContainerState('booting')
      setPreviewStatus('loading')

      // Fetch template files from server
      const res = await fetch(`/api/templates/${templateId}/files`)
      const data = await res.json()
      const templateFiles: Record<string, string> = data.files

      // Update store
      useIdeStore.getState().setFiles(templateFiles)
      setFileTree(buildFileTree(templateFiles))

      if (!webcontainerManager.isReady) {
        console.warn('[WC] WebContainer not ready, skipping mount')
        setContainerState('ready')
        return
      }

      // Mount files into container
      setContainerState('installing')
      const tree = buildFileSystemTree(templateFiles)
      await webcontainerManager.mountFiles(tree)

      // Install dependencies
      const exitCode = await processManager.installDeps()
      if (exitCode !== 0) throw new Error(`npm install failed with code ${exitCode}`)

      // Start dev server
      setContainerState('starting')
      devServerWatcher.start()
      await processManager.startDevServer()

      setContainerState('ready')
    } catch (err) {
      const msg = (err as Error).message
      setError(msg)
      setContainerState('error')
      setPreviewStatus('error')
    }
  }, [setFileTree, setPreviewStatus])

  const writeFile = useCallback(async (path: string, content: string) => {
    useIdeStore.getState().updateFile(path, content)

    if (webcontainerManager.isReady) {
      await webcontainerManager.writeFile(path, content)
    }
  }, [])

  const syncFiles = useCallback(async (newFiles: Record<string, string>) => {
    if (!webcontainerManager.isReady) return

    await writeFilesToContainer(newFiles)
    setFileTree(buildFileTree({ ...files, ...newFiles }))
  }, [files, setFileTree])

  return {
    containerState,
    error,
    isReady: webcontainerManager.isReady,
    loadTemplate,
    writeFile,
    syncFiles,
  }
}
