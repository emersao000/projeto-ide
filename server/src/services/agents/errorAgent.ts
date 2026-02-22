export interface ParsedError {
  type: string;
  message: string;
  file?: string;
  line?: number;
  column?: number;
  stack?: string;
  raw?: string;
}

export class ErrorAgent {
  parseError(rawError: string): ParsedError {
    // TypeScript/Build errors
    const tsMatch = rawError.match(/^(.+\.tsx?)\((\d+),(\d+)\):\s+error\s+TS\d+:\s+(.+)$/m);
    if (tsMatch) {
      return {
        type: 'typescript',
        file: tsMatch[1],
        line: parseInt(tsMatch[2]),
        column: parseInt(tsMatch[3]),
        message: tsMatch[4],
        raw: rawError,
      };
    }

    // ESLint errors
    const eslintMatch = rawError.match(/^(.+\.tsx?)\s+\d+:\d+\s+(error|warning)\s+(.+)$/m);
    if (eslintMatch) {
      return {
        type: 'eslint',
        file: eslintMatch[1],
        message: eslintMatch[3],
        raw: rawError,
      };
    }

    // Runtime JS errors
    const runtimeMatch = rawError.match(/^(TypeError|ReferenceError|SyntaxError|RangeError):\s+(.+)$/m);
    if (runtimeMatch) {
      const stackMatch = rawError.match(/at .+\((.+):(\d+):(\d+)\)/);
      return {
        type: 'runtime',
        message: `${runtimeMatch[1]}: ${runtimeMatch[2]}`,
        file: stackMatch?.[1],
        line: stackMatch ? parseInt(stackMatch[2]) : undefined,
        stack: rawError,
        raw: rawError,
      };
    }

    // npm/vite errors
    if (rawError.includes('Cannot find module') || rawError.includes('Module not found')) {
      const moduleMatch = rawError.match(/Cannot find module ['"](.+)['"]/);
      return {
        type: 'module_not_found',
        message: rawError.split('\n')[0],
        raw: rawError,
        file: moduleMatch?.[1],
      };
    }

    // Generic
    return {
      type: 'generic',
      message: rawError.split('\n')[0] || rawError,
      raw: rawError,
    };
  }

  async analyzeMultiple(
    errors: string[],
    _files?: Record<string, string>
  ): Promise<{ parsed: ParsedError[]; summary: string; priority: ParsedError[] }> {
    const parsed = errors.map(e => this.parseError(e));

    const priority = parsed.sort((a, b) => {
      const order = { typescript: 0, runtime: 1, module_not_found: 2, eslint: 3, generic: 4 };
      return (order[a.type as keyof typeof order] || 4) - (order[b.type as keyof typeof order] || 4);
    });

    const typeCount = parsed.reduce((acc, e) => {
      acc[e.type] = (acc[e.type] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);

    const summary = Object.entries(typeCount)
      .map(([type, count]) => `${count} ${type} error(s)`)
      .join(', ');

    return { parsed, summary, priority };
  }
}
