import { FileChange } from '../ai/aiClient';
import { BuilderAgent } from './builderAgent';

/**
 * FullAppAgent v2 — redirects to BuilderAgent with isLarge=true.
 * The old version made 4-6 API calls (blueprint + plan + N steps).
 * Now it's 1 API call via BuilderAgent with the 7-file rule.
 */
export class FullAppAgent {
  private builderAgent: BuilderAgent;

  constructor() {
    this.builderAgent = new BuilderAgent();
  }

  async run(options: {
    message: string;
    files?: Record<string, string>;
    sessionId?: string;
    history?: Array<{ role: string; content: string }>;
    complexity?: number;
    memory?: unknown;
    onThinking: (text: string) => void;
    onText: (text: string) => void;
    onFileOpen: (info: { type: FileChange['type']; path: string }) => void;
    onFileProgress: (info: { path: string; line: string }) => void;
    onFileChange: (change: FileChange) => void;
    onBlueprint?: (b: unknown) => void;
    onPhase?: (p: unknown) => void;
    onDone: (result: unknown) => void;
    onError: (err: Error) => void;
  }): Promise<void> {
    return this.builderAgent.run({
      message:   options.message,
      files:     options.files,
      sessionId: options.sessionId,
      history:   options.history,
      memory:    options.memory as any,
      intent:    'full_app',
      isLarge:   true,
      onThinking: options.onThinking,
      onText:     options.onText,
      onFileOpen: options.onFileOpen,
      onFileProgress: options.onFileProgress,
      onFileChange:   options.onFileChange,
      onDone:     options.onDone,
      onError:    options.onError,
    });
  }
}
