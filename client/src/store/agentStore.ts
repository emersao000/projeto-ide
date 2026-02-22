import { create } from 'zustand'
import type { AgentType } from '../types/agent'

interface AgentLog {
  id: string
  agent: AgentType
  type: 'thinking' | 'action' | 'result' | 'error'
  content: string
  timestamp: Date
}

interface AgentState {
  activeAgent: AgentType | null
  isRunning: boolean
  logs: AgentLog[]
  currentThinking: string

  setActiveAgent: (agent: AgentType | null) => void
  setRunning: (running: boolean) => void
  addLog: (log: Omit<AgentLog, 'id' | 'timestamp'>) => void
  setThinking: (text: string) => void
  clearLogs: () => void
}

let logIdCounter = 0

export const useAgentStore = create<AgentState>((set) => ({
  activeAgent: null,
  isRunning: false,
  logs: [],
  currentThinking: '',

  setActiveAgent: (activeAgent) => set({ activeAgent }),

  setRunning: (isRunning) => set({ isRunning }),

  addLog: (log) =>
    set(state => ({
      logs: [
        ...state.logs.slice(-99), // Keep last 100
        { ...log, id: `log-${++logIdCounter}`, timestamp: new Date() },
      ],
    })),

  setThinking: (currentThinking) => set({ currentThinking }),

  clearLogs: () => set({ logs: [], currentThinking: '' }),
}))
