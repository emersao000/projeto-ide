import OpenAI from 'openai';
import dotenv from 'dotenv';
import { runIntegrationGuard } from './integrationGuard';
dotenv.config();

interface StreamChatOptions {
  system: string;
  messages: Array<{ role: string; content: string }>;
  maxTokens?:       number;
  model?:           string; // override padrão (deepseek-reasoner). Use 'deepseek-chat' para execução.
  existingFiles?:   Record<string, string>; // current project FS — used by IntegrationGuard
  onThinking:       (text: string) => void;
  onText:           (text: string) => void;
  onFileOpen:       (info: { type: FileChange['type']; path: string }) => void;
  onFileProgress:   (info: { path: string; line: string }) => void;
  onFileChange:     (change: FileChange) => void;
  onPlanSteps?:     (steps: string[]) => void; // dynamic steps extracted from model's PLAN: block
  onIntegrationError?: (retryInstruction: string, violations: import('./integrationGuard').IntegrationViolation[]) => void;  onDone:           (summary: string) => void;
  onError:          (err: Error) => void;
}

export interface FileChange {
  type: 'create' | 'update' | 'delete';
  path: string;
  content?: string;
  description?: string;
}

function createClient(): OpenAI {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) throw new Error('DEEPSEEK_API_KEY is missing in .env file');
  return new OpenAI({ apiKey, baseURL: 'https://api.deepseek.com' });
}

export class AIClient {
  private client: OpenAI;
  private model = 'deepseek-reasoner';

  constructor() { this.client = createClient(); }



  async chatOnce(opts: { system: string; messages: ChatMessage[]; model?: string; maxTokens?: number; temperature?: number }): Promise<string> {
    // Default to deepseek-chat (fast, cheap) for classification and one-shot calls.
    // Only use deepseek-reasoner when explicitly requested.
    const model = opts.model || 'deepseek-chat';
    const resp = await this.client.chat.completions.create({
      model,
      messages: [
        { role: 'system', content: opts.system },
        ...(opts.messages as any),
      ],
      max_tokens: sanitizeMaxTokens(opts.maxTokens ?? 800),
      temperature: opts.temperature ?? 0.2,
    });
    return (resp.choices?.[0]?.message?.content as string) || '';
  }

  /**
   * reasonOnce — chamada única ao deepseek-reasoner sem streaming.
   * Retorna { thinking, text } para usar no planejamento (FASE 1).
   */
  async reasonOnce(opts: { system: string; messages: Array<{ role: 'user' | 'assistant'; content: string }>; maxTokens?: number }): Promise<{ thinking: string; text: string }> {
    const resp = await this.client.chat.completions.create({
      model: 'deepseek-reasoner',
      max_tokens: sanitizeMaxTokens(opts.maxTokens ?? 4000),
      messages: [
        { role: 'system', content: opts.system },
        ...(opts.messages as any),
      ],
    }) as any;
    const msg = resp.choices?.[0]?.message;
    return {
      thinking: msg?.reasoning_content || '',
      text: msg?.content || '',
    };
  }

