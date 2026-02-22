export function vanillaJs(): Record<string, string> {
  return {
    'package.json': JSON.stringify({
      name: 'vanilla-app',
      version: '0.0.0',
      scripts: { dev: 'vite', build: 'vite build', preview: 'vite preview' },
      dependencies: { html2canvas: '^1.4.1' },
      devDependencies: { vite: '^5.0.0' },
    }, null, 2),

    'vite.config.js': `import { defineConfig } from 'vite'\nexport default defineConfig({})`,

    'index.html': `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>App</title>
    <link rel="stylesheet" href="/src/style.css" />
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.js"></script>
  </body>
</html>`,

    'src/main.js': `import './ideBridge.js';
// App entry point — pages will be built by the AI agent`,

    'src/ideBridge.js': `// IDE bridge injected by the No-Code IDE\nfunction send(type, data) {\n  try { window.parent?.postMessage({ __ideBridge: true, type, data }, '*') } catch {}\n}\n\nwindow.addEventListener('error', (e) => {\n  send('error', { message: String(e?.message || 'Runtime error'), stack: e?.error?.stack })\n})\n\nwindow.addEventListener('unhandledrejection', (e) => {\n  const r = e?.reason\n  send('error', { message: 'Unhandled Promise: ' + (r?.message || String(r)) })\n})\n\nconst origErr = console.error.bind(console)\nconsole.error = (...args) => {\n  origErr(...args)\n  try { send('console_error', { message: args.map(a => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ') }) } catch {}\n}\n\nasync function takeScreenshot() {\n  const mod = await import('html2canvas')\n  const html2canvas = mod.default\n  const canvas = await html2canvas(document.body, { backgroundColor: '#ffffff', scale: 1 })\n  const base64 = canvas.toDataURL('image/png').split(',')[1]\n  send('screenshot', { base64 })\n}\n\nwindow.addEventListener('message', (ev) => {\n  if (!ev.data?.__ideBridge) return\n  if (ev.data.type === 'take_screenshot') takeScreenshot().catch(() => {})\n})\n\nsend('ready', { href: location.href })\n`,

    'src/style.css': `* { margin: 0; padding: 0; box-sizing: border-box; }
body { font-family: system-ui, sans-serif; background: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; }
#app { background: white; padding: 2rem; border-radius: 1rem; box-shadow: 0 4px 24px rgba(0,0,0,0.08); text-align: center; }
h1 { color: #111827; margin-bottom: 1rem; }
button { padding: 0.75rem 1.5rem; background: #3b82f6; color: white; border: none; border-radius: 0.5rem; cursor: pointer; font-size: 1rem; }
button:hover { background: #2563eb; }
p { margin-top: 1rem; color: #6b7280; }`,
  };
}
