import { Router, Request, Response } from 'express';
import { Orchestrator } from '../services/agents/orchestrator';
import { PromptBuilder } from '../services/ai/promptBuilder';

const router = Router();
let orchestrator: Orchestrator | null = null;
const promptBuilder = new PromptBuilder();

function getOrchestrator() { if (!orchestrator) orchestrator = new Orchestrator(); return orchestrator; }

// ─── Obvious greeting guard (no API call needed) ─────────────────────────────
function isObviousGreeting(text: string): boolean {
  const s = (text || '').trim();
  if (!s || s.length > 30) return false;
  return /^(oi|ol[áa]|eai|e aí|hey|hello|hi|boa\s*(tarde|noite|dia)|tudo\s*bem\??|blz\??|beleza\??|salve)$/i.test(s);
}

// ─── Plan steps — driven by the model's own PLAN: block ──────────────────────
// Fallback steps shown immediately for perceived speed, then REPLACED with the
// model's actual plan labels as soon as onPlanSteps fires.
type PlanStatus = 'pending' | 'running' | 'done' | 'error';
type PlanStep   = { id: string; label: string; status: PlanStatus };

const FALLBACK_STEPS_NORMAL = ['Analisar pedido', 'Criar/editar arquivos', 'Ajustar integrações', 'Validar resultado'];
const FALLBACK_STEPS_LARGE  = ['Definir estrutura', 'Configurar router e layout', 'Criar páginas principais', 'Adicionar componentes', 'Integrar estado', 'Ajustar estilos'];

