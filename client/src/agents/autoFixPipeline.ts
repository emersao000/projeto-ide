// autoFixPipeline.ts
import type { FileChange } from '../types/ai'
import { useIdeStore } from '../store/ideStore'

export async function runAutoFixPipeline(error: string): Promise<FileChange[]> {
  const files = useIdeStore.getState().files
  const changes: FileChange[] = []

  const response = await fetch('/api/autofix/fix-error', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ error, files }),
  })

  if (!response.body) return changes

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    const blocks = buffer.split('\n\n')
    buffer = blocks.pop() ?? ''

    for (const block of blocks) {
      const dataLine = block.match(/^data: (.+)$/m)
      const eventLine = block.match(/^event: (.+)$/m)
      if (!dataLine || !eventLine) continue

      if (eventLine[1].trim() === 'file_change') {
        try {
          const change = JSON.parse(dataLine[1]) as FileChange
          changes.push(change)
          if (change.type !== 'delete' && change.content) {
            useIdeStore.getState().updateFile(change.path, change.content)
          }
        } catch {}
      }
    }
  }

  return changes
}
