export interface CodexTokenAlert {
  email: string
  status: 'expired' | 'expiring'
  remaining_seconds: number
  exp: string | null
  current: boolean
  message: string
}

export interface CodexTokenAlertsPayload {
  updated_at: string | null
  alerts: CodexTokenAlert[]
  available: boolean
  error?: string
}

export {}

declare module 'orca' {
  interface PluginRequests {
    'alerts.get': { output: CodexTokenAlertsPayload }
  }
  interface PluginPanelEvents {
    'alerts.changed': CodexTokenAlertsPayload
  }
}
