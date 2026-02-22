import { useEffect, useRef, useState, useCallback } from 'react'
import { Terminal as XTerm } from 'xterm'
import { FitAddon } from 'xterm-addon-fit'
import { useTerminalStore } from '../../store/terminalStore'
import { eventBus, IDE_EVENTS } from '../../core/eventBus'
import { webcontainerManager } from '../../webcontainer/webcontainerManager'
import { Trash2, Terminal as TerminalIcon, Activity, AlertTriangle, ChevronRight } from 'lucide-react'
import { Tabs, TabsList, TabsTrigger, TabsContent, Badge } from '../ui'
import 'xterm/css/xterm.css'

type TabType = 'terminal' | 'output' | 'problems'

interface TerminalOutput {
  timestamp: Date
  level: 'info' | 'warn' | 'error'
  text: string
}

interface Problem {
  file: string
  line?: number
  message: string
  severity: 'error' | 'warning'
}

export function Terminal() {
  const [activeTab, setActiveTab] = useState<TabType>('terminal')
  const [commandInput, setCommandInput] = useState('')
  const [outputs, setOutputs] = useState<TerminalOutput[]>([])
  const [problems, setProblems] = useState<Problem[]>([])
  const containerRef = useRef<HTMLDivElement>(null)
  const terminalRef = useRef<XTerm | null>(null)
  const fitAddonRef = useRef<FitAddon | null>(null)
  const { clear } = useTerminalStore()

  useEffect(() => {
    if (!containerRef.current || terminalRef.current) return
    
    const terminal = new XTerm({
      theme: {
        background: '#1e1e1e',
        foreground: '#cccccc',
        cursor: '#aeafad',
        selectionBackground: '#3a3d41',
        black: '#000000',
        red: '#cd3131',
        green: '#0dbc79',
        yellow: '#e5e510',
        blue: '#2472c8',
        magenta: '#bc3fbc',
        cyan: '#11a8cd',
        white: '#e5e5e5',
        brightBlack: '#666666',
        brightRed: '#f14c4c',
        brightGreen: '#23d18b',
        brightYellow: '#f5f543',
        brightBlue: '#3b8eea',
        brightMagenta: '#d670d6',
        brightCyan: '#29b8db',
        brightWhite: '#e5e5e5',
      },
      fontFamily: "'JetBrains Mono', monospace",
      fontSize: 12,
      lineHeight: 1.6,
      cursorBlink: true,
      convertEol: true,
      scrollback: 5000,
    })

    const fitAddon = new FitAddon()
    terminal.loadAddon(fitAddon)
    terminal.open(containerRef.current)
    fitAddon.fit()
    terminalRef.current = terminal
    fitAddonRef.current = fitAddon

    terminal.writeln('\x1b[34m⚡ Terminal ready\x1b[0m')
    terminal.writeln('\x1b[90mType commands below.\x1b[0m')
    terminal.writeln('')

    const unsubOutput = eventBus.on(IDE_EVENTS.TERMINAL_OUTPUT, ({ data }: { id: string; data: string }) => {
      terminal.write(data)
      const cleanText = data.replace(/\x1b\[[0-9;]*m/g, '').trim()
      if (cleanText) {
        setOutputs(prev => [...prev.slice(-200), {
          timestamp: new Date(),
          level: data.includes('error') || data.includes('Error') ? 'error' : data.includes('warn') ? 'warn' : 'info',
          text: cleanText,
        }])
      }
    })

    const unsubError = eventBus.on(IDE_EVENTS.AI_ERROR, (err: unknown) => {
      setProblems(p => [...p, { 
        file: 'unknown', 
        message: (err as Error).message, 
        severity: 'error' 
      }])
    })

    const resizeObserver = new ResizeObserver(() => fitAddon.fit())
    resizeObserver.observe(containerRef.current!)

    return () => {
      unsubOutput()
      unsubError()
      resizeObserver.disconnect()
      terminal.dispose()
      terminalRef.current = null
    }
  }, [])

  const executeCommand = useCallback(async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return
    const command = commandInput.trim()
    if (!command) return
    
    setCommandInput('')
    
    if (!webcontainerManager.isReady) {
      terminalRef.current?.writeln('\x1b[31m✗ WebContainer not ready\x1b[0m')
      return
    }

    terminalRef.current?.writeln(`\x1b[90m$ ${command}\x1b[0m`)
    const [binary, ...args] = command.split(' ')
    
    try {
      const process = await webcontainerManager.container!.spawn(binary, args)
      process.output.pipeTo(new WritableStream({ 
        write(data) { 
          terminalRef.current?.write(data) 
        } 
      }))
      const exitCode = await process.exit
      if (exitCode !== 0) {
        terminalRef.current?.writeln(`\x1b[31m[exit ${exitCode}]\x1b[0m`)
      }
    } catch (err) {
      terminalRef.current?.writeln(`\x1b[31m✗ ${(err as Error).message}\x1b[0m`)
    }
  }, [commandInput])

  const getLevelColor = (level: TerminalOutput['level']) => {
    switch (level) {
      case 'error': return 'text-red-400'
      case 'warn': return 'text-amber-400'
      default: return 'text-slate-400'
    }
  }

  return (
    <div className="flex flex-col h-full bg-[#1e1e1e] border-t border-[#1e1e1e]">
      <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as TabType)} className="flex flex-col h-full">
        <div className="flex items-center justify-between h-10 border-b border-[#1e1e1e] shrink-0 px-1 bg-[#252526]">
          <TabsList className="gap-0 border-b-0 bg-transparent">
            <TabsTrigger value="terminal" className="border-b-0 data-[state=active]:bg-[#1e1e1e] data-[state=active]:text-[#cccccc] text-[#969696]">
              <TerminalIcon size={14} />
              <span>Terminal</span>
            </TabsTrigger>
            <TabsTrigger value="output" className="border-b-0 data-[state=active]:bg-[#1e1e1e] data-[state=active]:text-[#cccccc] text-[#969696]">
              <Activity size={14} />
              <span>Output</span>
              {outputs.length > 0 && <Badge size="sm" variant="info" className="bg-[#007acc] text-white border-0">{outputs.length}</Badge>}
            </TabsTrigger>
            <TabsTrigger value="problems" className="border-b-0 data-[state=active]:bg-[#1e1e1e] data-[state=active]:text-[#cccccc] text-[#969696]">
              <AlertTriangle size={14} />
              <span>Problems</span>
              {problems.length > 0 && <Badge size="sm" variant="error" className="bg-[#f14c4c] text-white border-0">{problems.length}</Badge>}
            </TabsTrigger>
          </TabsList>
          <button
            onClick={() => {
              terminalRef.current?.clear()
              setOutputs([])
              clear()
            }}
            className="w-7 h-7 flex items-center justify-center rounded-md text-[#969696] hover:bg-[#2a2d2e] hover:text-[#cccccc] transition-colors mr-1">
            <Trash2 size={14} />
          </button>
        </div>

        {/* Terminal Tab */}
        <TabsContent value="terminal" className="flex flex-col flex-1 min-h-0 bg-[#1e1e1e]">
          <div ref={containerRef} className="flex-1 min-h-0 px-2 py-1 bg-[#1e1e1e]" />
          <div className="flex items-center gap-2 h-9 px-3 border-t border-[#1e1e1e] bg-[#252526] shrink-0">
            <ChevronRight size={14} className="text-[#676767] shrink-0" />
            <input
              value={commandInput}
              onChange={e => setCommandInput(e.target.value)}
              onKeyDown={executeCommand}
              placeholder="Type a command…"
              className="flex-1 bg-transparent text-sm font-mono text-[#cccccc] outline-none placeholder:text-[#676767]"
            />
          </div>
        </TabsContent>

        {/* Output Tab */}
        <TabsContent value="output" className="flex-1 min-h-0 overflow-y-auto px-3 py-2 font-mono text-xs bg-[#1e1e1e]">
          {outputs.length === 0
            ? <p className="text-center text-[#8c8c8c] pt-4">No output yet.</p>
            : outputs.map((output, i) => (
              <div key={i} className={getLevelColor(output.level)}>
                <span className="text-[#676767] mr-2">{output.timestamp.toLocaleTimeString()}</span>
                {output.text}
              </div>
            ))}
        </TabsContent>

        {/* Problems Tab */}
        <TabsContent value="problems" className="flex-1 min-h-0 overflow-y-auto bg-[#1e1e1e]">
          {problems.length === 0
            ? <div className="flex flex-col items-center justify-center h-full gap-2 text-[#676767]">
                <AlertTriangle size={24} className="opacity-40" />
                <p className="text-sm">No problems detected</p>
              </div>
            : problems.map((problem, i) => (
              <div
                key={i}
                className={`flex items-start gap-2.5 px-3 py-2.5 border-b border-[#1e1e1e] ${
                  problem.severity === 'error' ? 'bg-[#5a1d1d]/20' : 'bg-[#5a4b1d]/20'
                }`}>
                <AlertTriangle
                  size={14}
                  className={`shrink-0 mt-0.5 ${
                    problem.severity === 'error' ? 'text-red-400' : 'text-yellow-400'
                  }`}
                />
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-[#cccccc]">{problem.message}</p>
                  <p className="text-xs font-mono text-[#8c8c8c] mt-0.5">
                    {problem.file}{problem.line ? `:${problem.line}` : ''}
                  </p>
                </div>
                <button
                  onClick={() => setProblems(prev => prev.filter((_, j) => j !== i))}
                  className="text-[#969696] hover:text-[#cccccc] text-base leading-none">
                  ×
                </button>
              </div>
            ))}
        </TabsContent>
      </Tabs>
    </div>
  )
}
