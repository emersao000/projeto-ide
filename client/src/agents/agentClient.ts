import type { FileChange } from '../types/ai'
import type { AgentType } from '../types/agent'

export interface ToolCallEvent {
  id: string
  tool: string
  label: string
  path?: string
  command?: string
  status: 'running' | 'done' | 'error'
}

interface AgentStreamCallbacks {
  onAgentSwitch?: (agent: AgentType) => void
  onThinking?: (text: string) => void
  onText?: (text: string) => void
  onFileChange?: (change: FileChange) => void
  onFileOpen?: (info: { type: FileChange['type']; path: string }) => void
  onFileProgress?: (info: { path: string; line: string }) => void
  onBlueprint?: (blueprint: unknown) => void
  onPhase?: (phase: { name: string; state: 'running' | 'done' | 'error' }) => void
  onPlan?: (steps: unknown[]) => void
  onPlanUpdate?: (steps: unknown[]) => void
  onMode?: (mode: string) => void
  onComplexity?: (data: unknown) => void
  onToolCall?: (event: ToolCallEvent) => void
  onRunCommand?: (cmd: string) => void
  onExecutionPlan?: (plan: unknown) => void  // NOVO: plano detalhado do Reasoner
  onDone?: (result: unknown) => void
  onError?: (err: Error) => void
}

export interface RunAgentPayload {
  intent?: string
  message: string
  files?: Record<string, string>
  sessionId?: string
  memory?: unknown
  history?: Array<{ role: string; content: string }>
  complexity?: number
}

export class AgentClient {
  async run(
    intent: string,
    message: string,
    files: Record<string, string>,
    callbacks: AgentStreamCallbacks,
    extra?: Partial<RunAgentPayload>
  ): Promise<void> {
    const response = await fetch('/api/agents/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ intent, message, files, ...extra }),
    })
    if (!response.body) throw new Error('No stream')
    await this.parseStream(response.body, callbacks)
  }

  private async parseStream(body: ReadableStream, callbacks: AgentStreamCallbacks): Promise<void> {
    const reader = body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''

    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })

      const blocks = buffer.split('\n\n')
      buffer = blocks.pop() ?? ''

      for (const block of blocks) {
        const eventLine = block.match(/^event: (.+)$/m)
        const dataLine = block.match(/^data: (.+)$/m)
        if (!eventLine || !dataLine) continue

        const eventType = eventLine[1].trim()
        let data: Record<string, unknown>
        try { data = JSON.parse(dataLine[1]) } catch { continue }

        switch (eventType) {
          case 'agent_switch':    callbacks.onAgentSwitch?.(data.agent as AgentType); break
          case 'thinking':        callbacks.onThinking?.(data.text as string); break
          case 'text':            callbacks.onText?.(data.text as string); break
          case 'file_open':       callbacks.onFileOpen?.(data as { type: FileChange['type']; path: string }); break
          case 'file_progress':   callbacks.onFileProgress?.(data as { path: string; line: string }); break
          case 'file_change':     callbacks.onFileChange?.(data as FileChange); break
          case 'blueprint':       callbacks.onBlueprint?.(data.blueprint); break
          case 'phase':           callbacks.onPhase?.(data as { name: string; state: 'running' | 'done' | 'error' }); break
          case 'plan':            callbacks.onPlan?.(data.steps as unknown[]); break
          case 'plan_update':     callbacks.onPlanUpdate?.(data.steps as unknown[]); break
          case 'mode':            callbacks.onMode?.(data.mode as string); break
          case 'complexity':      callbacks.onComplexity?.(data); break
          // Novos eventos agênticos:
          case 'tool_call':       callbacks.onToolCall?.(data as ToolCallEvent); break
          case 'run_command':     callbacks.onRunCommand?.(data.command as string); break
          case 'execution_plan':  callbacks.onExecutionPlan?.(data.plan); break
          case 'done':            callbacks.onDone?.(data); break
          case 'error':           callbacks.onError?.(new Error(data.message as string)); break
        }
      }
    }
  }
}

export const agentClient = new AgentClient()
