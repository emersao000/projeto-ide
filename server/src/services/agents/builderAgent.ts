import { AIClient, FileChange } from '../ai/aiClient';
import { PromptBuilder } from '../ai/promptBuilder';
import { SelfValidator } from './selfValidator';

interface BuilderOptions {
  message: string;
  files?: Record<string, string>;
  sessionId?: string;
  history?: Array<{ role: string; content: string }>;
  intent?: string;      // hint from orchestrator (improve_ui, refactor, full_app, etc.)
  isLarge?: boolean;    // hint: user wants a full app (many pages)
  memory?: {
    projectType?: string;
    projectName?: string;
    recentFiles?: string[];
    summary?: string;
    snapshot?: { dependencies?: string[] };
  };
  onThinking: (text: string) => void;
  onText: (text: string) => void;
  onFileOpen: (info: { type: FileChange['type']; path: string }) => void;
  onFileProgress: (info: { path: string; line: string }) => void;
  onFileChange: (change: FileChange) => void;
  onPlanSteps?: (steps: string[]) => void; // dynamic todo list from model's PLAN: block
  onDone: (result: unknown) => void;
  onError: (err: Error) => void;
}

const MAX_CORRECTION_ROUNDS = 2;

/**
 * BuilderAgent v2 — Lovable-style, single API call.
 *
 * Previously: reasonOnce() [plan] + streamChat() [execute] = 2 API calls per build.
 * Now: single streamChat() with planning embedded in the system prompt.
 *
 * The model plans (PLAN block) then immediately executes (file blocks) in one pass.
 * This halves the API calls and latency for every build request.
 */
export class BuilderAgent {
  private aiClient: AIClient;
  private promptBuilder: PromptBuilder;
  private validator: SelfValidator;

  constructor() {
    this.aiClient     = new AIClient();
    this.promptBuilder = new PromptBuilder();
    this.validator     = new SelfValidator();
  }

  async run(options: BuilderOptions): Promise<void> {
    const {
      message, files, sessionId, history = [], memory, intent, isLarge,
      onThinking, onText, onFileOpen, onFileProgress, onFileChange, onPlanSteps, onDone, onError,
    } = options;

    try {
      const baseSystemPrompt = this.promptBuilder.buildSystemPrompt(files, sessionId, memory);

      const historyMsgs = (history || [])
        .slice(-6)
        .filter(h => h.content?.trim())
        .map(h => ({ role: h.role as 'user' | 'assistant', content: h.content }));

      // VFS tracks all file changes for the correction loop
      const vfs: Record<string, string> = { ...(files || {}) };
      const trackingFileChange = (change: FileChange) => {
        if (change.type === 'delete') delete vfs[change.path];
        else if (change.content !== undefined) vfs[change.path] = change.content;
        onFileChange(change);
      };

      // Build intent-specific instructions appended to the base system prompt
      const intentHint = this.buildIntentHint(intent, isLarge);

      // Single streamChat call — model plans then executes in one response
      // maxTokens cap: limits reasoning overhead to ~20s (4000 output tokens ≈ 20s on deepseek-chat)
      await this.aiClient.streamChat({
        system: `${baseSystemPrompt}${intentHint}`,
        model: 'deepseek-chat',
        maxTokens: 12000, // 7 arquivos completos precisam de espaço — 6000 truncava arquivos
        messages: [...historyMsgs, { role: 'user', content: message }],
        onThinking,
        onText,
        onFileOpen,
        onFileProgress,
        onFileChange: trackingFileChange,
        onPlanSteps,   // ← dynamic todo list from model's own PLAN: block
        onDone: async () => {
          await this.correctionLoop({
            vfs,
            baseSystemPrompt,
            historyMsgs,
            onThinking,
            onText,
            onFileOpen,
            onFileProgress,
            onFileChange: trackingFileChange,
            onDone,
            onError,
          });
        },
        onError,
      });

    } catch (err) {
      onError(err as Error);
    }
  }