  async streamChat(options: StreamChatOptions): Promise<void> {
    const { system, messages, maxTokens: callerMaxTokens, onThinking, onText, onFileOpen, onFileProgress, onFileChange, onDone, onError } = options;
    // FASE 2 usa deepseek-chat (execução rápida, sem reasoning overhead)
    // FASE 1 (planejamento) usa reasonOnce() separadamente nos agentes
    const model = options.model ?? this.model;

    // ── Integration Guard: collect all FileChange events in this response ──────
    const collectedChanges: FileChange[] = [];
    const guardedOnFileChange = (change: FileChange) => {
      collectedChanges.push(change);
      onFileChange(change);
    };

    try {
      let thinkingBuffer = '';
      let lastSentThinking = '';
      // We keep TWO line buffers:
      // - contentBuffer: normal assistant content (safe to show as prose)
      // - reasoningBuffer: model reasoning (NEVER shown as prose), but may contain file blocks
      let contentBuffer = '';
      let reasoningBuffer = '';

      // State machine
      // 'prose'  — normal assistant text shown to user
      // 'inFile' — inside ```create:/update:/delete: block → stream lines live + emit on close
      // 'inCode' — inside plain ```lang block → suppressed
      // 'inPlan' — inside PLAN: block → suppressed (UI has its own plan steps widget)
      // 'inSummary' — inside SUMMARY: block → collected and emitted as a single onSummary event
      type State = 'prose' | 'inFile' | 'inCode' | 'inPlan' | 'inSummary';
      let state: State = 'prose';
      let fileHeader = '';
      let fileContent = '';
      let currentFilePath = '';
      let currentFileType: FileChange['type'] = 'update';

      // ── PLAN / SUMMARY block detection ─────────────────────────────────────
      // PLAN_OPEN_RE: matches any line that IS a "PLAN:" header:
      //   "PLAN:", "PLAN: ", "**PLAN:**", "## PLAN:", "PLAN" alone, etc.
      //   Also catches Portuguese variants like "PLANO:" or "Plano:"
      const PLAN_OPEN_RE = /^(?:#{1,3}\s*)?(?:\*{1,2})?(?:PLAN(?:O)?|plano?)(?:\*{1,2})?:?\s*$/i;
      const PLAN_LINE_RE = /^\s*\d+[.)]\s+/;   // "1. step" or "1) step"

      // SUMMARY capture: prose lines emitted BEFORE the first PLAN: header
      // are treated as the summary — no magic keyword needed.
      // We cap at 6 lines and emit them as one text event.
      let summaryLines: string[] = [];
      let summaryDone  = false;   // true once PLAN: is seen or first file block

      // Dynamic plan steps extracted from PLAN: block
      const extractedPlanSteps: string[] = [];
      let planStepsEmitted = false; // emit onPlanSteps as soon as we exit inPlan

      // FILE_OPEN_RE: matches ```create:path, ```update:path, ```delete:path
      // Requires at least one word char after the colon
      const FILE_OPEN_RE = /^```((?:create|update|delete|file):[^\s`]+)\s*$/;
      // CODE_OPEN_RE: matches ```tsx, ```json etc — requires 1+ letters (NOT bare ```)
      const CODE_OPEN_RE = /^```[a-zA-Z][a-zA-Z0-9]*\s*$/;
      // CLOSE_RE: bare ``` closes any block
      const CLOSE_RE = /^```\s*$/;

      const openFile = (header: string) => {
        const m = header.match(/^(create|update|delete|file):(.+)$/);
        if (!m) return;
        currentFileType = m[1] === 'file' ? 'update' : m[1] as FileChange['type'];
        currentFilePath = m[2].trim();
        fileHeader  = header;
        fileContent = '';
        state = 'inFile';
        // ← Emit immediately so UI can show the card with spinner
        onFileOpen({ type: currentFileType, path: currentFilePath });
      };

      const closeFile = () => {
        if (!fileHeader) return;
        const sanitized = sanitizeFileContent(currentFilePath, fileContent);
        const trimmed = sanitized.trimEnd();

        // ── Syntax pre-check: block broken files BEFORE they reach the VFS ──
        // A truncated file (model hit token limit mid-object) will have unbalanced
        // braces/brackets/parens. Writing it causes a blank screen that's hard to recover from.
        const ext = (currentFilePath.split('.').pop() || '').toLowerCase();
        if (['ts', 'tsx', 'js', 'jsx'].includes(ext) && trimmed.length > 0) {
          const syntaxError = detectTruncation(trimmed);
          if (syntaxError) {
            // Don't write the broken file — let selfValidator catch & fix it instead
            console.warn(`[aiClient] Skipping truncated file ${currentFilePath}: ${syntaxError}`);
            state = 'prose';
            fileHeader = '';
            fileContent = '';
            currentFilePath = '';
            return;
          }
        }

        guardedOnFileChange({ type: currentFileType, path: currentFilePath, content: trimmed });
        state = 'prose';
        fileHeader = '';
        fileContent = '';
        currentFilePath = '';
      };

      // Helper: emit plan steps as soon as we have them (not end-of-stream)
      const emitPlanStepsEarly = () => {
        if (!planStepsEmitted && extractedPlanSteps.length > 0) {
          planStepsEmitted = true;
          options.onPlanSteps?.(extractedPlanSteps);
        }
      };

      const processLine = (line: string, source: 'content' | 'reasoning') => {
        switch (state) {
          case 'prose': {
            const fileOpen = FILE_OPEN_RE.exec(line);
            if (fileOpen) {
              // First file block — flush any summary collected before PLAN:
              if (!summaryDone && summaryLines.length > 0 && source === 'content') {
                onText(summaryLines.join('\n') + '\n');
              }
              summaryDone = true;
              emitPlanStepsEarly();
              openFile(fileOpen[1]);
              return;
            }
            if (CODE_OPEN_RE.test(line)) { state = 'inCode'; return; }

            // Detect PLAN: header — robust regex handles markdown variants
            if (PLAN_OPEN_RE.test(line.trim())) {
              // Flush summary before entering plan
              if (!summaryDone && summaryLines.length > 0 && source === 'content') {
                onText(summaryLines.join('\n') + '\n');
              }
              summaryDone = true;
              state = 'inPlan';
              return;
            }

            // Detect SUMMARY: keyword line (optional — skip it, content follows)
            if (/^(?:#{1,3}\s*)?(?:\*{1,2})?SUMMARY(?:\*{1,2})?:?\s*$/i.test(line.trim())) {
              return; // just a header label, ignore it — content lines follow as prose
            }

            // Regular prose from assistant content
            if (source === 'content') {
              // Collect as potential summary (up to 6 lines before PLAN:)
              if (!summaryDone && line.trim()) {
                summaryLines.push(line);
                if (summaryLines.length > 6) summaryLines.shift(); // keep last 6
              }
              onText(line + '\n');
            }
            break;
          }

          case 'inPlan': {
            const fileOpen = FILE_OPEN_RE.exec(line);
            if (fileOpen) {
              emitPlanStepsEarly(); // emit steps before first file
              openFile(fileOpen[1]);
              return;
            }
            if (CODE_OPEN_RE.test(line)) { emitPlanStepsEarly(); state = 'inCode'; return; }

            const trimmed = line.trim();
            if (trimmed === '') { return; } // blank lines inside plan — skip

            // Numbered step: "1. label" or "1) label"
            const stepMatch = PLAN_LINE_RE.exec(line);
            if (stepMatch) {
              const label = line.slice(stepMatch[0].length + stepMatch.index).trim();
              if (label) extractedPlanSteps.push(label);
              return;
            }

            // Indented continuation of a step — skip
            if (/^\s{2,}/.test(line)) { return; }

            // Non-numbered, non-blank line = plan block is over
            emitPlanStepsEarly();
            state = 'prose';
            if (source === 'content') onText(line + '\n');
            break;
          }

          case 'inFile': {
            if (CLOSE_RE.test(line)) {
              closeFile();
            } else {
              fileContent += line + '\n';
              onFileProgress({ path: currentFilePath, line });
            }
            break;
          }

          case 'inCode': {
            if (CLOSE_RE.test(line)) state = 'prose';
            break;
          }

          // inSummary state removed — summary is captured as prose-before-PLAN
          default: break;
        }
      };

      // Prefer caller-specified tokens, fall back to env var, then default 8000
      const maxTokens = sanitizeMaxTokens(callerMaxTokens ?? process.env.DEEPSEEK_STREAM_MAX_TOKENS ?? 8000);

      const stream = await this.client.chat.completions.create({
        model,
        max_tokens: maxTokens,
        messages: [
          { role: 'system', content: system },
          ...messages as OpenAI.ChatCompletionMessageParam[],
        ],
        stream: true,
      });

      for await (const chunk of stream) {
        const delta = chunk.choices[0]?.delta as OpenAI.ChatCompletionDelta & { reasoning_content?: string };

        if (delta?.reasoning_content) {
          thinkingBuffer += delta.reasoning_content;
          // IMPORTANT: Never leak file blocks / code fences in the Thinking channel.
          // Some models may emit file operations inside `reasoning_content`.
          // We sanitize aggressively so the UI only shows human-readable reasoning.
          const safeThinking = sanitizeThinking(thinkingBuffer);
          if (safeThinking !== lastSentThinking) {
            lastSentThinking = safeThinking;
            onThinking(safeThinking);
          }

          // IMPORTANT: Some models emit file operations inside `reasoning_content`.
          // We must parse file blocks from reasoning too, but never show its prose.
          reasoningBuffer += delta.reasoning_content;
          const lines = reasoningBuffer.split('\n');
          reasoningBuffer = lines.pop() ?? '';
          for (const line of lines) processLine(line, 'reasoning');
        }

        if (delta?.content) {
          contentBuffer += delta.content;
          const lines = contentBuffer.split('\n');
          contentBuffer = lines.pop() ?? '';
          for (const line of lines) processLine(line, 'content');
        }
      }

      // Flush remaining
      if (contentBuffer.trim()) processLine(contentBuffer, 'content');
      if (reasoningBuffer.trim()) processLine(reasoningBuffer, 'reasoning');
      if ((state as string) === 'inFile') closeFile();
      // Emit plan steps if not already emitted (e.g. response ended inside PLAN block)
      emitPlanStepsEarly();

      // ── Integration Guard: validate all created files are wired ──────────────
      if (collectedChanges.some(c => c.type === 'create')) {
        const guardResult = runIntegrationGuard(collectedChanges, options.existingFiles ?? {});
        if (!guardResult.ok) {
          // Fire the optional callback so the route layer can trigger a retry
          options.onIntegrationError?.(guardResult.retryInstruction, guardResult.violations);
          // Still call onDone so the UI doesn't hang — the route layer handles retry
        }
      }

      onDone('');
    } catch (err) {
      onError(err as Error);
    }
  }

  async analyzeScreenshot(options: { imageBase64: string; context?: string; files?: Record<string, string> }): Promise<string> {
    const { imageBase64, context, files } = options;
    const filesContext = files
      ? `Current project files:\n${Object.entries(files).map(([p, c]) => `\n--- ${p} ---\n${c}`).join('\n')}`
      : '';
    const response = await this.client.chat.completions.create({
      model: 'deepseek-chat', max_tokens: sanitizeMaxTokens(4000),
      messages: [{ role: 'user', content: [
        { type: 'image_url', image_url: { url: `data:image/png;base64,${imageBase64}` } },
        { type: 'text', text: `Analyze this screenshot. ${context || ''}\n${filesContext}\nIdentify issues and suggest code changes.` },
      ]}],
    });
    return response.choices[0]?.message?.content || '';
  }
}

/**
 * Remove anything that looks like code or file-ops from the model's reasoning.
 * The UI's Thinking panel should only contain short reasoning + (optionally) planning,
 * never file paths, diffs, JSON blobs or fenced code.
 */
function sanitizeThinking(input: string): string {
  if (!input) return '';

  let out = input;

  // Step 1: Strip COMPLETE fenced code blocks
  out = out.replace(/```[\s\S]*?```/g, '');

  // Step 2: Strip INCOMPLETE code blocks — if there's an odd number of ``` markers,
  // the last one is still open (model is mid-block). Truncate there to prevent
  // code lines flickering in/out of the Thinking panel as the model streams.
  const ticks = [...out.matchAll(/```/g)];
  if (ticks.length % 2 !== 0) {
    const lastOpen = ticks[ticks.length - 1].index!;
    out = out.slice(0, lastOpen);
  }

  // Strip file operation lines
  out = out.replace(/^(?:create|update|delete|file):[^\n]*$/gmi, '');

  // Strip obvious JSON blobs
  out = out.replace(/\{[\s\S]{300,}?\}/g, '');
  out = out.replace(/\[[\s\S]{300,}?\]/g, '');

  // Strip code-ish lines
  const lines = out.split(/\r?\n/);
  const cleaned = lines.filter((ln) => {
    const s = ln.trim();
    if (!s) return true;
    if (/^(import|export)\b/.test(s)) return false;
    if (/^(const|let|var|function|class)\b/.test(s)) return false;
    if (/^<\/?[A-Za-z]/.test(s)) return false;
    if (/^\{\s*$/.test(s) || /^\}\s*;?$/.test(s)) return false;
    const sym = (s.match(/[{}()[\];<>:=]/g) || []).length;
    if (sym >= 6) return false;
    if (/^[+-]{2,}/.test(s) || /^@@/.test(s)) return false;
    return true;
  });
  out = cleaned.join('\n');

  out = out.replace(/\n{3,}/g, '\n\n').trim();

  const MAX = 4000;
  if (out.length > MAX) out = out.slice(out.length - MAX);
  return out;
}

function sanitizeMaxTokens(input: any): number {
  const n = Number(input);
  if (!Number.isFinite(n)) return 4000;
  const i = Math.floor(n);
  if (i < 1) return 1;
  if (i > 8192) return 8192;
  return i;
}

/**
 * Prevent the model from accidentally injecting narrative prose into source files.
 * This is NOT language-specific: we strip lines that look like plain sentences
 * (letters/spaces/punctuation) and are not comments, imports, JSX/TS syntax, etc.
 */
function sanitizeFileContent(path: string, content: string): string {
  const ext = (path.split('.').pop() || '').toLowerCase();
  if (!['ts', 'tsx', 'js', 'jsx'].includes(ext)) return content;

  const lines = content.split(/\r?\n/);
  const cleaned: string[] = [];

  for (const line of lines) {
    const t = line.trim();
    if (!t) { cleaned.push(line); continue; }

    // Never keep stray fence markers
    if (t === '```' || t.startsWith('```')) continue;

    // Always keep comments
    if (t.startsWith('//') || t.startsWith('/*') || t.startsWith('*') || t.startsWith('*/')) {
      cleaned.push(line);
      continue;
    }

    // If the line contains typical code tokens, keep it.
    const hasCodeTokens = /[{}();<>=[\]`]|\b(import|export|return|function|const|let|var|class|interface|type)\b/.test(t);
    if (hasCodeTokens) { cleaned.push(line); continue; }

    // If the line looks like a plain sentence (mostly letters/spaces) and ends with punctuation,
    // drop it. This catches "Vou agora..."-style narration being injected into files.
    const letters = (t.match(/[A-Za-zÀ-ÿ]/g) || []).length;
    const nonSpace = (t.match(/\S/g) || []).length;
    const ratio = nonSpace ? letters / nonSpace : 0;
    const looksLikeSentence = ratio > 0.75 && /[.!?]$/.test(t) && !/["'`]/.test(t);

    if (looksLikeSentence) continue;

    // Default: keep (we avoid being destructive)
    cleaned.push(line);
  }

  return cleaned.join('\n');
}

/**
 * detectTruncation — returns an error string if the file is clearly broken (truncated).
 * Checks: unbalanced braces/brackets/parens, and file ending mid-object/array/string.
 * Returns null if the file looks syntactically complete.
 */
function detectTruncation(content: string): string | null {
  let braces = 0, brackets = 0, parens = 0;
  let inString: string | null = null;
  let inTemplateLiteral = false;
  let prevChar = '';

  for (let i = 0; i < content.length; i++) {
    const ch = content[i];

    // Track string context (skip counting inside strings)
    if (inString) {
      if (ch === inString && prevChar !== '\\') inString = null;
      prevChar = ch;
      continue;
    }
    if (inTemplateLiteral) {
      if (ch === '`' && prevChar !== '\\') inTemplateLiteral = false;
      prevChar = ch;
      continue;
    }

    if (ch === '"' || ch === "'") { inString = ch; prevChar = ch; continue; }
    if (ch === '`') { inTemplateLiteral = true; prevChar = ch; continue; }

    if (ch === '{') braces++;
    else if (ch === '}') braces--;
    else if (ch === '[') brackets++;
    else if (ch === ']') brackets--;
    else if (ch === '(') parens++;
    else if (ch === ')') parens--;

    prevChar = ch;
  }

  // If still inside a string at EOF — truncated
  if (inString) return `Unclosed string literal (${inString})`;
  if (inTemplateLiteral) return 'Unclosed template literal';

  // Unbalanced delimiters
  if (braces !== 0) return `Unbalanced braces: ${braces > 0 ? braces + ' unclosed {' : Math.abs(braces) + ' extra }'}`;
  if (brackets !== 0) return `Unbalanced brackets: ${brackets > 0 ? brackets + ' unclosed [' : Math.abs(brackets) + ' extra ]'}`;
  if (parens !== 0) return `Unbalanced parens: ${parens > 0 ? parens + ' unclosed (' : Math.abs(parens) + ' extra )'}`;

  // File must end with a closing delimiter or semicolon (not mid-expression)
  const lastNonEmpty = content.trimEnd();
  const lastChar = lastNonEmpty[lastNonEmpty.length - 1];
  if (lastChar && !'}];)'.includes(lastChar) && lastChar !== "'") {
    // Allow exports, comments ending with normal chars
    const lastLine = lastNonEmpty.split('\n').pop()?.trim() ?? '';
    const looksComplete = /^(export\s+default|\/\/|\/\*|\*|module\.exports)/.test(lastLine)
      || lastLine.endsWith(';')
      || lastLine.endsWith(',')
      || lastLine === '}'
      || lastLine === ']'
      || lastLine === ')';
    if (!looksComplete && lastNonEmpty.length > 200) {
      return `File ends abruptly at: "${lastLine.slice(-40)}"`;
    }
  }

  return null; // looks fine
}
