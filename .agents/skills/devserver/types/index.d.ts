export type DevService = {
  port: number
  pid: number | null
  start: string | null
  log: string
}

export type DevServer = {
  id: string
  worktree: string
  branch: string
  owner: { session: string; pid: number | null; start: string | null }
  remote_host: string | null
  started_at: number
  services: { backend: DevService; frontend: DevService }
  state: 'up' | 'starting' | 'degraded' | 'down'
  service_states: Record<string, string>
  urls: { local: string; remote?: string }
  owner_alive: boolean
}

export type DevSnapshot = {
  servers: DevServer[]
  external: number[]
  error: string | null
}

export type DevLogs = { backend: string[]; frontend: string[] } | null

declare module 'claude-code' {
  interface PluginState {
    devserver: {
      snapshot: Shaped<DevSnapshot>
      busy: string | null
      logs: Shaped<DevLogs>
    }
  }
}