  /**
   * Build a short intent-specific appendix for the system prompt.
   * Replaces the old separate reasoner planning step.
   */
  private buildIntentHint(intent?: string, isLarge?: boolean): string {
    const QUALITY_BASELINE = `

## QUALITY STANDARD (NON-NEGOTIABLE)

VISUAL:
- Use design system tokens: bg-background, bg-card, text-foreground, bg-primary, text-muted-foreground
- glass-card class for all card surfaces — never bg-white or bg-gray-*
- rounded-xl, p-4/p-6, shadow-sm on every card — never flat unstyled divs
- Icons from lucide-react on section headers and interactive elements
- hover:bg-secondary/60 + transition-all duration-200 on all clickable elements
- Status badges: small rounded-full pills with bg-*/10 text-* (success/destructive/warning/muted)
- font-display (Space Grotesk) for headings, font-body (Inter) for body text

LAYOUT:
- Responsive: grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 (adjust to content)
- Tables: hover:bg-secondary/40 on rows, proper column alignment
- Forms: labeled inputs, visible error states, loading state on submit
- Every page: min-h-screen bg-background, consistent px-6 py-6 padding

DATA & CONTENT (CRITICAL — LIKE LOVABLE/BOLT.NEW):
- ALWAYS create a src/data/mockData.ts (or inline mock arrays) with 5–15 realistic records
- Mock data must match the project domain: e-commerce → real products with prices/images/ratings; dashboard → real metrics with trends; social → real user profiles with avatars/bios
- Use real-sounding names (João Silva, Maria Oliveira, Carlos Santos), real prices (R$ 129,90), real dates (2024-01-15), real emails (joao@empresa.com)
- Charts/graphs: always pre-populate with 6–12 months of realistic trend data
- Avatars: use https://api.dicebear.com/7.x/avataaars/svg?seed=NAME for user avatars
- Product images: use https://picsum.photos/seed/KEYWORD/400/300 for product/content images
- NEVER use: "Lorem ipsum", "Item 1", "User 1", "Test", "Exemplo", "...", placeholder text
- Every list, table, card grid must have 4–8 pre-filled items on first load

CODE:
- useState for tabs, filters, modals, toggles — no dead UI
- Every interactive element does something (state change or navigation)
- No "// TODO" comments — implement it or remove it
- All imports explicit at the top of every file`;

    if (intent === 'improve_ui') {
      return `${QUALITY_BASELINE}

## MODE: UI IMPROVEMENT
Read existing files first. Match current design tokens exactly.
Improve: spacing, shadows, hover states, transitions, empty states.
Surgical edits only — zero logic changes.`;
    }

    if (intent === 'refactor') {
      return `

## MODE: REFACTOR
Improve structure WITHOUT changing behavior or visuals.
Extract reusable components/hooks, improve naming, add TypeScript types.
Zero behavior or UI changes.`;
    }

    if (intent === 'replace_app' || isLarge) {
      // Build the list of existing deletable files to pass to the model
      return `${QUALITY_BASELINE}

## MODE: REPLACE APP — FULL REPLACEMENT FROM SCRATCH

The user wants to REPLACE the current project with a completely DIFFERENT application.
This means you must DELETE old files AND create the new app in a single response.

### STEP 1 — DELETE ALL OLD APP FILES
Scan the file list above. For EVERY file that belongs to the old app, emit a delete block:
  - src/pages/* → delete ALL
  - src/components/* → delete ALL  
  - src/contexts/* → delete ALL
  - src/hooks/* → delete ALL (except generic utility hooks you'll reuse)
  - src/data/* → delete ALL
  - src/store/* → delete ALL

KEEP these (do NOT delete):
  - src/main.tsx (will be updated)
  - src/index.css (will be updated with new design tokens)
  - package.json (will be updated if new deps needed)
  - vite.config.ts, tailwind.config.js, tsconfig.json, postcss.config.js

### STEP 2 — BUILD THE NEW APP FRESH
After all delete blocks, create the new app files (max 7 including updates):
  Slot 1: src/App.tsx — fresh router with only the NEW routes (wipe all old routes)
  Slot 2: src/index.css — fresh design tokens matching the new app's theme
  Slots 3–7: New pages/components for the new app

### MANDATORY RULES:
- NEVER import or reference any deleted component in the new files
- App.tsx must have ZERO routes pointing to deleted pages
- index.css must have design tokens suited to the NEW app (not the old one)
- Mock data must match the NEW domain (not the old one)
- The new app must work independently, as if the old one never existed

### OUTPUT ORDER:
1. All delete: blocks first (clean slate)
2. Then update: App.tsx (empty router → new routes)  
3. Then update: index.css (new theme)
4. Then create: new pages/components`;
    }

    if (intent === 'full_app') {
      return `${QUALITY_BASELINE}

## MODE: FULL APP — 7-FILE FOUNDATION
Slots 1–7 MUST be allocated as follows (in order):
  1. package.json — only if new deps needed
  1. App.tsx — router with ALL pages wired (even placeholders for pages not yet built)
  2. src/components/Layout.tsx — sidebar + header, nav links for EVERY planned route
  3–7. Pages and components — fully built, no skeletons

Layout rules:
- Sidebar: fixed left, collapsible, nav item per planned page, active highlight
- Header: sticky top, page title, user avatar
- Every nav link must point to a real <Route> in App.tsx

End response with: "Base criada! Me peça para continuar e adicionarei as páginas restantes."`;
    }

    return `${QUALITY_BASELINE}

## MODE: BUILD
Complete the requested feature fully — no skeletons, no TODOs.
The 7-file budget MUST include integration files:
  - If adding pages → App.tsx (routes) + Layout.tsx (nav links) count as 2 of your 7 slots
  - Remaining 5 slots: the actual pages/components requested
All files in the same response must be wired together and work on first load.`;
  }

