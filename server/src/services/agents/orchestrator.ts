import { AIClient, FileChange } from '../ai/aiClient';
import { PromptBuilder } from '../ai/promptBuilder';
import { BuilderAgent } from './builderAgent';
import { AutofixAgent } from './autofixAgent';
import { sessionFileSystems } from '../../routes/filesystem';

// Legacy imports kept so TypeScript doesn't break if other files reference these types
export type AgentType = 'orchestrator' | 'builder' | 'debugger' | 'reviewer' | 'refactor' | 'ui' | 'full_app';

export type Intent =
  | 'build_feature'
  | 'fix_bug'
  | 'improve_ui'
  | 'refactor'
  | 'explain'
  | 'chat'
  | 'general'
  | 'suggest_next'
  | 'full_app'
  | 'replace_app';

// Keep ToolCallEvent type for back-compat (used in route/client code)
export type ToolCallEvent = {
  name: string;
  input?: unknown;
  output?: unknown;
};

type AgentMemory = {
  projectType?: string;
  projectName?: string;
  recentFiles?: string[];
  summary?: string;
  snapshot?: { dependencies?: string[] };
};

interface OrchestratorOptions {
  intent?: string;
  message: string;
  files?: Record<string, string>;
  sessionId?: string;
  complexity?: 1 | 2 | 3 | 4 | 5;
  screenshot?: string;
  memory?: unknown;
  history?: Array<{ role: string; content: string }>;
  onAgentSwitch: (agent: AgentType) => void;
  onThinking: (text: string) => void;
  onText: (text: string) => void;
  onFileOpen: (info: { type: FileChange['type']; path: string }) => void;
  onFileProgress: (info: { path: string; line: string }) => void;
  onFileChange: (change: FileChange) => void;
  onPlanSteps?: (steps: string[]) => void;
  onBlueprint?: (blueprint: unknown) => void;
  onPhase?: (phase: { name: string; state: 'running' | 'done' | 'error' }) => void;
  onToolCall?: (event: ToolCallEvent) => void;
  onCommand?: (cmd: string) => void;
  onPlan?: (plan: unknown) => void;
  onDone: (result: unknown) => void;
  onError: (err: Error) => void;
}

/**
 * Orchestrator v2 — Lovable-style:
 *
 * 1. Single fused classifier call (intent + isLarge) instead of 2 separate calls
 * 2. All build intents (build_feature, improve_ui, refactor, full_app) → builderAgent
 *    The builderAgent's system prompt handles scope via the 7-file rule
 * 3. fix_bug → autofixAgent
 * 4. chat / suggest_next → direct streamChat / chatOnce
 *
 * Result: 1 API call overhead (classifier) instead of 2-3 before any code is generated.
 */
export class Orchestrator {
  private aiClient: AIClient;
  private promptBuilder: PromptBuilder;
  private builderAgent: BuilderAgent;
  private autofixAgent: AutofixAgent;
  private statusMap = new Map<string, string>();

  constructor() {
    this.aiClient     = new AIClient();
    this.promptBuilder = new PromptBuilder();
    this.builderAgent  = new BuilderAgent();
    this.autofixAgent  = new AutofixAgent();
  }

  async run(options: OrchestratorOptions): Promise<void> {
    const {
      intent, message, files, sessionId, history,
      onAgentSwitch, onThinking, onText, onFileOpen, onFileProgress,
      onFileChange, onPlanSteps, onDone, onError,
    } = options;

    const memory = this.normalizeMemory(options.memory);

    try {
      onAgentSwitch('orchestrator');
      const liveFiles     = sessionId ? sessionFileSystems.get(sessionId) : undefined;
      // Merge both: liveFiles (server cache) + files from req.body (always fresher).
      // req.body files take priority to prevent re-create race condition.
      const mergedFiles   = (liveFiles || files)
        ? { ...(liveFiles ?? {}), ...(files ?? {}) }
        : undefined;
      const resolvedFiles = mergedFiles && Object.keys(mergedFiles).length > 0 ? mergedFiles : undefined;
      const projectActive = !!resolvedFiles && Object.keys(resolvedFiles).length > 0;

      // ── Intent resolution — zero extra API calls when intent is known ──────
      // The route already classifies greetings and conversational messages.
      // For build paths, the route passes the intent directly.
      // classifyFused() is only called when intent truly cannot be determined
      // (i.e. clientIntent === undefined AND not a greeting).
      const isObviousChat = !projectActive && message.trim().length < 80;
      const { detectedIntent, isLarge } = intent
        ? { detectedIntent: intent as Intent, isLarge: intent === 'full_app' }
        : isObviousChat
          ? { detectedIntent: 'chat' as Intent, isLarge: false }
          : await this.classifyFused(message, { projectActive, history });

      switch (detectedIntent) {

        // ── Chat / explain ─────────────────────────────────────────────────
        case 'chat':
        case 'explain': {
          const system = this.promptBuilder.buildChatPrompt();
          const chatHistory = (history ?? [])
            .slice(-6)
            .map(h => ({ role: h.role as any, content: h.content }))
            .filter(h => h.content?.trim());
          await this.aiClient.streamChat({
            system,
            messages: [...chatHistory, { role: 'user', content: message }],
            onThinking: () => {},
            onText,
            onFileOpen,
            onFileProgress,
            onFileChange,
            onDone,
            onError,
          });
          break;
        }

        // ── Fix bug ────────────────────────────────────────────────────────
        case 'fix_bug':
          onAgentSwitch('debugger');
          await this.autofixAgent.fix({
            error: { message, type: 'generic', raw: message },
            files: resolvedFiles,
            sessionId,
            memory,
            onThinking,
            onFileOpen,
            onFileProgress,
            onFileChange,
            onDone,
            onError,
          });
          break;

        // ── Suggestions ────────────────────────────────────────────────────
        case 'suggest_next': {
          const system = this.promptBuilder.buildSuggestionPrompt(resolvedFiles ?? {});
          const raw    = await this.aiClient.chatOnce({
            system,
            messages: [{ role: 'user', content: message }],
            maxTokens: 900,
            temperature: 0.3,
          });
          const { intro, suggestions } = this.extractSuggestionPayload(raw);
          onText(intro);
          onDone({ mode: 'suggest', intro, suggestions });
          break;
        }

        // ── ALL build intents → single builderAgent ────────────────────────
        // build_feature, improve_ui, refactor, full_app, general (with project)
        // The builderAgent uses 7-file rule + planning via system prompt.
        // isLarge flag is passed as context hint only — no extra API call.
        case 'build_feature':
        case 'improve_ui':
        case 'refactor':
        case 'full_app':
        case 'replace_app':
        case 'general':
        default: {
          if (!projectActive && detectedIntent === 'general') {
            // No project yet, treat as chat
            const system = this.promptBuilder.buildChatPrompt();
            await this.aiClient.streamChat({
              system,
              messages: [{ role: 'user', content: message }],
              onThinking: () => {},
              onText,
              onFileOpen,
              onFileProgress,
              onFileChange,
              onDone,
              onError,
            });
            break;
          }

          // Map agent label for UI
          const agentLabel: AgentType =
            detectedIntent === 'improve_ui'   ? 'ui' :
            detectedIntent === 'refactor'     ? 'refactor' :
            detectedIntent === 'full_app'     ? 'full_app' :
            detectedIntent === 'replace_app'  ? 'full_app' :
            'builder';

          onAgentSwitch(agentLabel);

          await this.builderAgent.run({
            message,
            files: resolvedFiles,
            sessionId,
            history,
            memory,
            isLarge,
            intent: detectedIntent,
            onThinking,
            onText,
            onFileOpen,
            onFileProgress,
            onFileChange,
            onPlanSteps,
            onDone,
            onError,
          });
          break;
        }
      }
    } catch (err) {
      onError(err as Error);
    }
  }

