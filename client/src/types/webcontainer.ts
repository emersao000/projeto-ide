export interface ContainerStatus {
  state: 'idle' | 'booting' | 'ready' | 'installing' | 'running' | 'error'
  message?: string
}

export interface ServerInfo {
  port: number
  url: string
}