  // ── Correction loop (unchanged — already lean) ──────────────────────────────
  private async correctionLoop(opts: {
    vfs: Record<string, string>;
    baseSystemPrompt: string;
    historyMsgs: Array<{ role: 'user' | 'assistant'; content: string }>;
    onThinking: (t: string) => void;
    onText: (t: string) => void;
    onFileOpen: (info: { type: FileChange['type']; path: string }) => void;
    onFileProgress: (info: { path: string; line: string }) => void;
    onFileChange: (change: FileChange) => void;
    onDone: (result: unknown) => void;
    onError: (err: Error) => void;
  }): Promise<void> {
    const { vfs, baseSystemPrompt, historyMsgs, onThinking, onText, onFileOpen, onFileProgress, onFileChange, onDone, onError } = opts;

    for (let round = 1; round <= MAX_CORRECTION_ROUNDS; round++) {
      const validation = this.validator.validate(vfs);

      if (!validation.hasIssues) {
        onDone({ validated: true, rounds: round - 1 });
        return;
      }

      onThinking(`Validação round ${round}: ${validation.summary}\nCorrigindo automaticamente...`);

      const correctionSystem  = this.validator.buildCorrectionSystemPrompt(baseSystemPrompt, validation, vfs);
      const correctionMessage = this.validator.buildCorrectionUserMessage(validation);

      await new Promise<void>((resolve, reject) => {
        this.aiClient.streamChat({
          system: correctionSystem,
          model: 'deepseek-chat',
          messages: [...historyMsgs, { role: 'user', content: correctionMessage }],
          onThinking,
          onText,
          onFileOpen,
          onFileProgress,
          onFileChange,
          onDone: () => resolve(),
          onError: (err) => reject(err),
        }).catch(reject);
      });
    }

    const finalValidation = this.validator.validate(vfs);
    if (finalValidation.hasIssues) {
      onThinking(`Após ${MAX_CORRECTION_ROUNDS} rounds: ${finalValidation.issueCount} issue(s) restantes — pode precisar de revisão manual.`);
    }
    onDone({ validated: true, rounds: MAX_CORRECTION_ROUNDS, remainingIssues: finalValidation.issueCount });
  }
}
