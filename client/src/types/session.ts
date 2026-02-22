export interface Session {
  id: string
  createdAt: string
}

export interface SessionFile {
  path: string
  content: string
  lastModified: Date
}
