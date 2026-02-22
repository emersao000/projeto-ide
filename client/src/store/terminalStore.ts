import { create } from 'zustand'

interface TerminalState {
  output: string
  history: string[]
  isVisible: boolean

  appendOutput: (data: string) => void
  clear: () => void
  setVisible: (visible: boolean) => void
  toggle: () => void
}

export const useTerminalStore = create<TerminalState>((set) => ({
  output: '',
  history: [],
  isVisible: true,

  appendOutput: (data) =>
    set(state => ({
      output: state.output + data,
    })),

  clear: () => set({ output: '' }),

  setVisible: (isVisible) => set({ isVisible }),

  toggle: () => set(state => ({ isVisible: !state.isVisible })),
}))
