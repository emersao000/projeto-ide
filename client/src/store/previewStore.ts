import { create } from 'zustand'

type PreviewStatus = 'idle' | 'loading' | 'ready' | 'error'

interface PreviewState {
  url: string | null
  status: PreviewStatus
  isVisible: boolean
  port: number | null

  setUrl: (url: string) => void
  setStatus: (status: PreviewStatus) => void
  setPort: (port: number) => void
  setVisible: (visible: boolean) => void
  toggle: () => void
}

export const usePreviewStore = create<PreviewState>((set) => ({
  url: null,
  status: 'idle',
  isVisible: true,
  port: null,

  setUrl: (url) => set({ url }),
  setStatus: (status) => set({ status }),
  setPort: (port) => set({ port }),
  setVisible: (isVisible) => set({ isVisible }),
  toggle: () => set(state => ({ isVisible: !state.isVisible })),
}))
