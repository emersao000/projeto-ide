import { AIClient, FileChange } from '../ai/aiClient';
import { PromptBuilder } from '../ai/promptBuilder';
import { ParsedError } from './errorAgent';

interface AutofixOptions {
  error: ParsedError;
  files?: Record<string, string>;
  sessionId?: string;
  memory?: { projectType?: string; projectName?: string; recentFiles?: string[]; summary?: string; snapshot?: { dependencies?: string[] } };
  onThinking: (text: string) => void;
  onFileOpen: (info: { type: FileChange['type']; path: string }) => void;
  onFileProgress: (info: { path: string; line: string }) => void;
  onFileChange: (change: FileChange) => void;
  onDone: (result: unknown) => void;
  onError: (err: Error) => void;
}

export class AutofixAgent {
  private aiClient: AIClient;
  private promptBuilder: PromptBuilder;

  constructor() {
    this.aiClient = new AIClient();
    this.promptBuilder = new PromptBuilder();
  }

  async fix(options: AutofixOptions): Promise<void> {
    const { error, files, sessionId, memory, onThinking, onFileOpen, onFileProgress, onFileChange, onDone, onError } = options;

    const errorContext = this.buildErrorContext(error);

    const system = `${this.promptBuilder.buildSystemPrompt(files, sessionId, memory)}

## AUTOFIX AGENT MODE
You are in AUTOFIX mode. An error has occurred and you must fix it.

RULES:
1. Analyze the error carefully
2. Find the EXACT cause - don't guess
3. Make MINIMAL changes to fix the bug
4. Don't refactor unrelated code
5. Explain what caused the bug and what you changed
6. Be confident - provide the fix, don't ask questions
7. Check PROJECT MEMORY to understand the file structure before editing`;

    const message = `Please fix this error automatically:\n\n${errorContext}\n\nAnalyze the error, find the root cause, and provide the fix. Make only the minimal necessary changes.`;

    await this.aiClient.streamChat({
      system,
      messages: [{ role: 'user', content: message }],
      onThinking,
      onText: () => {},
      onFileOpen,
      onFileProgress,
      onFileChange,
      onDone,
      onError,
    });
  }

  private buildErrorContext(error: ParsedError): string {
    let context = `**Error Type:** ${error.type}\n`;
    context += `**Message:** ${error.message}\n`;
    if (error.file) context += `**File:** ${error.file}\n`;
    if (error.line) context += `**Line:** ${error.line}\n`;
    if (error.stack) context += `**Stack Trace:**\n\`\`\`\n${error.stack}\n\`\`\`\n`;
    if (error.raw) context += `**Raw Output:**\n\`\`\`\n${error.raw}\n\`\`\`\n`;
    return context;
  }
}
