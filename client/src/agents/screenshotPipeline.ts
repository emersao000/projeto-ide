// screenshotPipeline.ts
export async function analyzeAndFix(imageBase64: string, context?: string, files?: Record<string, string>): Promise<string> {
  const response = await fetch('/api/ai/analyze-screenshot', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageBase64, context, files }),
  })
  const data = await response.json()
  return data.analysis
}
