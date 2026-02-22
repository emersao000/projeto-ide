import { useEffect, useState } from 'react'
import { IDELayout } from './components/IDELayout'
import { boot } from './core/boot'
import { useIdeStore } from './store/ideStore'
import { usePreviewStore } from './store/previewStore'
import { useTerminalStore } from './store/terminalStore'
import { buildFileTree, buildFileSystemTree } from './webcontainer/fileSystem'
import { webcontainerManager } from './webcontainer/webcontainerManager'
import { memoryStore } from './core/memoryStore'

type AppState = 'booting' | 'select-template' | 'ready' | 'error'
type SetupStep = 'idle' | 'mounting' | 'installing' | 'starting' | 'done' | 'error'

const TEMPLATES = [
  { id: 'react-ts-tailwind', name: 'React + TypeScript + Tailwind', icon: '⚛️', desc: 'Recomendado' },
  { id: 'vue-ts-tailwind', name: 'Vue 3 + TypeScript + Tailwind', icon: '💚', desc: 'Framework Vue' },
  { id: 'vanilla-js', name: 'Vanilla JavaScript', icon: '🟡', desc: 'HTML, CSS e JS puro' },
]

const STEP_LABELS: Record<SetupStep, string> = {
  idle: '',
  mounting: '📁 Montando arquivos...',
  installing: '📦 Instalando dependências (npm install)...',
  starting: '🚀 Iniciando dev server (npm run dev)...',
  done: '✅ Pronto!',
  error: '❌ Erro',
}

