import { useIdeStore } from '../store/ideStore'
import { updateProjectSnapshot } from './snapshotManager'

// FileWatcher
// -----------------------------------------------------------------------------
// Keeps project snapshot in sync as files change.

class FileWatcher {
  private unsub: (() => void) | null = null

  start() {
    if (this.unsub) return

    let lastFileCount = 0
    this.unsub = useIdeStore.subscribe((state: any) => {
      const fileCount = Object.keys(state.files).length
      if (fileCount === 0) return
      if (fileCount !== lastFileCount || state.activeFile) {
        lastFileCount = fileCount
        updateProjectSnapshot(state.files, state.activeFile)
      }
    })
  }

  stop() {
    this.unsub?.()
    this.unsub = null
  }
}

export const fileWatcher = new FileWatcher()
