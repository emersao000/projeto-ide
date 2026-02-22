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
      <div className="min-h-screen bg-gray-950 flex items-center justify-center text-white">
        <div className="text-center max-w-md">
          <div className="text-5xl mb-4">⚠️</div>
          <h2 className="text-xl font-semibold mb-2">Falha ao inicializar</h2>
          <p className="text-gray-400 text-sm mb-4">{error}</p>
          <p className="text-gray-600 text-xs mb-4">Verifique se o servidor está rodando em localhost:3001</p>
          <button onClick={() => window.location.reload()} className="px-4 py-2 bg-blue-600 rounded-lg text-sm hover:bg-blue-700">
            Tentar novamente
          </button>
        </div>
      </div>
    )
  }

  if (appState === 'booting') {
    return (
      <div className="min-h-screen bg-gray-950 flex items-center justify-center">
        <div className="flex items-center gap-3 text-white">
          <div className="w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
          <span className="text-sm text-gray-400">Iniciando IDE...</span>
        </div>
      </div>
    )
  }

  if (appState === 'select-template') {
    return (
      <div className="min-h-screen bg-gray-950 flex items-center justify-center p-6">
        <div className="w-full max-w-lg">
          <div className="text-center mb-8">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-500 to-violet-600 mx-auto mb-4 flex items-center justify-center text-3xl">⚡</div>
            <h1 className="text-2xl font-bold text-white mb-1">IDE No-Code</h1>
            <p className="text-gray-400 text-sm">Escolha um template para começar</p>
          </div>

          <div className="space-y-3">
            {TEMPLATES.map(t => (
              <button
                key={t.id}
                onClick={() => loadTemplate(t.id)}
                disabled={!!loadingTemplate}
                className="w-full flex items-center gap-4 p-4 bg-gray-800 hover:bg-gray-700 border border-gray-700 hover:border-gray-600 rounded-xl transition-all text-left disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <span className="text-3xl shrink-0">{t.icon}</span>
                <div className="flex-1 min-w-0">
                  <div className="font-medium text-white text-sm">{t.name}</div>
                  <div className="text-xs text-gray-400 mt-0.5">{t.desc}</div>
                </div>
                {loadingTemplate === t.id && (
                  <div className="flex flex-col items-end gap-1">
                    <div className="w-4 h-4 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
                    <span className="text-xs text-gray-500">{STEP_LABELS[setupStep]}</span>
                  </div>
                )}
              </button>
            ))}
          </div>

          {!wcAvailable && (
            <div className="mt-4 p-3 bg-yellow-900/30 border border-yellow-700/50 rounded-lg text-xs text-yellow-400">
              ⚠️ WebContainer requer headers COOP/COEP. O preview pode não funcionar automaticamente — mas o editor e o chat funcionam normalmente.
            </div>
          )}
        </div>
      </div>
    )
  }

  return <IDELayout />
}