  getStatus(sessionId: string): string {
    return this.statusMap.get(sessionId) || 'idle';
  }

  private normalizeMemory(raw: unknown): AgentMemory | undefined {
    if (!raw || typeof raw !== 'object') return undefined;
    const m = raw as Record<string, unknown>;
    return {
      projectType: typeof m.projectType === 'string' ? m.projectType : undefined,
      projectName: typeof m.projectName === 'string' ? m.projectName : undefined,
      recentFiles: Array.isArray(m.recentFiles) ? m.recentFiles.map(String) : [],
      summary:     typeof m.summary === 'string' ? m.summary : undefined,
      snapshot:    m.snapshot && typeof m.snapshot === 'object'
        ? { dependencies: Array.isArray((m.snapshot as any).dependencies) ? (m.snapshot as any).dependencies.map(String) : [] }
        : undefined,
    };
  }

  /**
   * Single fused classification — replaces classifyIntent() + ScopeAnalyzer.
   * 1 API call instead of 2.
   */
  private async classifyFused(
    message: string,
    ctx?: { projectActive?: boolean; history?: Array<{ role: string; content: string }> }
  ): Promise<{ detectedIntent: Intent; isLarge: boolean }> {
    const system  = this.promptBuilder.buildFusedClassifierPrompt(!!ctx?.projectActive);
    const history = (ctx?.history ?? []).slice(-4).map(h => ({ role: h.role as any, content: h.content }));

    const raw = await this.aiClient.chatOnce({
      system,
      messages: [...history, { role: 'user', content: message }],
      maxTokens: 120,
      temperature: 0,
    });

    const json = this.extractFirstJson(raw);
    if (!json) return { detectedIntent: 'general', isLarge: false };

    try {
      const parsed  = JSON.parse(json);
      const allowed: Intent[] = ['build_feature','fix_bug','improve_ui','refactor','explain','chat','general','suggest_next','full_app','replace_app'];
      const intent  = allowed.includes(parsed.intent) ? parsed.intent as Intent : 'general';
      const isLarge = Boolean(parsed.isLarge);
      return { detectedIntent: intent, isLarge };
    } catch {
      return { detectedIntent: 'general', isLarge: false };
    }
  }

  private extractSuggestionPayload(raw: string): {
    intro: string;
    suggestions: Array<{ id: string; label: string; message: string }>;
  } {
    const fallback = {
      intro: 'Posso sugerir alguns próximos passos. Escolha um abaixo:',
      suggestions: [] as Array<{ id: string; label: string; message: string }>,
    };

    const json = this.extractFirstJson(raw);
    if (!json) return fallback;

    try {
      const parsed = JSON.parse(json);
      const intro  = String(parsed.intro || fallback.intro);
      const suggestions: Array<{ id: string; label: string; message: string }> = [];

      for (const s of (Array.isArray(parsed.suggestions) ? parsed.suggestions : []).slice(0, 6)) {
        if (!s) continue;
        const id      = String(s.id || Math.random().toString(16).slice(2));
        const label   = String(s.label || '').trim();
        const message = String(s.message || '').trim();
        if (!label || !message) continue;
        suggestions.push({ id, label, message });
      }

      return { intro, suggestions };
    } catch {
      return fallback;
    }
  }

  private extractFirstJson(raw: string): string | null {
    if (!raw) return null;
    const fenced = raw.match(/```json\s*([\s\S]*?)```/i);
    if (fenced) return fenced[1].trim();
    const a = raw.indexOf('{');
    const b = raw.lastIndexOf('}');
    if (a >= 0 && b > a) return raw.slice(a, b + 1).trim();
    return null;
  }
}
