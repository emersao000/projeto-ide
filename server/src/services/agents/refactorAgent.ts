import { FileChange } from '../ai/aiClient';
import { BuilderAgent } from './builderAgent';

/**
 * RefactorAgent v2 — thin wrapper over BuilderAgent with intent='refactor'.
 * Previously had its own reasonOnce + streamChat = 2 API calls.
 * Now delegates to BuilderAgent = 1 API call.
 */
export class RefactorAgent {
  private builderAgent: BuilderAgent;

  constructor() {
    this.builderAgent = new BuilderAgent();
  }

  async run(options: {
    message: string;
    files?: Record<string, string>;
    sessionId?: string;
    history?: Array<{ role: string; content: string }>;
    memory?: { projectType?: string; projectName?: string; recentFiles?: string[]; summary?: string; snapshot?: { dependencies?: string[] } };
    onThinking: (text: string) => void;
    onText: (text: string) => void;
    onFileOpen: (info: { type: FileChange['type']; path: string }) => void;
    onFileProgress: (info: { path: string; line: string }) => void;
    onFileChange: (change: FileChange) => void;
    onDone: (result: unknown) => void;
    onError: (err: Error) => void;
  }): Promise<void> {
    return this.builderAgent.run({ ...options, intent: 'refactor' });
  }
}