export default function App() {
  const [appState, setAppState] = useState<AppState>('booting')
  const [error, setError] = useState<string | null>(null)
  const [loadingTemplate, setLoadingTemplate] = useState<string | null>(null)
  const [setupStep, setSetupStep] = useState<SetupStep>('idle')
  const [wcAvailable, setWcAvailable] = useState(true)

  const { setFiles, setFileTree, setActiveFile, openFile } = useIdeStore()
  const { setUrl, setStatus: setPreviewStatus } = usePreviewStore()
  const { appendOutput } = useTerminalStore()

  useEffect(() => {
    boot()
      .then((wc) => {
        setWcAvailable(!!wc)
        setAppState('select-template')
      })
      .catch(err => { setError(err.message); setAppState('error') })
  }, [])

  const loadTemplate = async (templateId: string) => {
    setLoadingTemplate(templateId)
    setSetupStep('mounting')

    // ── Reset memory from previous project to avoid context contamination ──
    // Without this, the agent receives projectType/summary/recentFiles from the
    // last project (e.g. "banco digital fintech") and mixes them into the new one.
    memoryStore.reset()

    // Persist template choice for this session so the server-side agents stay stack-aware.
    try {
      sessionStorage.setItem('ide-template-id', templateId)
      // Back-compat + clarity: stack id is the same as template for now.
      sessionStorage.setItem('ide-stack-id', templateId)
    } catch {}

    try {
      const res = await fetch(`/api/templates/${templateId}/files`)
      if (!res.ok) throw new Error(`Servidor retornou ${res.status} — o server está rodando?`)
      const data = await res.json()
      const files: Record<string, string> = data.files

      setFiles(files)
      setFileTree(buildFileTree(files))

      // Open main file
      const mainFile = files['src/App.tsx'] ? 'src/App.tsx'
        : files['src/App.vue'] ? 'src/App.vue'
        : files['src/main.js'] ? 'src/main.js'
        : Object.keys(files)[0]
      if (mainFile) { openFile(mainFile); setActiveFile(mainFile) }

      // ── WebContainer setup ───────────────────────────────────────
      if (wcAvailable && webcontainerManager.isReady) {
        const tree = buildFileSystemTree(files)
        await webcontainerManager.mountFiles(tree)
        appendOutput('\r\n\x1b[1;34m> Arquivos montados no WebContainer\x1b[0m\r\n')

        // npm install
        setSetupStep('installing')
        appendOutput('\x1b[1;33m> npm install\x1b[0m\r\n')

        const installProcess = await webcontainerManager.container!.spawn('npm', ['install'])
        installProcess.output.pipeTo(new WritableStream({
          write(data) { appendOutput(data) }
        }))
        const installExit = await installProcess.exit
        if (installExit !== 0) throw new Error(`npm install falhou (código ${installExit})`)

        // npm run dev
        setSetupStep('starting')
        appendOutput('\r\n\x1b[1;33m> npm run dev\x1b[0m\r\n')

        const devProcess = await webcontainerManager.container!.spawn('npm', ['run', 'dev'])
        devProcess.output.pipeTo(new WritableStream({
          write(data) { appendOutput(data) }
        }))

        // Wait for server-ready event
        webcontainerManager.container!.on('server-ready', (port, url) => {
          appendOutput(`\r\n\x1b[1;32m> Dev server pronto em ${url}\x1b[0m\r\n`)
          setUrl(url)
          setPreviewStatus('ready')
          setSetupStep('done')
        })

      } else {
        // WebContainer not available — show instructions
        appendOutput('\r\n\x1b[1;33m⚠ WebContainer não disponível neste ambiente.\x1b[0m\r\n')
        appendOutput('Para rodar o preview, execute manualmente:\r\n')
        appendOutput('\x1b[90m  cd seu-projeto && npm install && npm run dev\x1b[0m\r\n')
        setSetupStep('done')
      }

      setAppState('ready')
    } catch (err) {
      const msg = (err as Error).message
      setError(msg)
      appendOutput(`\r\n\x1b[1;31m> Erro: ${msg}\x1b[0m\r\n`)
      setSetupStep('error')
      // Still go to ready so user can see the IDE
      setAppState('ready')
    } finally {
      setLoadingTemplate(null)
    }
  }

  if (appState === 'error' && !loadingTemplate) {
    return (
      <div className="min-h-screen bg-surface flex items-center justify-center p-4">
        <div className="text-center max-w-md">
          <div className="w-16 h-16 rounded-2xl bg-red-50 flex items-center justify-center text-4xl mx-auto mb-4 shadow-xs">⚠️</div>
          <h2 className="text-2xl font-bold text-ink mb-2">Falha ao inicializar</h2>
          <p className="text-ink-2 text-sm mb-4">{error}</p>
          <p className="text-ink-3 text-xs mb-6">Verifique se o servidor está rodando em localhost:3001</p>
          <button onClick={() => window.location.reload()} className="px-4 py-2.5 bg-accent text-white rounded-lg text-sm font-medium hover:bg-accent-2 shadow-xs transition-all">
            Tentar novamente
          </button>
        </div>
      </div>
    )
  }

  if (appState === 'booting') {
    return (
      <div className="min-h-screen bg-surface flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-accent to-violet-600 flex items-center justify-center shadow-xs">
            <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
          </div>
          <span className="text-sm text-ink-2 font-medium">Iniciando IDE...</span>
        </div>
      </div>
    )
  }

  if (appState === 'select-template') {
    return (
      <div className="min-h-screen bg-gradient-to-br from-surface via-panel to-surface flex items-center justify-center p-6">
        <div className="w-full max-w-2xl">
          {/* Header */}
          <div className="text-center mb-12">
            <div className="flex items-center justify-center gap-2 mb-6">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-accent to-violet-600 flex items-center justify-center text-xl shadow-card" style={{ boxShadow: '0 4px 12px rgba(99,102,241,0.3)' }}>⚡</div>
              <h1 className="text-3xl font-bold text-ink">IDE No-Code</h1>
            </div>
            <p className="text-ink-2 text-base">Escolha um template para começar seu projeto</p>
          </div>

          {/* Templates grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
            {TEMPLATES.map(t => (
              <button
                key={t.id}
                onClick={() => loadTemplate(t.id)}
                disabled={!!loadingTemplate}
                className="group flex flex-col items-start gap-3 p-6 bg-surface hover:bg-hover border border-line hover:border-accent hover:shadow-card rounded-2xl transition-all text-left disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-surface disabled:hover:border-line disabled:hover:shadow-none"
              >
                {/* Icon and badge */}
                <div className="flex items-center justify-between w-full">
                  <span className="text-4xl shrink-0 group-hover:scale-110 transition-transform">{t.icon}</span>
                  <span className="text-[11px] font-semibold uppercase tracking-wider px-2.5 py-1 rounded-full bg-accent-bg text-accent border border-accent-border">
                    {t.desc}
                  </span>
                </div>

                {/* Content */}
                <div className="flex-1 min-w-0 flex flex-col gap-1">
                  <h3 className="font-semibold text-ink text-sm leading-tight">{t.name}</h3>
                  <p className="text-xs text-ink-3">Perfeito para iniciar seu projeto com este stack</p>
                </div>

                {/* Loading state */}
                {loadingTemplate === t.id && (
                  <div className="w-full">
                    <div className="flex items-center gap-2 mb-2">
                      <div className="w-4 h-4 rounded-full border-2 border-accent border-t-transparent animate-spin" />
                      <span className="text-xs font-medium text-ink-2">{STEP_LABELS[setupStep]}</span>
                    </div>
                    <div className="h-1 bg-panel rounded-full overflow-hidden">
                      <div className="h-full bg-gradient-to-r from-accent to-violet-500 animate-pulse" />
                    </div>
                  </div>
                )}

                {/* Hover indicator */}
                {!loadingTemplate && (
                  <div className="text-accent-2 group-hover:translate-x-1 transition-transform">→</div>
                )}
              </button>
            ))}
          </div>

          {/* Info banner */}
          {!wcAvailable && (
            <div className="p-4 bg-amber-50 border border-amber-100 rounded-xl">
              <div className="flex gap-3">
                <span className="text-lg shrink-0">⚠️</span>
                <div className="flex-1">
                  <p className="text-sm font-medium text-amber-900 mb-1">WebContainer não disponível</p>
                  <p className="text-xs text-amber-700">O preview pode não funcionar automaticamente neste ambiente, mas o editor e chat funcionam normalmente.</p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    )
  }

  return <IDELayout />
}
