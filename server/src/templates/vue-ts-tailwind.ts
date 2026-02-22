export function vueTsTailwind(): Record<string, string> {
  return {
    'package.json': JSON.stringify({
      name: 'vue-app',
      version: '0.0.0',
      scripts: { dev: 'vite', build: 'vue-tsc && vite build', preview: 'vite preview' },
      dependencies: { vue: '^3.3.0', html2canvas: '^1.4.1' },
      devDependencies: {
        '@vitejs/plugin-vue': '^4.5.0',
        'vue-tsc': '^1.8.27',
        typescript: '^5.3.2',
        vite: '^5.0.0',
        tailwindcss: '^3.4.0',
        autoprefixer: '^10.4.17',
        postcss: '^8.4.33',
      },
    }, null, 2),

    'vite.config.ts': `import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({ plugins: [vue()] })`,

    'index.html': `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Vue App</title>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>`,

    'src/main.ts': `import { createApp } from 'vue'
import App from './App.vue'
import './style.css'
import './ideBridge'
createApp(App).mount('#app')`,

    'src/ideBridge.ts': `// IDE bridge injected by the No-Code IDE\nfunction send(type: string, data: any) {\n  try { window.parent?.postMessage({ __ideBridge: true, type, data }, '*') } catch {}\n}\n\nwindow.addEventListener('error', (e) => {\n  const msg = (e as any)?.message || 'Runtime error'\n  send('error', { message: String(msg), stack: (e as any)?.error?.stack })\n})\n\nwindow.addEventListener('unhandledrejection', (e: PromiseRejectionEvent) => {\n  const r: any = (e as any).reason\n  send('error', { message: 'Unhandled Promise: ' + (r?.message || String(r)) })\n})\n\nconst origErr = console.error.bind(console)\nconsole.error = (...args: any[]) => {\n  origErr(...args)\n  try { send('console_error', { message: args.map(a => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ') }) } catch {}\n}\n\nasync function takeScreenshot() {\n  const { default: html2canvas } = await import('html2canvas')\n  const canvas = await html2canvas(document.body, { backgroundColor: '#ffffff', scale: 1 })\n  const base64 = canvas.toDataURL('image/png').split(',')[1]\n  send('screenshot', { base64 })\n}\n\nwindow.addEventListener('message', (ev: MessageEvent) => {\n  if (!ev.data?.__ideBridge) return\n  if (ev.data.type === 'take_screenshot') takeScreenshot().catch(() => {})\n})\n\nsend('ready', { href: location.href })\n`,

    'src/App.vue': `<template>
  <!-- Pages will be added here by the AI agent -->
  <router-view v-if="false" />
</template>

<script setup lang="ts">
</script>`,

    'src/style.css': `@tailwind base;\n@tailwind components;\n@tailwind utilities;`,
    'tailwind.config.js': `export default { content: ['./index.html', './src/**/*.{vue,ts}'], theme: { extend: {} }, plugins: [] }`,
    'postcss.config.js': `export default { plugins: { tailwindcss: {}, autoprefixer: {} } }`,
  };
}
