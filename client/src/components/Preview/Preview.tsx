import { useRef, useCallback, useEffect, useState, type ReactNode } from 'react'
import { usePreviewStore } from '../../store/previewStore'
import { previewManager } from '../../webcontainer/previewManager'
import { eventBus, IDE_EVENTS } from '../../core/eventBus'
import { webcontainerManager } from '../../webcontainer/webcontainerManager'
import {
  RefreshCw,
  ExternalLink,
  Loader2,
  Monitor,
  Tablet,
  Smartphone,
  Globe,
  AlertCircle,
} from 'lucide-react'
import { Button } from '../ui'

function extractError(raw: string) {
  const cleanLines = raw
    .split('\n')
    .map(line => line.replace(/\x1b\[[0-9;]*m/g, '').trim())
    .filter(Boolean)
  const errorIndex = cleanLines.findIndex(line =>
    /^[×✘x]\s|\[ERROR\]|^error TS|SyntaxError:|TypeError:/.test(line)
  )
  return cleanLines
    .slice(errorIndex >= 0 ? errorIndex : 0, errorIndex >= 0 ? errorIndex + 8 : 6)
    .join('\n')
}

type DeviceType = 'desktop' | 'tablet' | 'mobile'

export function Preview() {
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const { url, status } = usePreviewStore()
  const [isWebContainerAvailable] = useState(() => webcontainerManager.isReady)
  const [runtimeError, setRuntimeError] = useState<string | null>(null)
  const [buildError, setBuildError] = useState<string | null>(null)
  const [isFixing, setIsFixing] = useState(false)
  const [device, setDevice] = useState<DeviceType>('desktop')

  useEffect(() => {
    previewManager.setIframe(iframeRef.current)
  }, [])

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!event.data?.__ideBridge) return
      const { type, data } = event.data

      if (type === 'error') {
        setRuntimeError(data.message)
        setIsFixing(true)
        eventBus.emit(IDE_EVENTS.IFRAME_ERROR, {
          message: data.message,
          stack: data.stack,
        })
        setTimeout(() => setIsFixing(false), 8000)
      }

      if (type === 'console_error') {
        eventBus.emit(IDE_EVENTS.IFRAME_CONSOLE, { message: data.message })
      }

      if (type === 'screenshot' && data?.base64) {
        eventBus.emit(IDE_EVENTS.SCREENSHOT_CAPTURED, { base64: data.base64 })
      }
    }

    window.addEventListener('message', handleMessage)
    return () => window.removeEventListener('message', handleMessage)
  }, [])

  useEffect(() =>
    eventBus.on<{ error: string }>(IDE_EVENTS.ERROR_DETECTED, ({ error }) => {
      setBuildError(extractError(error))
      setIsFixing(true)
    })
  , [])

  useEffect(() =>
    eventBus.on(IDE_EVENTS.AI_DONE, () => {
      setBuildError(null)
      setRuntimeError(null)
      setTimeout(() => {
        if (iframeRef.current?.src) previewManager.reload()
      }, 800)
    })
  , [])

  useEffect(() =>
    eventBus.on(IDE_EVENTS.AUTOFIX_DONE, () => {
      setIsFixing(false)
      setBuildError(null)
      setRuntimeError(null)
      setTimeout(() => {
        if (iframeRef.current?.src) previewManager.reload()
      }, 1000)
    })
  , [])

  const handleReload = useCallback(() => {
    setRuntimeError(null)
    setBuildError(null)
    setIsFixing(false)
    previewManager.reload()
  }, [])

  const deviceButtons = [
    { id: 'desktop' as const, icon: Monitor, label: 'Desktop' },
    { id: 'tablet' as const, icon: Tablet, label: 'Tablet' },
    { id: 'mobile' as const, icon: Smartphone, label: 'Mobile' },
  ]

  return (
    <div className="flex flex-col h-full bg-[#f5f5f2]">
      {/* Toolbar */}
      <div className="flex items-center gap-2 h-12 px-3 border-b border-[#e6e2d6] bg-[#fbfaf7] shrink-0">
        <Globe size={14} className="text-[#8c8579] shrink-0" />

        {/* URL bar */}
        <div className="flex flex-1 items-center gap-2 h-8 px-3 rounded-lg bg-[#f5f5f0] border border-[#e6e2d6] min-w-0">
          {status === 'loading' && (
            <Loader2 size={12} className="text-[#2d2a26] shrink-0 animate-spin" />
          )}
          <span className="text-[10px] font-mono text-[#8c8579] truncate">
            {url || 'Waiting for dev server…'}
          </span>
        </div>

        {/* Device selector */}
        <div className="flex items-center gap-0.5 p-1 bg-[#fbfaf7] border border-[#e6e2d6] rounded-xl shrink-0">
          {deviceButtons.map(({ id, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setDevice(id)}
              title={id.charAt(0).toUpperCase() + id.slice(1)}
              className={`flex items-center justify-center w-7 h-7 rounded-lg transition-colors ${
                device === id
                  ? 'bg-[#efeee8] text-[#2d2a26]'
                  : 'text-[#a6a095] hover:text-[#5c574f]'
              }`}>
              <Icon size={14} />
            </button>
          ))}
        </div>

        <button
          onClick={handleReload}
          disabled={!url}
          className="w-8 h-8 flex items-center justify-center rounded-lg text-[#8c8579] hover:bg-[#efeee8] hover:text-[#2d2a26] transition-all"
        >
          <RefreshCw size={14} />
        </button>

        {url && (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center w-8 h-8 rounded-lg text-[#8c8579] hover:bg-[#efeee8] hover:text-[#2d2a26] transition-all">
            <ExternalLink size={14} />
          </a>
        )}
      </div>

      {/* Error Banners */}
      {buildError && (
        <div className="mx-2 mt-2 rounded-lg overflow-hidden border border-red-200 shrink-0 bg-red-50">
          <div className="flex items-center gap-2 px-3 py-2 border-b border-red-200">
            <AlertCircle size={14} className="text-red-600" />
            <span className="text-xs font-semibold text-red-800">Build Error</span>
            {isFixing && (
              <span className="ml-auto text-xs text-red-600 flex items-center gap-1">
                <Loader2 size={11} className="animate-spin" />
                Fixing…
              </span>
            )}
          </div>
          <pre className="px-3 py-2 text-xs font-mono text-red-900 whitespace-pre-wrap break-all max-h-28 overflow-y-auto bg-red-50 m-0">
            {buildError}
          </pre>
        </div>
      )}

      {runtimeError && !buildError && (
        <div className="mx-2 mt-2 rounded-lg overflow-hidden border border-amber-200 shrink-0 bg-amber-50">
          <div className="flex items-center gap-2 px-3 py-2 border-b border-amber-200">
            <AlertCircle size={14} className="text-amber-600" />
            <span className="text-xs font-semibold text-amber-800">Runtime Error</span>
            {isFixing && (
              <span className="ml-auto text-xs text-amber-700 flex items-center gap-1">
                <Loader2 size={11} className="animate-spin" />
                Fixing…
              </span>
            )}
          </div>
          <pre className="px-3 py-2 text-xs font-mono text-amber-900 whitespace-pre-wrap break-all max-h-24 overflow-y-auto bg-amber-50 m-0">
            {runtimeError}
          </pre>
        </div>
      )}

      {/* Preview Area */}
      <div className="flex-1 min-h-0 relative p-2">
        {!url && (
          <div className="absolute inset-2 flex flex-col items-center justify-center bg-white rounded-lg border border-slate-200">
            {!isWebContainerAvailable ? (
              <PreviewManual />
            ) : status === 'loading' ? (
              <PreviewLoading />
            ) : (
              <PreviewIdle />
            )}
          </div>
        )}

        {url && (
          <div className="absolute inset-2 flex items-center justify-center">
            {device === 'desktop' ? (
              <div className="w-full h-full overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
                <iframe
                  ref={iframeRef}
                  src={url}
                  title="Preview"
                  className="w-full h-full border-0"
                  sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals"
                />
              </div>
            ) : (
              <DeviceFrame type={device}>
                <iframe
                  ref={iframeRef}
                  src={url}
                  title="Preview"
                  className="w-full h-full border-0"
                  sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals"
                />
              </DeviceFrame>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function DeviceFrame({
  type,
  children,
}: {
  type: 'tablet' | 'mobile'
  children: ReactNode
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [dimensions, setDimensions] = useState<{
    width: number
    height: number
  } | null>(null)

  useEffect(() => {
    if (!containerRef.current) return

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (!entry) return

      const { width: containerWidth, height: containerHeight } = entry.contentRect
      const deviceWidth = type === 'tablet' ? 768 : 390
      const deviceHeight = type === 'tablet' ? 1024 : 844
      const aspectRatio = deviceWidth / deviceHeight

      let height = Math.min(
        containerHeight - 48,
        type === 'tablet' ? 900 : 800
      )
      let width = height * aspectRatio

      if (width > containerWidth - 80) {
        width = containerWidth - 80
        height = width / aspectRatio
      }

      setDimensions({
        width: Math.round(Math.max(width, 240)),
        height: Math.round(Math.max(height, 400)),
      })
    })

    resizeObserver.observe(containerRef.current)
    return () => resizeObserver.disconnect()
  }, [type])

  return (
    <div ref={containerRef} className="w-full h-full flex items-center justify-center">
      {dimensions && (
        <div
          className="relative shrink-0 bg-slate-900 border border-slate-700 shadow-2xl flex flex-col"
          style={{
            width: dimensions.width,
            height: dimensions.height,
            borderRadius: type === 'tablet' ? 24 : 40,
          }}>
          <div className="flex-1 min-h-0 overflow-hidden flex flex-col" style={{
            margin: type === 'tablet' ? 12 : 16,
            borderRadius: type === 'tablet' ? 14 : 30,
          }}>
            <div className="h-6 bg-slate-800 border-b border-slate-700 flex items-center justify-center shrink-0">
              <span className="text-xs font-mono text-slate-500">
                {type === 'tablet' ? '768px' : '390px'}
              </span>
            </div>
            <div className="flex-1 min-h-0">{children}</div>
          </div>
        </div>
      )}
    </div>
  )
}

function PreviewLoading() {
  const [step, setStep] = useState(0)
  const steps = [
    'Mounting files…',
    'Installing dependencies…',
    'Starting server…',
    'Almost ready…',
  ]

  useEffect(() => {
    const timer = setInterval(() => {
      setStep((prev) => Math.min(prev + 1, 3))
    }, 3000)
    return () => clearInterval(timer)
  }, [])

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="w-12 h-12 rounded-xl bg-blue-100 flex items-center justify-center">
        <Loader2 size={24} className="text-blue-600 animate-spin" />
      </div>
      <div className="text-center">
        <p className="text-sm font-medium text-slate-900 mb-1">Setting up environment</p>
        <p className="text-xs text-slate-500">{steps[step]}</p>
      </div>
    </div>
  )
}

function PreviewIdle() {
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="w-12 h-12 rounded-xl bg-slate-100 flex items-center justify-center">
        <Globe size={24} className="text-slate-400" />
      </div>
      <div className="text-center">
        <p className="text-sm font-medium text-slate-700 mb-1">Preview here</p>
        <p className="text-xs text-slate-500">Create something in chat to see</p>
      </div>
    </div>
  )
}

function PreviewManual() {
  const [url, setUrl] = useState('http://localhost:5174')
  const { setUrl: setPreviewUrl, setStatus } = usePreviewStore()

  const handleOpen = () => {
    if (url.startsWith('http')) {
      setPreviewUrl(url)
      setStatus('ready')
    }
  }

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="w-12 h-12 rounded-xl bg-yellow-100 flex items-center justify-center">
        <AlertCircle size={24} className="text-yellow-600" />
      </div>
      <div className="text-center">
        <p className="text-sm font-medium text-slate-900 mb-1">Manual Preview</p>
        <p className="text-xs text-slate-600 mb-3">Enter your dev server URL</p>
      </div>
      <div className="flex gap-2">
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleOpen()}
          placeholder="http://localhost:5174"
          className="w-56 px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono text-slate-900 bg-white outline-none focus:ring-2 focus:ring-slate-400 focus:border-transparent"
        />
        <Button size="sm" onClick={handleOpen}>
          Open
        </Button>
      </div>
    </div>
  )
}
