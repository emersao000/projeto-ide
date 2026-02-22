// useTerminal.ts
import { useCallback, useRef } from 'react'
import { useTerminalStore } from '../store/terminalStore'

export function useTerminal() {
  const terminalRef = useRef<HTMLDivElement>(null)
  const { output, clear, isVisible, toggle } = useTerminalStore()

  const write = useCallback((data: string) => {
    useTerminalStore.getState().appendOutput(data)
  }, [])

  return { terminalRef, output, write, clear, isVisible, toggle }
}
