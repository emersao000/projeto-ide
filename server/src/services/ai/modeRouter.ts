import type { BuildScope, ScopeAnalysis } from './scopeAnalyzer';
import type { Intent } from '../agents/orchestrator';

/**
 * ModeRouter
 *
 * Single responsibility: given an intent + scope analysis,
 * decide which execution pipeline to activate.
 *
 * Three modes:
 *   "chat"      → no build, just conversation
 *   "full_app"  → FullAppAgent pipeline (blueprint → phased build)
 *   "feature"   → standard BuilderAgent pipeline (plan steps → build)
 */

export type ExecutionMode = 'chat' | 'full_app' | 'feature';

export interface RoutingDecision {
  mode: ExecutionMode;
  reason: string;
}

export class ModeRouter {
  route(intent: Intent, scopeAnalysis?: ScopeAnalysis): RoutingDecision {
    // Non-build intents go to chat/simple handling
    if (intent === 'chat' || intent === 'explain') {
      return { mode: 'chat', reason: 'conversational intent' };
    }

    if (intent === 'fix_bug') {
      return { mode: 'feature', reason: 'bug fix is always a contained change' };
    }

    if (intent === 'improve_ui') {
      return { mode: 'feature', reason: 'UI improvement is a contained change' };
    }

    if (intent === 'refactor') {
      return { mode: 'feature', reason: 'refactor is a contained structural change' };
    }

    if (intent === 'suggest_next') {
      return { mode: 'chat', reason: 'suggestion mode, no build' };
    }

    // For build_feature and general: let scope analysis decide
    if (intent === 'build_feature' || intent === 'general') {
      if (!scopeAnalysis) {
        return { mode: 'feature', reason: 'no scope analysis available, defaulting to feature' };
      }

      if (scopeAnalysis.scope === 'full_app') {
        return { mode: 'full_app', reason: scopeAnalysis.reasoning };
      }

      return { mode: 'feature', reason: scopeAnalysis.reasoning };
    }

    // Intent was already explicitly classified as full_app by the intent classifier
    if (intent === 'full_app') {
      // Even if intent says full_app, verify with scope (defense in depth)
      if (scopeAnalysis && scopeAnalysis.scope === 'feature') {
        // Scope says it's small — trust scope over intent classifier
        return { mode: 'feature', reason: `scope overrides intent: ${scopeAnalysis.reasoning}` };
      }
      return { mode: 'full_app', reason: scopeAnalysis?.reasoning || 'intent classified as full_app' };
    }

    return { mode: 'feature', reason: 'default fallback' };
  }
}
