export function reactTsTailwind(): Record<string, string> {
  return {
    'package.json': JSON.stringify({
      name: 'my-app',
      version: '0.0.0',
      scripts: {
        dev: 'vite',
        build: 'tsc && vite build',
        preview: 'vite preview',
      },
      dependencies: {
        react: '^18.2.0',
        'react-dom': '^18.2.0',
        'react-router-dom': '^6.22.0',
        'lucide-react': '^0.344.0',
        'clsx': '^2.1.0',
        'tailwind-merge': '^2.2.1',
        html2canvas: '^1.4.1',
      },
      devDependencies: {
        '@types/react': '^18.2.0',
        '@types/react-dom': '^18.2.0',
        '@vitejs/plugin-react': '^4.2.0',
        typescript: '^5.3.2',
        vite: '^5.0.0',
        tailwindcss: '^3.4.0',
        autoprefixer: '^10.4.17',
        postcss: '^8.4.33',
      },
    }, null, 2),

    'vite.config.ts': `import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
})`,

    'tsconfig.json': JSON.stringify({
      compilerOptions: {
        target: 'ES2020',
        useDefineForClassFields: true,
        lib: ['ES2020', 'DOM', 'DOM.Iterable'],
        module: 'ESNext',
        skipLibCheck: true,
        moduleResolution: 'bundler',
        allowImportingTsExtensions: true,
        resolveJsonModule: true,
        isolatedModules: true,
        noEmit: true,
        jsx: 'react-jsx',
        strict: true,
        noUnusedLocals: true,
        noUnusedParameters: true,
        noFallthroughCasesInSwitch: true,
      },
      include: ['src'],
      references: [{ path: './tsconfig.node.json' }],
    }, null, 2),

    'tsconfig.node.json': JSON.stringify({
      compilerOptions: {
        composite: true,
        skipLibCheck: true,
        module: 'ESNext',
        moduleResolution: 'bundler',
        allowSyntheticDefaultImports: true,
      },
      include: ['vite.config.ts'],
    }, null, 2),

    'tailwind.config.js': `/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    container: { center: true, padding: '2rem', screens: { '2xl': '1400px' } },
    extend: {
      fontFamily: {
        display: ["'Space Grotesk'", 'sans-serif'],
        body:    ["'Inter'", 'sans-serif'],
        sans:    ["'Inter'", 'sans-serif'],
      },
      colors: {
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        primary:    { DEFAULT: 'hsl(var(--primary))',    foreground: 'hsl(var(--primary-foreground))' },
        secondary:  { DEFAULT: 'hsl(var(--secondary))',  foreground: 'hsl(var(--secondary-foreground))' },
        muted:      { DEFAULT: 'hsl(var(--muted))',      foreground: 'hsl(var(--muted-foreground))' },
        accent:     { DEFAULT: 'hsl(var(--accent))',     foreground: 'hsl(var(--accent-foreground))' },
        card:       { DEFAULT: 'hsl(var(--card))',       foreground: 'hsl(var(--card-foreground))' },
        border:     'hsl(var(--border))',
        input:      'hsl(var(--input))',
        ring:       'hsl(var(--ring))',
        destructive:{ DEFAULT: 'hsl(var(--destructive))',foreground: 'hsl(var(--destructive-foreground))' },
        success:    { DEFAULT: 'hsl(var(--success))',    foreground: 'hsl(var(--success-foreground))' },
        warning:    { DEFAULT: 'hsl(var(--warning))',    foreground: 'hsl(var(--warning-foreground))' },
        sidebar: {
          DEFAULT:              'hsl(var(--sidebar-background))',
          foreground:           'hsl(var(--sidebar-foreground))',
          primary:              'hsl(var(--sidebar-primary))',
          'primary-foreground': 'hsl(var(--sidebar-primary-foreground))',
          accent:               'hsl(var(--sidebar-accent))',
          'accent-foreground':  'hsl(var(--sidebar-accent-foreground))',
          border:               'hsl(var(--sidebar-border))',
        },
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
      keyframes: {
        float:      { '0%, 100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-10px)' } },
        'pulse-glow': { '0%, 100%': { opacity: '0.4' }, '50%': { opacity: '1' } },
        'fade-in':  { from: { opacity: '0', transform: 'translateY(16px)' }, to: { opacity: '1', transform: 'translateY(0)' } },
      },
      animation: {
        float:        'float 6s ease-in-out infinite',
        'pulse-glow': 'pulse-glow 3s ease-in-out infinite',
        'fade-in':    'fade-in 0.35s ease-out both',
      },
    },
  },
  plugins: [],
}`,

    'postcss.config.js': `export default {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
  },
}`,

    'index.html': `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/svg+xml" href="/vite.svg" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>My App</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>`,

    'src/main.tsx': `import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'
import './index.css'
import './ideBridge'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)`,

    'src/ideBridge.ts': `// IDE bridge injected by the No-Code IDE\n// Sends runtime errors + allows the parent to request a screenshot via postMessage\n\nfunction send(type: string, data: any) {\n  try {\n    window.parent?.postMessage({ __ideBridge: true, type, data }, '*')\n  } catch {}\n}\n\nwindow.addEventListener('error', (e) => {\n  const msg = (e as any)?.message || 'Runtime error'\n  send('error', { message: String(msg), stack: (e as any)?.error?.stack })\n})\n\nwindow.addEventListener('unhandledrejection', (e: PromiseRejectionEvent) => {\n  const reason: any = (e as any).reason\n  send('error', { message: 'Unhandled Promise: ' + (reason?.message || String(reason)) })\n})\n\nconst origErr = console.error.bind(console)\nconsole.error = (...args: any[]) => {\n  origErr(...args)\n  try {\n    send('console_error', { message: args.map(a => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ') })\n  } catch {}\n}\n\nasync function takeScreenshot() {\n  const { default: html2canvas } = await import('html2canvas')\n  const canvas = await html2canvas(document.body, { backgroundColor: '#ffffff', scale: 1 })\n  const base64 = canvas.toDataURL('image/png').split(',')[1]\n  send('screenshot', { base64 })\n}\n\nwindow.addEventListener('message', (ev: MessageEvent) => {\n  if (!ev.data?.__ideBridge) return\n  if (ev.data.type === 'take_screenshot') {\n    takeScreenshot().catch(() => {})\n  }\n})\n\n// Signal ready\nsend('ready', { href: location.href })\n`,

    'src/App.tsx': `import { BrowserRouter, Routes, Route } from 'react-router-dom'

function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Pages will be added here by the AI agent */}
      </Routes>
    </BrowserRouter>
  )
}

export default App`,

    'src/index.css': `@import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&family=Space+Grotesk:wght@400;500;600;700&display=swap');

@tailwind base;
@tailwind components;
@tailwind utilities;

/* ── Design Tokens ─────────────────────────────────── */
@layer base {
  :root {
    /* Dark fintech base */
    --background:          220 20% 4%;
    --foreground:          0 0% 95%;

    --card:                220 18% 7%;
    --card-foreground:     0 0% 95%;

    --popover:             220 18% 7%;
    --popover-foreground:  0 0% 95%;

    --primary:             145 72% 45%;
    --primary-foreground:  220 20% 4%;

    --secondary:           220 16% 12%;
    --secondary-foreground:0 0% 85%;

    --muted:               220 14% 14%;
    --muted-foreground:    220 10% 55%;

    --accent:              145 72% 45%;
    --accent-foreground:   220 20% 4%;

    --destructive:         0 72% 51%;
    --destructive-foreground: 0 0% 98%;

    --success:             145 72% 45%;
    --success-foreground:  220 20% 4%;

    --warning:             38 92% 50%;
    --warning-foreground:  220 20% 4%;

    --border:              220 14% 16%;
    --input:               220 14% 16%;
    --ring:                145 72% 45%;

    --radius:              0.75rem;

    --sidebar-background:         220 18% 6%;
    --sidebar-foreground:         0 0% 90%;
    --sidebar-primary:            145 72% 45%;
    --sidebar-primary-foreground: 220 20% 4%;
    --sidebar-accent:             220 14% 14%;
    --sidebar-accent-foreground:  0 0% 90%;
    --sidebar-border:             220 14% 16%;
  }
}

/* ── Base Styles ───────────────────────────────────── */
@layer base {
  * { @apply border-border; }

  body {
    @apply bg-background text-foreground;
    font-family: 'Inter', sans-serif;
    -webkit-font-smoothing: antialiased;
  }

  h1, h2, h3, h4, h5, h6 {
    font-family: 'Space Grotesk', sans-serif;
  }
}

/* ── Utility Classes ───────────────────────────────── */
@layer utilities {
  /* Gradient text — use on headings for visual punch */
  .text-gradient {
    @apply bg-clip-text text-transparent;
    background-image: linear-gradient(135deg, hsl(145, 72%, 45%), hsl(160, 80%, 50%));
  }

  /* Glass card — main surface for all cards/panels */
  .glass-card {
    background: linear-gradient(145deg, hsl(220, 18%, 9%, 0.85), hsl(220, 18%, 6%, 0.95));
    backdrop-filter: blur(20px);
    border: 1px solid hsl(220, 14%, 18%);
  }

  /* Glow border — highlight primary interactive elements */
  .glow-border {
    border: 1px solid hsl(145, 72%, 45%, 0.25);
    box-shadow: 0 0 20px hsl(145, 72%, 45%, 0.08), inset 0 0 20px hsl(145, 72%, 45%, 0.03);
  }

  /* Hero ambient glow — top of landing/hero sections */
  .hero-glow {
    background: radial-gradient(ellipse at 50% 0%, hsl(145, 72%, 45%, 0.1) 0%, transparent 55%);
  }

  /* Sidebar item active state */
  .nav-active {
    @apply bg-primary/10 text-primary font-medium;
  }

  /* Sidebar item default hover */
  .nav-item {
    @apply text-muted-foreground hover:bg-secondary hover:text-foreground transition-all;
  }
}`,
  };
}
