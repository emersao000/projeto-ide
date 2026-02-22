import { create } from 'zustand'
import type { FileNode } from '../webcontainer/fileSystem'
import { memoryStore } from '../core/memoryStore'
import { webcontainerManager } from '../webcontainer/webcontainerManager'

export type UndoEntry =
  | { type: 'update'; path: string; prev: string; next: string; ts: number }
  | { type: 'create'; path: string; next: string; ts: number }
  | { type: 'delete'; path: string; prev: string; ts: number }

type IDEStatus = 'booting' | 'ready' | 'building' | 'error'

interface IdeState {
  status: IDEStatus
  files: Record<string, string>
  fileTree: FileNode[]
  activeFile: string | null
  openFiles: string[]
  selectedTemplate: string | null
  projectName: string

  autopilotEnabled: boolean
  undoStack: UndoEntry[]

  setStatus: (status: IDEStatus) => void
  setFiles: (files: Record<string, string>) => void
  updateFile: (path: string, content: string) => void
  deleteFile: (path: string) => void
  setFileTree: (tree: FileNode[]) => void
  setActiveFile: (path: string | null) => void
  openFile: (path: string) => void
  closeFile: (path: string) => void
  setTemplate: (template: string | null) => void
  setProjectName: (name: string) => void
  setAutopilotEnabled: (enabled: boolean) => void
  undoLast: () => Promise<boolean>
  reset: () => void
}

const INITIAL: Omit<IdeState, keyof {
  setStatus: unknown; setFiles: unknown; updateFile: unknown; deleteFile: unknown;
  setFileTree: unknown; setActiveFile: unknown; openFile: unknown; closeFile: unknown;
  setTemplate: unknown; setProjectName: unknown; reset: unknown
}> = {
  status: 'booting',
  files: {},
  fileTree: [],
  activeFile: null,
  openFiles: [],
  selectedTemplate: null,
  projectName: 'my-app',

  autopilotEnabled: true,
  undoStack: [],
}

export const useIdeStore = create<IdeState>((set, get) => ({
  ...INITIAL,

  setStatus: (status) => set({ status }),

  setFiles: (files) => set({ files }),

  updateFile: (path, content) =>
    set(state => {
      const existed = Object.prototype.hasOwnProperty.call(state.files, path)
      const prev = state.files[path] ?? ''
      const next = content
      const entry: UndoEntry = existed
        ? { type: 'update', path, prev, next, ts: Date.now() }
        : { type: 'create', path, next, ts: Date.now() }
      memoryStore.push({ type: existed ? 'update_file' : 'create_file', path })
      return {
        files: { ...state.files, [path]: content },
        undoStack: [entry, ...(state.undoStack || [])].slice(0, 60),
      }
    }),

  deleteFile: (path) =>
    set(state => {
      const files = { ...state.files }
      const prev = state.files[path] ?? ''
      delete files[path]
      const openFiles = state.openFiles.filter(f => f !== path)
      const activeFile = state.activeFile === path
        ? (openFiles[openFiles.length - 1] ?? null)
        : state.activeFile
      memoryStore.push({ type: 'delete_file', path })
      const entry: UndoEntry = { type: 'delete', path, prev, ts: Date.now() }
      return {
        files,
        openFiles,
        activeFile,
        undoStack: [entry, ...(state.undoStack || [])].slice(0, 60),
      }
    }),

  setFileTree: (fileTree) => set({ fileTree }),

  setActiveFile: (path) => {
    if (path) {
      get().openFile(path)
    }
    set({ activeFile: path })
    memoryStore.setActiveFile(path)
  },

  openFile: (path) =>
    set(state => ({
      openFiles: state.openFiles.includes(path)
        ? state.openFiles
        : [...state.openFiles, path],
      activeFile: path,
    })),

  closeFile: (path) =>
    set(state => {
      const openFiles = state.openFiles.filter(f => f !== path)
      const activeFile = state.activeFile === path
        ? (openFiles[openFiles.length - 1] ?? null)
        : state.activeFile
      return { openFiles, activeFile }
    }),

  setTemplate: (template) => set({ selectedTemplate: template }),

  setProjectName: (projectName) => set({ projectName }),

  setAutopilotEnabled: (autopilotEnabled) => set({ autopilotEnabled }),

  undoLast: async () => {
    const st = get()
    const last = st.undoStack?.[0]
    if (!last) return false

    if (last.type === 'update') {
      set(state => ({
        files: { ...state.files, [last.path]: last.prev },
        undoStack: state.undoStack.slice(1),
      }))
      if (webcontainerManager.isReady) {
        const dir = last.path.split('/').slice(0, -1).join('/')
        if (dir) await webcontainerManager.mkdir(dir).catch(() => {})
        await webcontainerManager.writeFile(last.path, last.prev).catch(() => {})
      }
      return true
    }

    if (last.type === 'create') {
      set(state => {
        const files = { ...state.files }
        delete files[last.path]
        return { files, undoStack: state.undoStack.slice(1) }
      })
      if (webcontainerManager.isReady) {
        await webcontainerManager.deleteFile(last.path).catch(() => {})
      }
      return true
    }

    if (last.type === 'delete') {
      set(state => ({
        files: { ...state.files, [last.path]: last.prev },
        undoStack: state.undoStack.slice(1),
      }))
      if (webcontainerManager.isReady) {
        const dir = last.path.split('/').slice(0, -1).join('/')
        if (dir) await webcontainerManager.mkdir(dir).catch(() => {})
        await webcontainerManager.writeFile(last.path, last.prev).catch(() => {})
      }
      return true
    }

    return false
  },

  reset: () => set({ ...INITIAL, status: 'ready' }),
}))
