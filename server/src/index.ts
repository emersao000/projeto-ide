import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import dotenv from 'dotenv';

import templatesRouter from './routes/templates';
import aiRouter from './routes/ai';
import autofixRouter from './routes/autofix';
import agentsRouter from './routes/agents';
import filesystemRouter from './routes/filesystem';
import depsRouter from './routes/deps';
import uploadsRouter from './routes/uploads';
import { SessionManager } from './services/sessionManager';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors({
  origin: process.env.CLIENT_URL || 'http://localhost:5173',
  credentials: true,
}));
// COOP/COEP headers required for WebContainer
app.use((_req, res, next) => {
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  next();
});

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Routes
app.use('/api/templates', templatesRouter);
app.use('/api/ai', aiRouter);
app.use('/api/autofix', autofixRouter);
app.use('/api/agents', agentsRouter);
app.use('/api/filesystem', filesystemRouter);
app.use('/api/deps', depsRouter);
app.use('/api/uploads', uploadsRouter);

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// HTTP + WebSocket server
const httpServer = createServer(app);
const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

const sessionManager = new SessionManager();

wss.on('connection', (ws, req) => {
  const sessionId = new URL(req.url || '', `http://localhost`).searchParams.get('sessionId') || 'default';
  console.log(`[WS] Client connected: ${sessionId}`);

  sessionManager.registerClient(sessionId, ws);

  ws.on('message', async (data) => {
    try {
      const message = JSON.parse(data.toString());
      console.log(`[WS] Message from ${sessionId}:`, message.type);
      // Route WS messages if needed
    } catch (e) {
      console.error('[WS] Parse error:', e);
    }
  });

  ws.on('close', () => {
    sessionManager.removeClient(sessionId);
    console.log(`[WS] Client disconnected: ${sessionId}`);
  });
});

httpServer.listen(PORT, () => {
  console.log(`\n🚀 IDE No-Code Server running on http://localhost:${PORT}`);
  console.log(`📡 WebSocket ready at ws://localhost:${PORT}/ws`);
});

export { sessionManager };
