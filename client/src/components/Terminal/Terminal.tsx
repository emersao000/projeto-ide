import { useEffect, useRef, useState, useCallback } from 'react'
import { Terminal as XTerm } from 'xterm'
import { FitAddon } from 'xterm-addon-fit'
import { useTerminalStore } from '../../store/terminalStore'
import { eventBus, IDE_EVENTS } from '../../core/eventBus'
import { webcontainerManager } from '../../webcontainer/webcontainerManager'
import { Trash2, TerminalIcon, Activity, AlertTriangle, ChevronRight } from 'lucide-react'
import 'xterm/css/xterm.css'

type Tab = 'terminal' | 'output' | 'problems'
interface Out  { ts: Date; level: 'info'|'warn'|'error'; text: string }
interface Prob { file: string; line?: number; msg: string; sev: 'error'|'warning' }

export function Terminal() {
  const [tab, setTab]   = useState<Tab>('terminal')
  const [inp, setInp]   = useState('')
  const [outs, setOuts] = useState<Out[]>([])
  const [probs, setProbs] = useState<Prob[]>([])
  const cRef = useRef<HTMLDivElement>(null)
  const tRef = useRef<XTerm | null>(null)
  const fRef = useRef<FitAddon | null>(null)
  const { clear } = useTerminalStore()

  useEffect(() => {
    if (!cRef.current || tRef.current) return
    const term = new XTerm({
      theme: {
        background: '#f8f8f9', foreground: '#0f0f11', cursor: '#6366f1',
        selectionBackground: '#e0e7ff',
        black: '#1e1e2e', red: '#cc2929', green: '#137a30', yellow: '#a16207',
        blue: '#3730a3', magenta: '#6d28d9', cyan: '#0e7490', white: '#52525c',
        brightBlack: '#71717a', brightRed: '#dc2626', brightGreen: '#16a34a',
        brightYellow: '#ca8a04', brightBlue: '#4f46e5', brightMagenta: '#7c3aed',
        brightCyan: '#0891b2', brightWhite: '#0f0f11',
      },
      fontFamily: "'JetBrains Mono', monospace",
      fontSize: 12, lineHeight: 1.6, cursorBlink: true, convertEol: true, scrollback: 5000,
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(cRef.current)
    fit.fit()
    tRef.current = term
    fRef.current = fit
    term.writeln('\x1b[34m⚡ Terminal pronto\x1b[0m')
    term.writeln('\x1b[90mDigite comandos abaixo.\x1b[0m')
    term.writeln('')

    const u1 = eventBus.on(IDE_EVENTS.TERMINAL_OUTPUT, ({ data }: { id: string; data: string }) => {
      term.write(data)
      const txt = data.replace(/\x1b\[[0-9;]*m/g, '').trim()
      if (txt) setOuts(p => [...p.slice(-200), {
        ts: new Date(),
        level: data.includes('error') || data.includes('Error') ? 'error' : data.includes('warn') ? 'warn' : 'info',
        text: txt,
      }])
    })
    const u2 = eventBus.on(IDE_EVENTS.AI_ERROR, (err: unknown) => {
      setProbs(p => [...p, { file: 'unknown', msg: (err as Error).message, sev: 'error' }])
    })
    const ro = new ResizeObserver(() => fit.fit())
    ro.observe(cRef.current!)
    return () => { u1(); u2(); ro.disconnect(); term.dispose(); tRef.current = null }
  }, [])

  const runCmd = useCallback(async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return
    const cmd = inp.trim()
    if (!cmd) return
    setInp('')
    if (!webcontainerManager.isReady) {
      tRef.current?.writeln('\x1b[31m✗ WebContainer não pronto\x1b[0m')
      return
    }
    tRef.current?.writeln(`\x1b[90m$ ${cmd}\x1b[0m`)
    const [bin, ...args] = cmd.split(' ')
    try {
      const proc = await webcontainerManager.container!.spawn(bin, args)
      proc.output.pipeTo(new WritableStream({ write(d) { tRef.current?.write(d) } }))
      const code = await proc.exit
      if (code !== 0) tRef.current?.writeln(`\x1b[31m[exit ${code}]\x1b[0m`)
    } catch (err) {
      tRef.current?.writeln(`\x1b[31m✗ ${(err as Error).message}\x1b[0m`)
    }
  }, [inp])

  const tabs = [
    { id: 'terminal' as Tab, icon: <TerminalIcon size={12} />, label: 'Terminal' },
    { id: 'output'   as Tab, icon: <Activity size={12} />,     label: 'Output',   count: outs.length  },
    { id: 'problems' as Tab, icon: <AlertTriangle size={12} />,label: 'Problemas',count: probs.length },
  ]

  return (
    <div className="flex flex-col h-full bg-panel">
      {/* Tab bar */}
      <div className="flex items-center justify-between h-9 border-b border-line bg-surface shrink-0 px-1">
        <div className="flex items-stretch h-full">
          {tabs.map(t => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={`flex items-center gap-1.5 px-3 h-full text-[12px] font-medium border-b-2 transition-colors ${
                tab === t.id
                  ? 'text-accent border-accent'
                  : 'text-ink-3 border-transparent hover:text-ink-2'
              }`}>
              {t.icon}
              {t.label}
              {t.count !== undefined && t.count > 0 && (
                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                  t.id === 'problems' ? 'bg-red-100 text-red-600' : 'bg-active text-ink-2'
                }`}>{t.count}</span>
              )}
            </button>
          ))}
        </div>
        <button onClick={() => { tRef.current?.clear(); setOuts([]); clear() }}
          className="w-7 h-7 flex items-center justify-center rounded-md text-ink-3 hover:bg-hover hover:text-ink-2 transition-colors mr-1">
          <Trash2 size={13} />
        </button>
      </div>

      {/* XTerm */}
      <div className={`flex-col flex-1 min-h-0 ${tab === 'terminal' ? 'flex' : 'hidden'}`}>
        <div ref={cRef} className="flex-1 min-h-0 px-2 py-1" />
        <div className="flex items-center gap-2 h-9 px-3 border-t border-line bg-surface shrink-0">
          <ChevronRight size={13} className="text-accent shrink-0" />
          <input value={inp} onChange={e => setInp(e.target.value)} onKeyDown={runCmd}
            placeholder="Digite um comando…"
            className="flex-1 bg-transparent text-[12px] font-mono text-ink outline-none placeholder:text-ink-4"
          />
        </div>
      </div>

      {/* Output */}
      {tab === 'output' && (
        <div className="flex-1 min-h-0 overflow-y-auto px-3 py-2 font-mono text-[11px]">
          {outs.length === 0
            ? <p className="text-center text-ink-3 pt-4">Nenhum output ainda.</p>
            : outs.map((o, i) => (
              <div key={i} className={`py-px ${o.level === 'error' ? 'text-red-600' : o.level === 'warn' ? 'text-amber-600' : 'text-ink-2'}`}>
                <span className="text-ink-4 mr-2">{o.ts.toLocaleTimeString()}</span>{o.text}
              </div>
            ))}
        </div>
      )}

      {/* Problems */}
      {tab === 'problems' && (
        <div className="flex-1 min-h-0 overflow-y-auto">
          {probs.length === 0
            ? <div className="flex flex-col items-center justify-center h-full gap-2 text-ink-3">
                <AlertTriangle size={20} className="opacity-30" />
                <p className="text-[12px]">Nenhum problema detectado</p>
              </div>
            : probs.map((p, i) => (
              <div key={i} className={`flex items-start gap-2.5 px-3 py-2.5 border-b border-line ${p.sev === 'error' ? 'bg-red-50' : 'bg-amber-50'}`}>
                <AlertTriangle size={13} className={`shrink-0 mt-0.5 ${p.sev === 'error' ? 'text-red-500' : 'text-amber-500'}`} />
                <div className="flex-1 min-w-0">
                  <p className="text-[12px] text-ink">{p.msg}</p>
                  <p className="text-[11px] font-mono text-ink-3 mt-0.5">{p.file}{p.line ? `:${p.line}` : ''}</p>
                </div>
                <button onClick={() => setProbs(prev => prev.filter((_, j) => j !== i))}
                  className="text-ink-3 hover:text-ink text-base leading-none">×</button>
              </div>
            ))}
        </div>
      )}
    </div>
  )
}
