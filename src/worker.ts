import type { OrcaWorkerApi } from 'orca/worker'
import { readFile } from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'
import type { CodexTokenAlert, CodexTokenAlertsPayload } from './protocol'

const STATUS_BAR_ID = 'codex-token-alert'
const POLL_MS = 30_000

let timer: ReturnType<typeof setInterval> | undefined
let lastSignature = ''

function alertFilePath(): string {
  const override = process.env.CODEX_TOKEN_SYNC_ALERT_FILE
  if (override) return override
  const stateHome = process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state')
  return path.join(stateHome, 'codex-token-sync', 'alert.json')
}

async function loadAlerts(): Promise<CodexTokenAlertsPayload> {
  const file = alertFilePath()
  try {
    const raw = await readFile(file, 'utf8')
    const parsed = JSON.parse(raw) as { updated_at?: string; alerts?: CodexTokenAlert[] }
    const alerts = Array.isArray(parsed.alerts) ? parsed.alerts : []
    return { updated_at: parsed.updated_at ?? null, alerts, available: true }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code
    if (code === 'ENOENT') {
      return { updated_at: null, alerts: [], available: false }
    }
    return { updated_at: null, alerts: [], available: false, error: String((err as Error)?.message ?? err) }
  }
}

function truncate(text: string, limit: number): string {
  return text.length <= limit ? text : text.slice(0, limit - 1) + '…'
}

async function updateStatusBar(orca: OrcaWorkerApi, payload: CodexTokenAlertsPayload): Promise<void> {
  const alerts = payload.alerts
  if (alerts.length === 0) {
    await orca.host.call('statusBar.update', { id: STATUS_BAR_ID, visible: false })
    return
  }
  const expired = alerts.filter((a) => a.status === 'expired').length
  const text = expired > 0
    ? `${expired} Codex token expired`
    : `${alerts.length} Codex token expiring`
  const tone = expired > 0 ? 'danger' : 'warning'
  const tooltip = truncate(alerts.map((a) => a.message).join(' | '), 256)
  await orca.host.call('statusBar.update', {
    id: STATUS_BAR_ID,
    visible: true,
    text,
    icon: expired > 0 ? 'error' : 'bell',
    tone,
    tooltip
  })
}

async function refresh(orca: OrcaWorkerApi): Promise<CodexTokenAlertsPayload> {
  const payload = await loadAlerts()
  try {
    await updateStatusBar(orca, payload)
  } catch (err) {
    orca.log(`statusBar.update failed: ${String((err as Error)?.message ?? err)}`)
  }
  const signature = JSON.stringify({
    alerts: payload.alerts.map((a) => [a.email, a.status, a.remaining_seconds, a.message]),
    updated_at: payload.updated_at
  })
  if (signature !== lastSignature) {
    lastSignature = signature
    try {
      orca.panels.post('alerts.changed', payload)
    } catch {}
  }
  return payload
}

export default async function activate(orca: OrcaWorkerApi): Promise<void> {
  orca.panels.handle('alerts.get', async () => refresh(orca))
  await refresh(orca)
  timer = setInterval(() => {
    void refresh(orca).catch((err) => orca.log(`refresh failed: ${String((err as Error)?.message ?? err)}`))
  }, POLL_MS)
}

export function deactivate(): void {
  if (timer) {
    clearInterval(timer)
    timer = undefined
  }
}
