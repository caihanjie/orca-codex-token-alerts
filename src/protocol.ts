export interface CodexTokenAlert {
  email: string
  status: 'expired' | 'expiring'
  remaining_seconds: number
  exp: string | null
  current: boolean
  message: string
}

export interface ManagedAccountExpiry {
  email: string
  exp: string | null
  remaining_seconds: number | null
  status: 'ok' | 'expiring' | 'expired' | 'unknown'
  source: 'orca-managed' | 'system'
  last_sync_at: string | null
  last_refresh_at: string | null
}

export interface CodexTokenAlertsPayload {
  updated_at: string | null
  alerts: CodexTokenAlert[]
  accounts: ManagedAccountExpiry[]
  available: boolean
  error?: string
  accounts_error?: string
}

export interface AccountActionInput {
  email: string
}

export {}

declare module 'orca' {
  interface PluginRequests {
    'alerts.get': { output: CodexTokenAlertsPayload }
    'accounts.sync': { input: AccountActionInput; output: CodexTokenAlertsPayload }
    'accounts.refresh': { input: AccountActionInput; output: CodexTokenAlertsPayload }
  }
  interface PluginPanelEvents {
    'alerts.changed': CodexTokenAlertsPayload
  }
}