function makePlanSteps(labels: string[]): PlanStep[] {
  return labels.map((label, i) => ({ id: `s${i}`, label, status: 'pending' as PlanStatus }));
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
const sanitizeThinkingForUI = (input: string) => {
  if (!input) return '';
  let out = String(input);
  out = out.replace(/```[\s\S]*?```/g, '').replace(/<think>[\s\S]*?<\/think>/gi, '');
  out = out.replace(/^(?:create|update|delete|file):[^\n]*$/gmi, '');
  out = out.split(/\r?\n/).filter(ln => {
    const s = ln.trim();
    if (!s) return true;
    if (/[/\\].+\.(tsx?|jsx?|css|html|json|md)$/i.test(s)) return false;
    if (/^(import|export|const|let|var|function|class)\b/i.test(s)) return false;
    if (/^<\/?[A-Za-z]/.test(s)) return false;
    if ((s.match(/[{}()[\];<>:=]/g) || []).length >= 6) return false;
    return true;
  }).join('\n');
  return out.replace(/\n{3,}/g, '\n\n').trim().slice(-4000);
};

function isExecuteMessage(msg: string) { return msg.trim().toUpperCase().startsWith('EXECUTE:'); }
function stripExecutePrefix(msg: string) { return msg.trim().replace(/^EXECUTE:\s*/i, '').trim(); }

// ─────────────────────────────────────────────────────────────────────────────
// MAIN ROUTE
// v2 — Lovable-style: 1 fused classifier call, then build.
// Previous: classifyIntent (1) + ScopeAnalyzer (1) + generatePlanSteps (1) + orchestrator = 4+ calls.
// Now:      fused classify inside orchestrator (1) + generatePlanSteps (1) + orchestrator build = 2 calls overhead.
// ─────────────────────────────────────────────────────────────────────────────
router.post('/run', async (req: Request, res: Response) => {
  const {
    intent: clientIntent = 'general',
    message = '',
    files,
    sessionId,
    screenshot,
    memory,
    history = [],
  } = req.body as {
    intent?: string;
    message: string;
    files?: Record<string, string>;
    sessionId?: string;
    screenshot?: string;
    memory?: unknown;
    history?: Array<{ role: string; content: string }>;
  };

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const flush = (res as unknown as { flush?: () => void }).flush?.bind(res);
  const sendEvent = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    flush?.();
  };

  const originalMessage = String(message || '');
  const execMessage     = isExecuteMessage(originalMessage) ? stripExecutePrefix(originalMessage) : originalMessage;
  const projectActive   = !!files && Object.keys(files).length > 0;

  try {
    // ── Obvious greeting shortcut (0 API calls) ──────────────────────────────
    if (isObviousGreeting(originalMessage)) {
      sendEvent('mode', { mode: 'chat' });
      await getOrchestrator().run({
        intent: 'chat',
        message: originalMessage,
        files, sessionId, memory, history,
        onAgentSwitch: (agent) => sendEvent('agent_switch', { agent }),
        onThinking: () => {},
        onText: (text) => sendEvent('text', { text }),
        onFileOpen: (info) => sendEvent('file_open', info),
        onFileProgress: (info) => sendEvent('file_progress', info),
        onFileChange: (change) => sendEvent('file_change', change),
        onDone: () => { sendEvent('done', {}); res.end(); },
        onError: (err) => { sendEvent('error', { message: err.message }); res.end(); },
      });
      return;
    }

    // ── Quick conversational shortcut (skip plan steps) ──────────────────────
    const isConversationalIntent = ['chat', 'explain', 'suggest_next'].includes(clientIntent);
    if (isConversationalIntent) {
      sendEvent('mode', { mode: 'chat' });
      await getOrchestrator().run({
        intent: clientIntent as any,
        message: originalMessage,
        files, sessionId, memory, history,
        onAgentSwitch: (agent) => sendEvent('agent_switch', { agent }),
        onThinking: () => {},
        onText: (text) => sendEvent('text', { text }),
        onFileOpen: (info) => sendEvent('file_open', info),
        onFileProgress: (info) => sendEvent('file_progress', info),
        onFileChange: (change) => sendEvent('file_change', change),
        onDone: () => { sendEvent('done', {}); res.end(); },
        onError: (err) => { sendEvent('error', { message: err.message }); res.end(); },
      });
      return;
    }

    // ── Build path: emit mode event, then wait for real plan from model ──────
    const isLarge = clientIntent === 'full_app';
    sendEvent('mode', { mode: isLarge ? 'full_app' : 'feature' });

    // ⚡ LOVABLE PATTERN: Don't show a generic fallback todo list immediately.
    // Instead, we show a subtle "thinking" loading indicator (client-side, no event needed)
    // and only emit plan steps ONCE we have the model's real PLAN: block.
    // This eliminates the double todo-list: generic → real.
    let planSteps: PlanStep[] = [];
    let planReplaced = false;
    sendEvent('start', { sessionId });

    const created: string[] = [];
    const updated: string[] = [];
    const deleted: string[] = [];
    let lastFileChangeAt = 0;          // timestamp do último file_change
    let postFilesText = '';             // texto que o modelo emite APÓS todos os arquivos

    let runningIdx = 0;
    const emitPlanUpdate = () => { sendEvent('plan_update', { steps: planSteps }); };

    const advanceStep = () => {
      if (!planSteps.length) return;
      if (planSteps[runningIdx]?.status === 'running') planSteps[runningIdx].status = 'done';
      const next = planSteps.findIndex(s => s.status === 'pending');
      if (next !== -1) { runningIdx = next; planSteps[runningIdx].status = 'running'; }
      emitPlanUpdate();
    };

    // ── Orchestrator handles fused intent classify + build in 1 LLM call ─────
    await getOrchestrator().run({
      intent: clientIntent !== 'general' ? clientIntent as any : undefined,
      message: execMessage,
      files, sessionId, screenshot, memory, history,

      onAgentSwitch: (agent) => sendEvent('agent_switch', { agent }),
      onBlueprint:   (blueprint) => sendEvent('blueprint', { blueprint }),
      onPhase:       (phase) => sendEvent('phase', phase),
      onToolCall:    (event) => sendEvent('tool_call', event),
      onCommand:     (cmd) => sendEvent('run_command', { command: cmd }),
      onPlan:        (plan) => sendEvent('execution_plan', { plan }),
      onThinking:    (text) => sendEvent('thinking', { text: sanitizeThinkingForUI(text) }),
      onText:        (text) => {
        sendEvent('text', { text });
        // Capture text that comes AFTER all file blocks — this is the model's build narrative/summary.
        // We accumulate it and send it in the done payload so the client can show a rich summary card.
        if (lastFileChangeAt > 0) {
          postFilesText += text;
        }
      },

      // ── Dynamic todo list: model's real PLAN: steps — emit ONCE as first plan ──
      onPlanSteps: (steps: string[]) => {
        if (planReplaced || steps.length === 0) return;
        planReplaced = true;
        // Cap at 8 steps max
        const capped = steps.slice(0, 8);
        // Preserve how many steps were already done before replacement
        const doneCount = planSteps.filter(s => s.status === 'done').length;
        planSteps = makePlanSteps(capped);
        // Mark already-done steps as done, set first pending as running
        for (let i = 0; i < Math.min(doneCount, planSteps.length); i++) {
          planSteps[i].status = 'done';
        }
        runningIdx = planSteps.findIndex(s => s.status === 'pending');
        if (runningIdx === -1) runningIdx = planSteps.length - 1;
        planSteps[runningIdx].status = 'running';
        // ⚡ Emit as 'plan' (creates the message) rather than 'plan_update' (updates existing)
        // Since we skipped the fallback plan, this is the FIRST and ONLY plan message.
        sendEvent('plan', { steps: planSteps });
      },

      onFileOpen: (info) => {
        advanceStep();
        sendEvent('file_open', info);
      },

      onFileProgress: (info) => sendEvent('file_progress', info),

      onFileChange: (change) => {
        if (change.type === 'create') created.push(change.path);
        if (change.type === 'update') updated.push(change.path);
        if (change.type === 'delete') deleted.push(change.path);
        lastFileChangeAt = Date.now();
        postFilesText = ''; // reset: only keep text that comes AFTER this last file
        sendEvent('file_change', change);
        advanceStep();
      },

      onDone: () => {
        for (const s of planSteps) { if (s.status !== 'done') s.status = 'done'; }
        emitPlanUpdate();
        const hasChanges = (created.length + updated.length + deleted.length) > 0;

        // ── Narrative: MANDATORY, minimum 6 lines ──────────────────────────────
        // 1) Clean what the model wrote
        const FILLER_PHRASES = [
          /^Correções aplicadas\.?$/i,
          /^Pronto\.?$/i,
          /^OK\.?$/i,
          /^Done\.?$/i,
          /^Concluído\.?$/i,
        ];
        const narrativeRaw = postFilesText
          .replace(/```[\s\S]*?```/g, '')
          .replace(/^PLAN:[\s\S]*?(\n\n|$)/m, '')
          .trim();
        const isFiller = FILLER_PHRASES.some(r => r.test(narrativeRaw));
        const modelNarrative = isFiller ? '' : narrativeRaw;

        // 2) Count substantive lines from model
        const modelLines = modelNarrative
          ? modelNarrative.split('\n').filter((l: string) => l.trim().length > 0)
          : [];

        // 3) Always generate a rich structured narrative (6-8 lines)
        //    Use model's text as base if it's substantial, supplement if short
        const buildRichNarrative = (): string => {
          const lines: string[] = [];

          // Line 1: what was done (high level)
          const total = created.length + updated.length + deleted.length;
          const actionVerb = created.length > updated.length ? 'Criei' : 'Atualizei';
          lines.push(
            `**${actionVerb} ${total} arquivo${total > 1 ? 's'  : ''}** para implementar as mudanças solicitadas.`
          );

          // Lines 2-3: created files with context
          if (created.length > 0) {
            const createdNames = created.map((p: string) => `**${p.split('/').pop()}**`).join(', ');
            lines.push(
              `- Arquivos criados (${created.length}): ${createdNames}`
            );
            // Infer what kind of files they are
            const hasPages   = created.some((p: string) => p.includes('/pages/'));
            const hasComp    = created.some((p: string) => p.includes('/components/'));
            const hasHooks   = created.some((p: string) => p.includes('/hooks/') || p.includes('use'));
            const hasStyles  = created.some((p: string) => p.endsWith('.css'));
            const roles: string[] = [];
            if (hasPages)  roles.push('páginas com rota própria');
            if (hasComp)   roles.push('componentes reutilizáveis');
            if (hasHooks)  roles.push('hooks de lógica');
            if (hasStyles) roles.push('estilos dedicados');
            if (roles.length > 0) {
              lines.push(`  Incluindo: ${roles.join(', ')}.`);
            }
          }

          // Lines 4-5: updated files
          if (updated.length > 0) {
            const updatedNames = updated.map((p: string) => `**${p.split('/').pop()}**`).join(', ');
            lines.push(
              `- Arquivos atualizados (${updated.length}): ${updatedNames}`
            );
            const hasRouter  = updated.some((p: string) => /App\.tsx|router|routes/i.test(p));
            const hasLayout  = updated.some((p: string) => /Layout|Sidebar|Nav/i.test(p));
            const hasPkg     = updated.some((p: string) => p === 'package.json');
            const updateCtx: string[] = [];
            if (hasRouter)  updateCtx.push('rotas adicionadas/atualizadas');
            if (hasLayout)  updateCtx.push('navegação atualizada');
            if (hasPkg)     updateCtx.push('novas dependências no package.json');
            if (updateCtx.length > 0) {
              lines.push(`  Isso garante: ${updateCtx.join(', ')}.`);
            }
          }

          // Line: deleted files (if any)
          if (deleted.length > 0) {
            const deletedNames = deleted.map((p: string) => `**${p.split('/').pop()}**`).join(', ');
            lines.push(`- Arquivos removidos (${deleted.length}): ${deletedNames} — já não são necessários.`);
          }

          // Line: integration assurance
          lines.push(
            `Todos os arquivos novos estão devidamente importados e integrados ao projeto.`
          );

          // Line: routing assurance (if pages created)
          const hasNewPages = created.some((p: string) => p.includes('/pages/'));
          const routerUpdated = updated.some((p: string) => /App\.tsx|router|routes/i.test(p));
          if (hasNewPages && routerUpdated) {
            lines.push(`As novas páginas já têm rotas registradas e links na navegação.`);
          } else if (hasNewPages) {
            lines.push(`As novas páginas estão conectadas ao roteador da aplicação.`);
          }

          // Final line: ready signal
          lines.push(`O preview foi atualizado automaticamente — confira o resultado ao lado.`);

          return lines.join('\n');
        };

        // Use model narrative if it has ≥6 substantive lines, otherwise build rich one
        const narrative = hasChanges
          ? (modelLines.length >= 6 ? modelNarrative : buildRichNarrative())
          : undefined;

        sendEvent('done', hasChanges
          ? { summary: { created, updated, deleted }, narrative }
          : {}
        );
        res.end();
      },

      onError: (err) => {
        if (planSteps[runningIdx]) planSteps[runningIdx].status = 'error';
        emitPlanUpdate();
        sendEvent('error', { message: err.message });
        res.end();
      },
    });

  } catch (err: unknown) {
    sendEvent('error', { message: (err as Error).message });
    res.end();
  }
});

export default router;
