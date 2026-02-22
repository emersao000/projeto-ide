import { AIClient } from './aiClient';

/**
 * ScopeAnalyzer
 *
 * Single responsibility: given a user message and context,
 * reason about the STRUCTURAL SCOPE of what needs to be built.
 *
 * It does NOT classify intent (chat vs build). That already happened upstream.
 * It only answers: "how big is this build request?"
 *
 * Returns:
 *   "full_app"     — multi-page product: needs router, layout, multiple screens, data layer
 *   "feature"      — single contained addition: 1-3 files, one behavior, one screen
 *   "ambiguous"    — cannot determine scope confidently (caller should default to "feature")
 */

export type BuildScope = 'full_app' | 'feature' | 'ambiguous';

export interface ScopeAnalysis {
  scope: BuildScope;
  complexity: 1 | 2 | 3 | 4 | 5;  // 1=trivial, 2=simple, 3=medium, 4=large, 5=system
  reasoning: string;
  estimatedPages: number;
  estimatedFiles: number;
  needsRouter: boolean;
  needsDataLayer: boolean;
  needsLayout: boolean;
  needsAuth: boolean;
}

/**
 * Complexity scale:
 *  1 — trivial:  1 file, no new concepts (button, text change, color fix)
 *  2 — simple:   2-4 files, single new component or behavior
 *  3 — medium:   5-10 files, new page or feature with state
 *  4 — large:    10-20 files, multiple pages, routing, shared state
 *  5 — system:   20+ files, full product (layout + pages + data + auth + theme)
 *
 * Used to tune:
 *  - LLM maxTokens
 *  - Blueprint depth
 *  - Number of plan steps
 *  - Whether to activate FullApp pipeline
 */
export function complexityConfig(complexity: number) {
  const configs = {
    1: { maxTokens: 4000,  maxSteps: 3,  blueprintDepth: 'minimal' },
    2: { maxTokens: 6000,  maxSteps: 6,  blueprintDepth: 'minimal' },
    3: { maxTokens: 10000, maxSteps: 9,  blueprintDepth: 'standard' },
    4: { maxTokens: 14000, maxSteps: 12, blueprintDepth: 'detailed' },
    5: { maxTokens: 20000, maxSteps: 16, blueprintDepth: 'full' },
  } as const;
  const key = Math.max(1, Math.min(5, complexity)) as keyof typeof configs;
  return configs[key];
}

export class ScopeAnalyzer {
  private ai: AIClient;

  constructor() {
    this.ai = new AIClient();
  }

  async analyze(args: {
    message: string;
    projectActive: boolean;
    existingFiles?: Record<string, string>;
    history?: Array<{ role: string; content: string }>;
  }): Promise<ScopeAnalysis> {
    const { message, projectActive, existingFiles, history = [] } = args;

    const existingFileList = existingFiles
      ? Object.keys(existingFiles).slice(0, 20).join(', ')
      : 'none';

    const system = `You are a software architect analyzing the scope of a build request.

Your ONLY job: estimate the structural complexity of what the user wants built.
Do NOT decide if you will build it. Do NOT classify the intent.
Only reason about scope.

Context:
- Project already has files: ${projectActive}
- Existing files: ${existingFileList || 'none'}

Return STRICT JSON only:
{
  "scope": "full_app" | "feature" | "ambiguous",
  "complexity": <1-5>,
  "reasoning": "one sentence explaining why",
  "estimatedPages": <number>,
  "estimatedFiles": <number>,
  "needsRouter": <boolean>,
  "needsDataLayer": <boolean>,
  "needsLayout": <boolean>,
  "needsAuth": <boolean>
}

Complexity scale (be precise — this drives token budget and pipeline depth):
  1 = trivial:  1 file, no new concepts (single button, color change, text fix)
  2 = simple:   2-4 files, one new component or behavior
  3 = medium:   5-10 files, new page or feature with local state
  4 = large:    10-20 files, multiple pages, routing, shared data
  5 = system:   20+ files, complete product (layout + pages + data layer + auth + theme)

Scope definitions:

"full_app"
  What fulfilling this request would structurally require:
  - 3+ distinct pages or screens that need to coexist
  - A navigation system connecting those pages (sidebar, navbar, tab bar)
  - A data layer with multiple related entities
  - Cross-cutting concerns: auth state, shared layout, theme
  - A real company would call this a "product" or "system"

"feature"
  What fulfilling this request would structurally require:
  - 1-2 screens or components
  - Possibly extends an existing page
  - Self-contained: doesn't need a new router or layout system
  - A developer would call this a "task" or "ticket"

"ambiguous"
  The request is too vague to determine scope confidently.

Reasoning approach:
  Think about what a senior developer would need to BUILD to fulfill this request.
  Not the words used. Not the domain. The actual files, screens, and systems required.

Return only JSON.`;

    const raw = await this.ai.chatOnce({
      system,
      messages: [
        ...history.slice(-4).map(h => ({ role: h.role as 'user' | 'assistant', content: h.content })),
        { role: 'user', content: message },
      ],
      maxTokens: 300,
      temperature: 0,
    });

    return this.parse(raw);
  }

  private parse(raw: string): ScopeAnalysis {
    const fallback: ScopeAnalysis = {
      scope: 'ambiguous',
      complexity: 2,
      reasoning: 'Could not parse scope analysis',
      estimatedPages: 1,
      estimatedFiles: 3,
      needsRouter: false,
      needsDataLayer: false,
      needsLayout: false,
      needsAuth: false,
    };

    try {
      const fenced = raw.match(/```json\s*([\s\S]*?)```/i);
      const jsonStr = fenced ? fenced[1].trim() : (() => {
        const a = raw.indexOf('{');
        const b = raw.lastIndexOf('}');
        return a >= 0 && b > a ? raw.slice(a, b + 1) : null;
      })();

      if (!jsonStr) return fallback;

      const parsed = JSON.parse(jsonStr);
      const scope = ['full_app', 'feature', 'ambiguous'].includes(parsed.scope)
        ? parsed.scope as BuildScope
        : 'ambiguous';

      const complexity = Math.max(1, Math.min(5, Number(parsed.complexity) || 1)) as 1|2|3|4|5;
      return {
        scope,
        complexity,
        reasoning: String(parsed.reasoning || ''),
        estimatedPages: Number(parsed.estimatedPages) || 1,
        estimatedFiles: Number(parsed.estimatedFiles) || 1,
        needsRouter: Boolean(parsed.needsRouter),
        needsDataLayer: Boolean(parsed.needsDataLayer),
        needsLayout: Boolean(parsed.needsLayout),
        needsAuth: Boolean(parsed.needsAuth),
      };
    } catch {
      return fallback;
    }
  }
}
