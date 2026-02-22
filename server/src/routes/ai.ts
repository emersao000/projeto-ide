import { Router, Request, Response } from 'express';
import { AIClient } from '../services/ai/aiClient';
import { PromptBuilder } from '../services/ai/promptBuilder';
import { sessionFileSystems } from './filesystem';

const router = Router();
const promptBuilder = new PromptBuilder();
let aiClient: AIClient | null = null;
function getClient() { if (!aiClient) aiClient = new AIClient(); return aiClient; }

router.post('/chat', async (req: Request, res: Response) => {
  const { message, files, sessionId, history = [] } = req.body;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('X-Accel-Buffering', 'no');
  res.setHeader('Transfer-Encoding', 'chunked');
  res.flushHeaders();

  const flush = (res as unknown as { flush?: () => void }).flush?.bind(res);

  const send = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    flush?.();
  };

  // Thinking throttle
  let lastThink = 0;
  let pendingThink = '';
  let thinkTimer: ReturnType<typeof setTimeout> | null = null;
  const sendThinking = (text: string) => {
    pendingThink = text;
    const now = Date.now();
    if (now - lastThink >= 80) {
      lastThink = now;
      if (thinkTimer) { clearTimeout(thinkTimer); thinkTimer = null; }
      send('thinking', { text });
    } else if (!thinkTimer) {
      thinkTimer = setTimeout(() => { thinkTimer = null; lastThink = Date.now(); send('thinking', { text: pendingThink }); }, 100);
    }
  };

  // File progress throttle: batch lines every 50ms
  let progressBuffer: Record<string, string> = {};
  let progressTimer: ReturnType<typeof setTimeout> | null = null;
  const sendProgress = (path: string, line: string) => {
    progressBuffer[path] = (progressBuffer[path] ?? '') + line + '\n';
    if (!progressTimer) {
      progressTimer = setTimeout(() => {
        progressTimer = null;
        for (const [p, lines] of Object.entries(progressBuffer)) {
          send('file_progress', { path: p, content: lines });
        }
        progressBuffer = {};
      }, 50);
    }
  };

  try {
    send('start', { sessionId });
    const systemPrompt = promptBuilder.buildSystemPrompt(files, sessionId);
    const msgs = [...history, { role: 'user', content: message }];

    // Track if a guard retry has already been attempted to avoid infinite loops
    let guardRetryDone = false;

    const runStream = async (streamMessages: typeof msgs) => {
      await getClient().streamChat({
        system: systemPrompt,
        messages: streamMessages,
        existingFiles: files ?? {},            // ← passed to IntegrationGuard
        onThinking:     sendThinking,
        onText:         (text)   => send('text', { text }),
        onFileOpen:     (info)   => send('file_open', info),
        onFileProgress: (info)   => sendProgress(info.path, info.line),
        onFileChange:   (change) => {
          send('file_change', change);
          // ── Server-side cache update (prevents re-create race condition) ──
          // Update sessionFileSystems immediately so the next request's promptBuilder
          // sees the new/updated file even if the client hasn't synced yet.
          if (sessionId && (change.type === 'create' || change.type === 'update')) {
            const current = sessionFileSystems.get(sessionId) ?? {};
            sessionFileSystems.set(sessionId, { ...current, [change.path]: change.content });
          } else if (sessionId && change.type === 'delete') {
            const current = { ...(sessionFileSystems.get(sessionId) ?? {}) };
            delete current[change.path];
            sessionFileSystems.set(sessionId, current);
          }
        },

        // ── IntegrationGuard callback ─────────────────────────────────────────
        onIntegrationError: async (retryInstruction, violations) => {
          // Notify UI so it can show a warning badge
          send('integration_warning', {
            violations: violations.map(v => ({ file: v.orphanFile, fix: v.suggestion })),
          });

          if (guardRetryDone) {
            // Already retried once — give up gracefully, don't loop
            send('text', { text: '⚠️ Alguns arquivos criados podem precisar de wiring manual.' });
            return;
          }

          guardRetryDone = true;

          // Auto-retry: append the guard instruction as a user turn
          const retryMessages = [
            ...streamMessages,
            { role: 'assistant', content: '[response above]' },
            { role: 'user',      content: retryInstruction },
          ];
          await runStream(retryMessages);
        },

        onDone:   ()       => { send('done', {}); res.end(); },
        onError:  (err)    => { send('error', { message: err.message }); res.end(); },
      });
    };

    await runStream(msgs);
  } catch (err: unknown) {
    send('error', { message: (err as Error).message });
    res.end();
  }
});

router.post('/analyze-screenshot', async (req: Request, res: Response) => {
  const { imageBase64, context, files } = req.body;
  try {
    const analysis = await getClient().analyzeScreenshot({ imageBase64, context, files });
    res.json({ analysis });
  } catch (err: unknown) {
    res.status(500).json({ error: (err as Error).message });
  }
});

export default router;
