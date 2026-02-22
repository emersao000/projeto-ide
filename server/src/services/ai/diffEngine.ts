export interface DiffResult {
  path: string;
  additions: number;
  deletions: number;
  hunks: DiffHunk[];
}

export interface DiffHunk {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  lines: DiffLine[];
}

export interface DiffLine {
  type: 'add' | 'remove' | 'context';
  content: string;
  lineNumber?: number;
}

export class DiffEngine {
  /**
   * Generate a unified diff between two file contents
   */
  generateDiff(oldContent: string, newContent: string, path: string): DiffResult {
    const oldLines = oldContent.split('\n');
    const newLines = newContent.split('\n');

    const lcs = this.computeLCS(oldLines, newLines);
    const hunks = this.buildHunks(oldLines, newLines, lcs);

    const additions = hunks.reduce(
      (sum, h) => sum + h.lines.filter(l => l.type === 'add').length, 0
    );
    const deletions = hunks.reduce(
      (sum, h) => sum + h.lines.filter(l => l.type === 'remove').length, 0
    );

    return { path, additions, deletions, hunks };
  }

  /**
   * Apply a diff to content, returning the new content
   */
  applyDiff(originalContent: string, diff: DiffResult): string {
    const lines = originalContent.split('\n');
    const result: string[] = [...lines];

    let offset = 0;
    for (const hunk of diff.hunks) {
      const startIndex = hunk.oldStart - 1 + offset;
      const deleteCount = hunk.lines.filter(l => l.type !== 'add').length;
      const addLines = hunk.lines
        .filter(l => l.type === 'add')
        .map(l => l.content.slice(1)); // Remove leading '+'

      result.splice(startIndex, deleteCount, ...addLines);
      offset += addLines.length - deleteCount;
    }

    return result.join('\n');
  }

  /**
   * Format diff for display in the IDE
   */
  formatForDisplay(diff: DiffResult): string {
    let output = `--- ${diff.path}\n+++ ${diff.path}\n`;
    output += `@@ -${diff.additions} additions, +${diff.deletions} deletions @@\n`;

    for (const hunk of diff.hunks) {
      output += `@@ -${hunk.oldStart},${hunk.oldCount} +${hunk.newStart},${hunk.newCount} @@\n`;
      for (const line of hunk.lines) {
        const prefix = line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' ';
        output += `${prefix}${line.content}\n`;
      }
    }

    return output;
  }

  private computeLCS(a: string[], b: string[]): number[][] {
    const m = a.length;
    const n = b.length;
    const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));

    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        if (a[i - 1] === b[j - 1]) {
          dp[i][j] = dp[i - 1][j - 1] + 1;
        } else {
          dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
        }
      }
    }

    return dp;
  }

  private buildHunks(oldLines: string[], newLines: string[], lcs: number[][]): DiffHunk[] {
    const hunks: DiffHunk[] = [];
    // Simplified hunk building - in production use a proper diff library
    let currentHunk: DiffHunk | null = null;

    let i = oldLines.length;
    let j = newLines.length;
    const changes: DiffLine[] = [];

    while (i > 0 || j > 0) {
      if (i > 0 && j > 0 && oldLines[i - 1] === newLines[j - 1]) {
        changes.unshift({ type: 'context', content: oldLines[i - 1] });
        i--;
        j--;
      } else if (j > 0 && (i === 0 || lcs[i][j - 1] >= lcs[i - 1][j])) {
        changes.unshift({ type: 'add', content: '+' + newLines[j - 1] });
        j--;
      } else {
        changes.unshift({ type: 'remove', content: '-' + oldLines[i - 1] });
        i--;
      }
    }

    if (changes.length > 0) {
      currentHunk = {
        oldStart: 1,
        oldCount: changes.filter(c => c.type !== 'add').length,
        newStart: 1,
        newCount: changes.filter(c => c.type !== 'remove').length,
        lines: changes,
      };
      hunks.push(currentHunk);
    }

    return hunks;
  }
}
