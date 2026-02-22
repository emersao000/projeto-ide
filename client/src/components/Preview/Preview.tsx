import { useRef, useCallback, useEffect, useState, type ReactNode } from 'react'
import { usePreviewStore } from '../../store/previewStore'
import { previewManager } from '../../webcontainer/previewManager'
import { eventBus, IDE_EVENTS } from '../../core/eventBus'
import { webcontainerManager } from '../../webcontainer/webcontainerManager'
import {
  RefreshCw, ExternalLink, Loader2, Monitor, Tablet, Smartphone,
  MonitorSmartphone, Globe, AlertCircle,
} from 'lucide-react'

function extractErr(raw: string) {
  const clean = raw.split('\n').map(l => l.replace(/\x1b\[[0-9;]*m/g, '').trim()).filter(Boolean)
  const i = clean.findIndex(l => /^[×✘x]\s|\[ERROR\]|^error TS|SyntaxError:|TypeError:/.test(l))
  return clean.slice(i >= 0 ? i : 0, i >= 0 ? i + 8 : 6).join('\n')
}

export function Preview() {
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const { url, status } = usePreviewStore()
  const [wcAvailable] = useState(() => webcontainerManager.isReady)
  const [rErr, setRErr] = useState<string | null>(null)
  const [bErr, setBErr] = useState<string | null>(null)
  const [fixing, setFixing] = useState(false)
  const [device, setDevice] = useState<'desktop'|'tablet'|'mobile'>('desktop')

  useEffect(() => { previewManager.setIframe(iframeRef.current) }, [])

  useEffect(() => {
    const h = (ev: MessageEvent) => {
      if (!ev.data?.__ideBridge) return
      const { type, data } = ev.data
      if (type === 'error') {
        setRErr(data.message); setFixing(true)
        eventBus.emit(IDE_EVENTS.IFRAME_ERROR, { message: data.message, stack: data.stack })
        setTimeout(() => setFixing(false), 8000)
      }
      if (type === 'console_error') eventBus.emit(IDE_EVENTS.IFRAME_CONSOLE, { message: data.message })
      if (type === 'screenshot' && data?.base64) eventBus.emit(IDE_EVENTS.SCREENSHOT_CAPTURED, { base64: data.base64 })
    }
    window.addEventListener('message', h)
    return () => window.removeEventListener('message', h)
  }, [])

  useEffect(() => eventBus.on<{ error: string }>(IDE_EVENTS.ERROR_DETECTED, ({ error }) => {
    setBErr(extractErr(error)); setFixing(true)
  }), [])
  useEffect(() => eventBus.on(IDE_EVENTS.AI_DONE, () => {
    setBErr(null); setRErr(null)
    setTimeout(() => { if (iframeRef.current?.src) previewManager.reload() }, 800)
  }), [])
  useEffect(() => eventBus.on(IDE_EVENTS.AUTOFIX_DONE, () => {
    setFixing(false); setBErr(null); setRErr(null)
    setTimeout(() => { if (iframeRef.current?.src) previewManager.reload() }, 1000)
  }), [])

  const reload = useCallback(() => { setRErr(null); setBErr(null); setFixing(false); previewManager.reload() }, [])

  const devBtns = [
    { id: 'desktop' as const, icon: <Monitor size={13} /> },
    { id: 'tablet'  as const, icon: <Tablet size={13} /> },
    { id: 'mobile'  as const, icon: <Smartphone size={13} /> },
  ]

  return (
    <div className="flex flex-col h-full bg-hover">
      {/* Toolbar */}
      <div className="flex items-center gap-2 h-11 px-3 border-b border-line bg-surface shrink-0">
        <Globe size={13} className="text-ink-4 shrink-0" />

        {/* URL bar */}
        <div className="flex flex-1 items-center gap-2 h-7 px-3 rounded-md bg-panel border border-line min-w-0">
          {status === 'loading' && <Loader2 size={11} className="text-accent shrink-0 spin" />}
          <span className="text-[11px] font-mono text-ink-3 truncate">
            {url || 'Aguardando dev server…'}
          </span>
        </div>

        {/* Device picker */}
        <div className="flex items-center gap-0.5 p-1 bg-panel border border-line rounded-md shrink-0">
          {devBtns.map(b => (
            <button key={b.id} onClick={() => setDevice(b.id)}
              className={`flex items-center justify-center w-6 h-6 rounded transition-colors ${
                device === b.id ? 'bg-surface text-ink shadow-xs' : 'text-ink-3 hover:text-ink-2'
              }`}>
              {b.icon}
            </button>
          ))}
        </div>

        <button onClick={reload} disabled={!url}
          className="w-7 h-7 flex items-center justify-center rounded-md text-ink-3 hover:bg-hover hover:text-ink-2 disabled:opacity-30 transition-colors">
          <RefreshCw size={13} />
        </button>
        {url && (
          <a href={url} target="_blank" rel="noopener noreferrer"
            className="w-7 h-7 flex items-center justify-center rounded-md text-ink-3 hover:bg-hover hover:text-ink-2 transition-colors">
            <ExternalLink size={13} />
          </a>
        )}
      </div>

      {/* Error banners */}
      {bErr && (
        <div className="mx-2.5 mt-2 rounded-lg overflow-hidden border border-red-200 shrink-0">
          <div className="flex items-center gap-2 px-3 py-2 bg-red-50 border-b border-red-200">
            <AlertCircle size={13} className="text-red-500" />
            <span className="text-[11px] font-semibold text-red-800">Erro de compilação</span>
            {fixing && <span className="ml-auto text-[10px] text-red-500 flex items-center gap-1"><Loader2 size={10} className="spin" /> corrigindo…</span>}
          </div>
          <pre className="px-3 py-2 text-[11px] font-mono text-red-900 whitespace-pre-wrap break-all max-h-28 overflow-y-auto bg-red-50/50 m-0">{bErr}</pre>
        </div>
      )}
      {rErr && !bErr && (
        <div className="mx-2.5 mt-2 rounded-lg overflow-hidden border border-amber-200 shrink-0">
          <div className="flex items-center gap-2 px-3 py-2 bg-amber-50 border-b border-amber-200">
            <AlertCircle size={13} className="text-amber-500" />
            <span className="text-[11px] font-semibold text-amber-800">Erro de runtime</span>
            {fixing && <span className="ml-auto text-[10px] text-amber-600 flex items-center gap-1"><Loader2 size={10} className="spin" /> corrigindo…</span>}
          </div>
          <pre className="px-3 py-2 text-[11px] font-mono text-amber-900 whitespace-pre-wrap break-all max-h-24 overflow-y-auto bg-amber-50/50 m-0">{rErr}</pre>
        </div>
      )}

      {/* Iframe / placeholder */}
      <div className="flex-1 min-h-0 relative p-2.5">
        {!url && (
          <div className="absolute inset-2.5 flex flex-col items-center justify-center bg-surface rounded-lg border border-line">
            {!wcAvailable ? <NoWC /> : status === 'loading' ? <Loading /> : <Idle />}
          </div>
        )}
        {url && (
          <div className="absolute inset-2.5 flex items-center justify-center">
            {device === 'desktop'
              ? <div className="w-full h-full overflow-hidden rounded-lg border border-line bg-surface shadow-xs">
                  <iframe ref={iframeRef} src={url} title="Preview" className="w-full h-full border-0"
                    sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals" />
                </div>
              : <DeviceFrame kind={device}>
                  <iframe ref={iframeRef} src={url} title="Preview" className="w-full h-full border-0"
                    sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals" />
                </DeviceFrame>
            }
          </div>
        )}
      </div>
    </div>
  )
}

function DeviceFrame({ kind, children }: { kind: 'tablet'|'mobile'; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null)
  useEffect(() => {
    if (!ref.current) return
    const o = new ResizeObserver(es => {
      const e = es[0]; if (!e) return
      const { width: aw, height: ah } = e.contentRect
      const bw = kind === 'tablet' ? 768 : 390
      const bh = kind === 'tablet' ? 1024 : 844
      const asp = bw / bh
      let h = Math.min(ah - 48, kind === 'tablet' ? 900 : 800)
      let w = h * asp
      if (w > aw - 80) { w = aw - 80; h = w / asp }
      setDims({ w: Math.round(Math.max(w, 240)), h: Math.round(Math.max(h, 400)) })
    })
    o.observe(ref.current)
    return () => o.disconnect()
  }, [kind])

  return (
    <div ref={ref} className="w-full h-full flex items-center justify-center">
      {dims && (
        <div className="relative shrink-0" style={{
          width: dims.w, height: dims.h,
          background: '#18181b',
          borderRadius: kind === 'tablet' ? 24 : 40,
          border: '1.5px solid #3f3f46',
          boxShadow: '0 20px 60px rgba(0,0,0,0.3)',
        }}>
          <div className="absolute inset-3 bg-surface overflow-hidden" style={{ borderRadius: kind === 'tablet' ? 14 : 30 }}>
            <div className="h-6 bg-panel border-b border-line flex items-center justify-center">
              <span className="text-[10px] font-mono text-ink-3">{kind === 'tablet' ? '768px' : '390px'}</span>
            </div>
            <div style={{ height: 'calc(100% - 24px)' }}>{children}</div>
          </div>
        </div>
      )}
    </div>
  )
}

function Loading() {
  const [step, setStep] = useState(0)
  const steps = ['Montando arquivos…','Instalando dependências…','Iniciando servidor…','Quase pronto…']
  useEffect(() => { const t = setInterval(() => setStep(p => Math.min(p + 1, 3)), 3000); return () => clearInterval(t) }, [])
  return (
    <>
      <div className="w-11 h-11 rounded-xl bg-accent-bg flex items-center justify-center mb-3">
        <Loader2 size={20} className="text-accent spin" />
      </div>
      <p className="text-[13px] font-medium text-ink mb-1">Preparando ambiente</p>
      <p className="text-[12px] text-ink-3">{steps[step]}</p>
    </>
  )
}

function Idle() {
  return (
    <>
      <div className="w-11 h-11 rounded-xl bg-hover flex items-center justify-center mb-3">
        <MonitorSmartphone size={20} className="text-ink-4" />
      </div>
      <p className="text-[13px] font-medium text-ink-2 mb-1">Preview aqui</p>
      <p className="text-[12px] text-ink-3">Crie algo no chat para ver</p>
    </>
  )
}

function NoWC() {
  const [v, setV] = useState('http://localhost:5174')
  const { setUrl, setStatus } = usePreviewStore()
  const open = () => { if (v.startsWith('http')) { setUrl(v); setStatus('ready') } }
  return (
    <>
      <div className="w-11 h-11 rounded-xl bg-amber-100 flex items-center justify-center mb-3">
        <AlertCircle size={20} className="text-amber-600" />
      </div>
      <p className="text-[13px] font-medium text-ink mb-1">Preview manual</p>
      <p className="text-[12px] text-ink-2 mb-3">Cole a URL do dev server</p>
      <div className="flex gap-2">
        <input value={v} onChange={e => setV(e.target.value)} onKeyDown={e => e.key === 'Enter' && open()}
          className="w-52 px-3 py-1.5 rounded-md border border-line text-[12px] font-mono text-ink bg-surface outline-none focus:border-accent transition-colors" />
        <button onClick={open} className="px-3 py-1.5 rounded-md bg-accent text-white text-[12px] font-medium hover:bg-accent-2 transition-colors">
          Abrir
        </button>
      </div>
    </>
  )
}
