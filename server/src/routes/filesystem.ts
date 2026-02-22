import { Router, Request, Response } from 'express';
import { sessionManager } from '../index';
import JSZip from 'jszip';

const router = Router();

// In-memory filesystem state per session (synced from client WebContainer)
const sessionFileSystems = new Map<string, Record<string, string>>();

// Lightweight session metadata (selected template/stack) pushed by the client.
// This helps the AI stay "stack-aware" even when the file tree is still syncing.
const sessionMeta = new Map<string, { templateId?: string; stackId?: string }>();

// Client pushes full file tree snapshot after every change
router.post('/sync', (req: Request, res: Response) => {
  const { sessionId, files, templateId, stackId } = req.body as {
    sessionId: string;
    files: Record<string, string>;
    templateId?: string;
    stackId?: string;
  };
  if (!sessionId || !files) {
    res.status(400).json({ error: 'sessionId and files are required' });
    return;
  }
  sessionFileSystems.set(sessionId, files);
  if (templateId || stackId) sessionMeta.set(sessionId, { templateId, stackId });
  res.json({ ok: true, fileCount: Object.keys(files).length });
});

// Get all files for a session
router.get('/:sessionId', (req: Request, res: Response) => {
  const { sessionId } = req.params;
  const files = sessionFileSystems.get(sessionId);
  if (!files) {
    res.json({ files: {}, fileCount: 0 });
    return;
  }
  res.json({ files, fileCount: Object.keys(files).length });
});

// Read a single file
router.get('/:sessionId/file', (req: Request, res: Response) => {
  const { sessionId } = req.params;
  const { path } = req.query as { path: string };
  const files = sessionFileSystems.get(sessionId);
  if (!files || !files[path]) {
    res.status(404).json({ error: 'File not found' });
    return;
  }
  res.json({ path, content: files[path] });
});

// Write a single file (agent can push changes back)
router.post('/:sessionId/write', (req: Request, res: Response) => {
  const { sessionId } = req.params;
  const { path, content } = req.body as { path: string; content: string };
  const files = sessionFileSystems.get(sessionId) || {};
  files[path] = content;
  sessionFileSystems.set(sessionId, files);
  // Notify client over WebSocket to apply the change to WebContainer
  sessionManager.broadcast(sessionId, { type: 'file_write', path, content });
  res.json({ ok: true, path });
});

// Delete a file
router.delete('/:sessionId/file', (req: Request, res: Response) => {
  const { sessionId } = req.params;
  const { path } = req.query as { path: string };
  const files = sessionFileSystems.get(sessionId);
  if (files && files[path]) {
    delete files[path];
    sessionManager.broadcast(sessionId, { type: 'file_delete', path });
  }
  res.json({ ok: true });
});

// Get file tree structure (directories + files)
router.get('/:sessionId/tree', (req: Request, res: Response) => {
  const { sessionId } = req.params;
  const files = sessionFileSystems.get(sessionId) || {};
  const paths = Object.keys(files).sort();
  const tree = buildTree(paths);
  const meta = sessionMeta.get(sessionId) || {};
  res.json({ tree, stack: detectStack(files), meta });
});

// Search across session files (lightweight power-tool)
router.get('/:sessionId/search', (req: Request, res: Response) => {
  const { sessionId } = req.params;
  const { q, pathPrefix, max = '50' } = req.query as { q?: string; pathPrefix?: string; max?: string };
  const files = sessionFileSystems.get(sessionId) || {};
  const query = (q || '').trim();
  if (!query) {
    res.json({ query, matches: [] });
    return;
  }

  const limit = Math.max(1, Math.min(200, Number(max) || 50));
  const prefix = (pathPrefix || '').trim();

  const matches: Array<{ path: string; line: number; preview: string }> = [];
  for (const [path, content] of Object.entries(files)) {
    if (prefix && !path.startsWith(prefix)) continue;
    if (path.includes('node_modules/') || path.includes('.git/')) continue;

    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes(query)) {
        matches.push({ path, line: i + 1, preview: lines[i].slice(0, 240) });
        if (matches.length >= limit) break;
      }
    }
    if (matches.length >= limit) break;
  }

  res.json({ query, matches });
});

// Replace in a single file (safe, scoped)
router.post('/:sessionId/replace', (req: Request, res: Response) => {
  const { sessionId } = req.params;
  const { path, search, replace, flags } = req.body as { path: string; search: string; replace: string; flags?: string };
  const files = sessionFileSystems.get(sessionId) || {};
  if (!path || typeof search !== 'string') {
    res.status(400).json({ error: 'path and search are required' });
    return;
  }
  const original = files[path];
  if (typeof original !== 'string') {
    res.status(404).json({ error: 'File not found' });
    return;
  }

  let updated = original;
  try {
    // If flags provided, treat search as regex; else do a plain global replace.
    if (flags) {
      const re = new RegExp(search, flags);
      updated = original.replace(re, replace ?? '');
    } else {
      updated = original.split(search).join(replace ?? '');
    }
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
    return;
  }

  files[path] = updated;
  sessionFileSystems.set(sessionId, files);
  sessionManager.broadcast(sessionId, { type: 'file_write', path, content: updated });
  res.json({ ok: true, path, changed: updated !== original });
});

// Download the current session project as a .zip
router.get('/:sessionId/download.zip', async (req: Request, res: Response) => {
  const { sessionId } = req.params;
  const files = sessionFileSystems.get(sessionId) || {};

  const zip = new JSZip();
  for (const [path, content] of Object.entries(files)) {
    // Skip anything huge/irrelevant if it sneaks in
    if (path.includes('node_modules/') || path.includes('.git/')) continue;
    zip.file(path, content);
  }

  const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="project-${sessionId}.zip"`);
  res.send(buf);
});

function buildTree(paths: string[]): unknown {
  const root: Record<string, unknown> = {};
  for (const p of paths) {
    const parts = p.split('/');
    let cur: Record<string, unknown> = root;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!cur[parts[i]]) cur[parts[i]] = {};
      cur = cur[parts[i]] as Record<string, unknown>;
    }
    cur[parts[parts.length - 1]] = 'file';
  }
  return root;
}

function detectStack(files: Record<string, string>): string {
  const paths = Object.keys(files);
  if (paths.some(p => p.includes('vite.config'))) return 'Vite';
  if (paths.some(p => p.includes('next.config'))) return 'Next.js';
  if (paths.some(p => p.includes('vue.config'))) return 'Vue';
  if (paths.some(p => p.includes('angular.json'))) return 'Angular';
  return 'Unknown';
}

export { sessionFileSystems };
export { sessionMeta };
export default router;
