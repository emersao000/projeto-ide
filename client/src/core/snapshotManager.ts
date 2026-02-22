// SnapshotManager
// -----------------------------------------------------------------------------
// Builds a metadata-only snapshot of the current project to help routing/memory.

import { memoryStore, type ProjectSnapshot } from './memoryStore'

function extractDependencies(files: Record<string, string>): string[] {
  const pkg = files['package.json']
  if (!pkg) return []
  try {
    const json = JSON.parse(pkg)
    const deps = Object.keys(json.dependencies || {})
    const dev = Object.keys(json.devDependencies || {})
    return Array.from(new Set([...deps, ...dev])).sort()
  } catch {
    return []
  }
}

function pickKeyFiles(files: Record<string, string>, max = 12): string[] {
  const prefer = [
    'package.json',
    'vite.config.ts',
    'vite.config.js',
    'tsconfig.json',
    'src/main.tsx',
    'src/main.jsx',
    'src/App.tsx',
    'src/App.jsx',
    'src/router.tsx',
    'src/routes.tsx',
  ]
  const chosen: string[] = []
  for (const p of prefer) {
    if (files[p]) chosen.push(p)
  }
  const more = Object.keys(files)
    .filter(p => p.startsWith('src/') && /\.(tsx?|jsx?)$/.test(p) && !chosen.includes(p))
    .slice(0, max)
  chosen.push(...more)
  return chosen.slice(0, max)
}

export function updateProjectSnapshot(files: Record<string, string>, activeFile?: string | null) {
  const snapshot: ProjectSnapshot = {
    fileCount: Object.keys(files).length,
    keyFiles: pickKeyFiles(files),
    dependencies: extractDependencies(files),
    activeFile: activeFile ?? null,
    updatedAt: Date.now(),
  }

  memoryStore.setSnapshot(snapshot)
}
