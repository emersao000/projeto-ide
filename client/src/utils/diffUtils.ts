// diffUtils.ts
export function countChanges(oldContent: string, newContent: string): { additions: number; deletions: number } {
  const oldLines = oldContent.split('\n')
  const newLines = newContent.split('\n')
  const added = newLines.filter(l => !oldLines.includes(l)).length
  const removed = oldLines.filter(l => !newLines.includes(l)).length
  return { additions: added, deletions: removed }
}
