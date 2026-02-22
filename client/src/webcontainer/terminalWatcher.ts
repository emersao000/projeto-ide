import { eventBus, IDE_EVENTS } from '../core/eventBus'
import { useTerminalStore } from '../store/terminalStore'

// ── Error patterns ────────────────────────────────────────────────────────────
const HARD_ERROR_PATTERNS = [
  // TypeScript compiler errors
  /error\s+TS\d+:/i,
  // JS runtime errors
  /SyntaxError:/,
  /TypeError:/,
  /ReferenceError:/,
  /RangeError:/,
  // Vite build failures
  /Failed to compile/i,
  /Build failed/i,
  /\[vite\].*error/i,
  /\[plugin:vite\]/i,
  // esbuild / Rollup errors
  /Transform failed/i,
  /ERROR: Unterminated/i,
  /ERROR: Expected/i,
  /ERROR: Unexpected/i,
  /✘ \[ERROR\]/,
  /× \[ERROR\]/,
  // React / JSX errors
  /JSX element.*is not/i,
  /Unexpected token/i,
  /Unclosed JSX/i,
  // Module resolution
  /Cannot resolve module/i,
  // Generic file-line error patterns
  /\berror\b.{0,80}\.tsx?:\d+/i,
  // Vite HMR error overlay (causes blank screen)
  /\[hmr\].*error/i,
  /500 \(Internal Server Error\)/i,
  // React render errors
  /The above error occurred/i,
  /Minified React error/i,
  // Import/export errors
  /does not provide an export named/i,
  /is not exported from/i,
  /Named export.*not found/i,
]

// ── Dependency-missing patterns (highest priority — install first) ─────────────
const DEP_MISSING_PATTERNS = [
  // Vite: Failed to resolve import "lucide-react" from "src/App.tsx"
  /Failed to resolve import ["']([^"']+)["']/,
  // Node/CJS: Cannot find module 'X'
  /Cannot find module ["']([^"']+)["']/,
  // Module not found: Can't resolve 'X'
  /Module not found.*['"]([^'"]+)['"]/,
  // [plugin:vite:import-analysis] Failed to resolve import
  /\[plugin:vite.*\].*Failed to resolve import ["']([^"']+)["']/,
]

// ── Runtime error patterns from iframe console_error bridge ──────────────────
// These are JS runtime errors that reach us via ideBridge's console.error hook.
// They don't appear in the terminal output, so we need a separate listener.
const RUNTIME_ERROR_PATTERNS = [
  /ReferenceError:/,
  /TypeError:/,
  /SyntaxError:/,
  /RangeError:/,
  /is not defined/,
  /Cannot read propert/,
  /is not a function/,
  /Cannot set propert/,
  /Unexpected token/,
  /Failed to fetch/,
]

class TerminalWatcher {
  private buffer = ''
  private errorBuffer = ''
  private errorTimeout: ReturnType<typeof setTimeout> | null = null

  handleOutput(data: string): void {
    this.buffer += data
    useTerminalStore.getState().appendOutput(data)

    // ── Priority 1: dependency missing → install immediately ──────────
    for (const pattern of DEP_MISSING_PATTERNS) {
      const m = pattern.exec(data)
      if (m) {
        const pkg = this.resolvePackageName(m[1])
        if (pkg) {
          // Debounce 600ms to collect full error context
          if (this.errorTimeout) clearTimeout(this.errorTimeout)
          this.errorTimeout = setTimeout(() => {
            eventBus.emit(IDE_EVENTS.DEP_MISSING, { pkg, error: this.buffer.slice(-500) })
            this.errorBuffer = ''
          }, 600)
          return
        }
      }
    }

    // ── Priority 2: build/runtime errors → autofix ─────────────────────
    for (const pattern of HARD_ERROR_PATTERNS) {
      if (pattern.test(data)) {
        this.errorBuffer += data
        if (this.errorTimeout) clearTimeout(this.errorTimeout)
        this.errorTimeout = setTimeout(() => {
          if (this.errorBuffer.trim()) {
            // Send last 4000 chars of terminal for full context
            const fullError = this.buffer.slice(-4000)
            eventBus.emit(IDE_EVENTS.ERROR_DETECTED, {
              error: fullError || this.errorBuffer,
              timestamp: new Date().toISOString(),
            })
            this.errorBuffer = ''
          }
        }, 600)  // 600ms window — fast enough to feel responsive
        break
      }
    }

    if (this.buffer.length > 60000) {
      this.buffer = this.buffer.slice(-30000)
    }
  }

  // Resolve bare specifier to installable npm package name
  // e.g. "lucide-react/dist/esm/icons/eye" → "lucide-react"
  private resolvePackageName(specifier: string): string | null {
    if (!specifier || specifier.startsWith('.') || specifier.startsWith('/')) return null
    // Remove path suffixes: "@scope/pkg/sub" → "@scope/pkg", "pkg/sub" → "pkg"
    const parts = specifier.split('/')
    if (specifier.startsWith('@') && parts.length >= 2) {
      return `${parts[0]}/${parts[1]}`  // scoped package
    }
    return parts[0]  // regular package
  }

  getBuffer() { return this.buffer }
  clear() { this.buffer = ''; this.errorBuffer = '' }
}

export const terminalWatcher = new TerminalWatcher()

eventBus.on(IDE_EVENTS.TERMINAL_OUTPUT, ({ data }: { id: string; data: string }) => {
  terminalWatcher.handleOutput(data)
})

// ── Gap 1: Listen for console_error from iframe bridge → route to ERROR_DETECTED ──
// ReferenceError/TypeError at runtime arrive via ideBridge as 'console_error' events,
// not as terminal output. This listener catches them and fires ERROR_DETECTED
// so the autofix pipeline treats them identically to build/compile errors.
let runtimeErrorTimeout: ReturnType<typeof setTimeout> | null = null
let runtimeErrorBuffer = ''

eventBus.on(IDE_EVENTS.IFRAME_CONSOLE, ({ message }: { message: string }) => {
  const isRuntimeError = RUNTIME_ERROR_PATTERNS.some(p => p.test(message))
  if (!isRuntimeError) return

  runtimeErrorBuffer += '\n' + message
  if (runtimeErrorTimeout) clearTimeout(runtimeErrorTimeout)
  runtimeErrorTimeout = setTimeout(() => {
    const fullError = terminalWatcher.getBuffer().slice(-3000) + '\n' + runtimeErrorBuffer
    eventBus.emit(IDE_EVENTS.ERROR_DETECTED, {
      error: fullError.trim(),
      timestamp: new Date().toISOString(),
    })
    runtimeErrorBuffer = ''
  }, 800)
})
