import { WebSocket } from 'ws';

interface Session {
  id: string;
  ws?: WebSocket;
  files: Record<string, string>;
  createdAt: Date;
  lastActivity: Date;
}

export class SessionManager {
  private sessions = new Map<string, Session>();

  registerClient(sessionId: string, ws: WebSocket): void {
    const existing = this.sessions.get(sessionId);
    if (existing) {
      existing.ws = ws;
      existing.lastActivity = new Date();
    } else {
      this.sessions.set(sessionId, {
        id: sessionId,
        ws,
        files: {},
        createdAt: new Date(),
        lastActivity: new Date(),
      });
    }
  }

  removeClient(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (session) {
      session.ws = undefined;
    }
  }

  getSession(sessionId: string): Session | undefined {
    return this.sessions.get(sessionId);
  }

  updateFiles(sessionId: string, files: Record<string, string>): void {
    const session = this.sessions.get(sessionId);
    if (session) {
      session.files = { ...session.files, ...files };
      session.lastActivity = new Date();
    }
  }

  broadcast(sessionId: string, payload: unknown): void {
    const session = this.sessions.get(sessionId);
    if (session?.ws && session.ws.readyState === WebSocket.OPEN) {
      session.ws.send(JSON.stringify(payload));
    }
  }

  cleanup(): void {
    const now = new Date();
    for (const [id, session] of this.sessions.entries()) {
      const ageMs = now.getTime() - session.lastActivity.getTime();
      if (ageMs > 24 * 60 * 60 * 1000) { // 24 hours
        this.sessions.delete(id);
      }
    }
  }
}
