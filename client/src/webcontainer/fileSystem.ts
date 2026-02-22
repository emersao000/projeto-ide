import type { FileSystemTree } from '@webcontainer/api'
import { webcontainerManager } from './webcontainerManager'
import { eventBus, IDE_EVENTS } from '../core/eventBus'

export interface FileNode {
  type: 'file' | 'directory'
  name: string
  path: string
  children?: FileNode[]
  content?: string
}

export function buildFileSystemTree(files: Record<string, string>): FileSystemTree {
  const tree: FileSystemTree = {}

  for (const [filePath, content] of Object.entries(files)) {
    const parts = filePath.split('/')
    let current: FileSystemTree = tree

    for (let i = 0; i < parts.length - 1; i++) {
      const part = parts[i]
      if (!current[part]) {
        current[part] = { directory: {} }
      }
      current = (current[part] as { directory: FileSystemTree }).directory
    }

    const fileName = parts[parts.length - 1]
    current[fileName] = { file: { contents: content } }
  }

  return tree
}

export function buildFileTree(files: Record<string, string>): FileNode[] {
  const root: Record<string, FileNode> = {}

  // Sort paths for consistent ordering
  const sortedPaths = Object.keys(files).sort()

  for (const filePath of sortedPaths) {
    const parts = filePath.split('/')
    let currentPath = ''

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]
      const parentPath = currentPath
      currentPath = currentPath ? `${currentPath}/${part}` : part

      if (!root[currentPath]) {
        const isFile = i === parts.length - 1
        const node: FileNode = {
          type: isFile ? 'file' : 'directory',
          name: part,
          path: currentPath,
          children: isFile ? undefined : [],
          content: isFile ? files[filePath] : undefined,
        }
        root[currentPath] = node

        if (parentPath && root[parentPath]) {
          root[parentPath].children?.push(node)
        }
      }
    }
  }

  // Return only top-level nodes
  return Object.values(root).filter(node => !node.path.includes('/'))
}

export async function writeFilesToContainer(files: Record<string, string>): Promise<void> {
  if (!webcontainerManager.isReady) return

  for (const [path, content] of Object.entries(files)) {
    const parts = path.split('/')
    if (parts.length > 1) {
      const dir = parts.slice(0, -1).join('/')
      await webcontainerManager.mkdir(dir)
    }
    await webcontainerManager.writeFile(path, content)
    eventBus.emit(IDE_EVENTS.FILE_CREATED, { path, content })
  }
}
