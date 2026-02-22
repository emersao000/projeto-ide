export interface ParsedError {
  type: string
  message: string
  file?: string
  line?: number
  column?: number
  stack?: string
}

export function parseConsoleError(text: string): ParsedError {
  // TypeScript errors
  const tsMatch = text.match(/(.+\.tsx?)\((\d+),(\d+)\):\s+error\s+TS\d+:\s+(.+)/)
  if (tsMatch) {
    return {
      type: 'typescript',
      file: tsMatch[1],
      line: parseInt(tsMatch[2]),
      column: parseInt(tsMatch[3]),
      message: tsMatch[4],
    }
  }

  // Runtime errors
  const runtimeMatch = text.match(/(TypeError|ReferenceError|SyntaxError):\s+(.+)/)
  if (runtimeMatch) {
    return {
      type: 'runtime',
      message: `${runtimeMatch[1]}: ${runtimeMatch[2]}`,
      stack: text,
    }
  }

  return {
    type: 'generic',
    message: text.split('\n')[0],
    stack: text,
  }
}
