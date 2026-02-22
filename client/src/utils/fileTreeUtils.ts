import type { FileNode } from '../webcontainer/fileSystem'

export function flattenFileTree(nodes: FileNode[], prefix = ''): string[] {
  const result: string[] = []
  for (const node of nodes) {
    if (node.type === 'file') {
      result.push(node.path)
    } else if (node.children) {
      result.push(...flattenFileTree(node.children, node.path))
    }
  }
  return result
}

export function findNodeByPath(nodes: FileNode[], path: string): FileNode | null {
  for (const node of nodes) {
    if (node.path === path) return node
    if (node.children) {
      const found = findNodeByPath(node.children, path)
      if (found) return found
    }
  }
  return null
}

export function getParentPath(filePath: string): string {
  const parts = filePath.split('/')
  return parts.slice(0, -1).join('/')
}

export function getFileName(filePath: string): string {
  return filePath.split('/').pop() || filePath
}

export function getFileExtension(filePath: string): string {
  return filePath.split('.').pop()?.toLowerCase() || ''
}
