import { Router, Request, Response } from 'express';
import { AutofixAgent } from '../services/agents/autofixAgent';
import { ErrorAgent } from '../services/agents/errorAgent';
import { sessionFileSystems } from './filesystem';

const router = Router();
const autofixAgent = new AutofixAgent();
const errorAgent = new ErrorAgent();

router.post('/fix-error', async (req: Request, res: Response) => {
  const { error, files, sessionId } = req.body;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const sendEvent = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  // Throttle file_progress chunks to keep the UI smooth
  let progressBuffer: Record<string, string[]> = {};
  let progressTimer: NodeJS.Timeout | null = null;
  const sendProgress = (path: string, line: string) => {
    if (!progressBuffer[path]) progressBuffer[path] = [];
    progressBuffer[path].push(line);
    if (!progressTimer) {
      progressTimer = setTimeout(() => {
        progressTimer = null;
        for (const [p, lines] of Object.entries(progressBuffer)) {
          sendEvent('file_progress', { path: p, content: lines.join('\n') + '\n' });
        }
        progressBuffer = {};
      }, 50);
    }
  };

  try {
    sendEvent('start', { sessionId, type: 'autofix' });

    // Use live filesystem if available (synced from WebContainer)
    const liveFiles = sessionId ? sessionFileSystems.get(sessionId) : undefined;
    const resolvedFiles = liveFiles && Object.keys(liveFiles).length > 0 ? liveFiles : files;

    const parsedError = errorAgent.parseError(error);
    sendEvent('parsed', { error: parsedError });

    await autofixAgent.fix({
      error: parsedError,
      files: resolvedFiles,
      onThinking: (text) => sendEvent('thinking', { text }),
      onFileOpen: (info) => sendEvent('file_open', info),
      onFileProgress: (info) => sendProgress(info.path, info.line),
      onFileChange: (change) => sendEvent('file_change', change),
      onDone: (result) => { sendEvent('done', result); res.end(); },
      onError: (err) => { sendEvent('error', { message: err.message }); res.end(); },
    });
  } catch (err: unknown) {
    sendEvent('error', { message: (err as Error).message });
    res.end();
  }
});

router.post('/analyze', async (req: Request, res: Response) => {
  const { errors, files } = req.body;
  try {
    const analysis = await errorAgent.analyzeMultiple(errors, files);
    res.json({ analysis });
  } catch (err: unknown) {
    res.status(500).json({ error: (err as Error).message });
  }
});

export default router;
