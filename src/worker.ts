import type { OrcaWorkerApi } from 'orca/worker'
import { Buffer } from 'node:buffer'
import { execFile } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'
import { promisify } from 'node:util'
import type {
  CodexTokenAlert,
  CodexTokenAlertsPayload,
  ManagedAccountExpiry
} from './protocol'

const STATUS_BAR_ID = 'codex-token-alert'
const POLL_MS = 30_000
const ALERT_THRESHOLD_SECONDS = 3 * 24 * 3600
const PYTHON_BIN = '/usr/bin/python3'
const DEFAULT_TARGET_EMAILS = [
  'suixuan1128@gmail.com',
  'wenjiawen0707@gmail.com',
  'senzai2613@gmail.com'
]
const execFileAsync = promisify(execFile)

let timer: ReturnType<typeof setInterval> | undefined
let lastSignature = ''
let activeAction: string | null = null

type AlertsPayload = Omit<CodexTokenAlertsPayload, 'accounts' | 'accounts_error'>

interface AccountTimes {
  last_sync_at?: string
  last_refresh_at?: string
}

function stateDir(): string {
  const stateHome = process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state')
  return path.join(stateHome, 'codex-token-sync')
}

function alertFilePath(): string {
  const override = process.env.CODEX_TOKEN_SYNC_ALERT_FILE
  if (override) return override
  return path.join(stateDir(), 'alert.json')
}

function accountTimesFilePath(): string {
  const override = process.env.CODEX_TOKEN_SYNC_ACCOUNT_TIMES_FILE
  if (override) return override
  return path.join(stateDir(), 'account-times.json')
}

function syncScriptPath(): string {
  return path.join(os.homedir(), '.local', 'codex-token-sync', 'codex-token-sync.py')
}

function configFilePath(): string {
  const override = process.env.CODEX_TOKEN_SYNC_CONFIG_FILE
  if (override) return override
  return path.join(os.homedir(), '.local', 'codex-token-sync', 'config')
}

async function readAlertFile(): Promise<AlertsPayload> {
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

async function readTargetEmails(): Promise<string[]> {
  try {
    const raw = await readFile(configFilePath(), 'utf8')
    const line = raw.split(/\r?\n/).find((entry) => entry.trim().startsWith('TARGET_EMAILS='))
    if (line) {
      const value = line
        .slice(line.indexOf('=') + 1)
        .trim()
        .replace(/^['"]|['"]$/g, '')
      const emails = value
        .split(',')
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean)
      if (emails.length > 0) return [...new Set(emails)]
    }
  } catch {}
  return DEFAULT_TARGET_EMAILS
}

async function readAccountTimes(): Promise<Record<string, AccountTimes>> {
  try {
    const raw = await readFile(accountTimesFilePath(), 'utf8')
    const parsed = JSON.parse(raw) as { accounts?: Record<string, AccountTimes> }
    return parsed.accounts && typeof parsed.accounts === 'object' ? parsed.accounts : {}
  } catch {
    return {}
  }
}

function decodeJwt(token: unknown): Record<string, unknown> | null {
  if (typeof token !== 'string') return null
  const part = token.split('.')[1]
  if (!part) return null
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>
  } catch {
    return null
  }
}

async function authCandidates(): Promise<Array<{ file: string; source: ManagedAccountExpiry['source'] }>> {
  const candidates: Array<{ file: string; source: ManagedAccountExpiry['source'] }> = []
  const overrideRoot = process.env.CODEX_TOKEN_SYNC_ACCOUNTS_ROOT
  const roots: string[] = []
  if (overrideRoot) {
    roots.push(path.join(overrideRoot, 'codex-accounts'))
  } else {
    const home = os.homedir()
    if (process.env.ORCA_USER_DATA_PATH) {
      roots.push(path.join(process.env.ORCA_USER_DATA_PATH, 'codex-accounts'))
    }
    roots.push(
      path.join(home, 'Library', 'Application Support', 'orca', 'codex-accounts'),
      path.join(home, 'Library', 'Application Support', 'Orca', 'codex-accounts'),
      path.join(home, '.config', 'orca', 'codex-accounts'),
      path.join(home, '.orca', 'codex-accounts')
    )
  }
  for (const root of roots) {
    let entries: string[] = []
    try {
      entries = await readdir(root)
    } catch {
      continue
    }
    for (const entry of entries) {
      candidates.push({ file: path.join(root, entry, 'home', 'auth.json'), source: 'orca-managed' })
    }
  }
  const systemFile = overrideRoot
    ? path.join(overrideRoot, 'system', 'auth.json')
    : path.join(os.homedir(), '.codex', 'auth.json')
  candidates.push({ file: systemFile, source: 'system' })
  return candidates
}

function accountExpiry(
  email: string,
  tokens: Record<string, unknown>,
  source: ManagedAccountExpiry['source'],
  now: number
): Omit<ManagedAccountExpiry, 'last_sync_at' | 'last_refresh_at'> {
  const expClaims = decodeJwt(tokens.access_token)
  const expValue = expClaims?.exp
  if (typeof expValue !== 'number' || !Number.isFinite(expValue)) {
    return { email, exp: null, remaining_seconds: null, status: 'unknown', source }
  }
  const remaining = Math.floor(expValue - now)
  const status: ManagedAccountExpiry['status'] =
    remaining <= 0 ? 'expired' : remaining <= ALERT_THRESHOLD_SECONDS ? 'expiring' : 'ok'
  return {
    email,
    exp: new Date(expValue * 1000).toISOString(),
    remaining_seconds: remaining,
    status,
    source
  }
}

async function loadAccounts(): Promise<{ accounts: ManagedAccountExpiry[]; error?: string }> {
  const targets = await readTargetEmails()
  const targetSet = new Set(targets)
  const now = Date.now() / 1000
  const found = new Map<string, Omit<ManagedAccountExpiry, 'last_sync_at' | 'last_refresh_at'>>()
  for (const candidate of await authCandidates()) {
    let parsed: { tokens?: Record<string, unknown>; email?: unknown }
    try {
      parsed = JSON.parse(await readFile(candidate.file, 'utf8'))
    } catch {
      continue
    }
    const tokens = typeof parsed.tokens === 'object' && parsed.tokens ? parsed.tokens : {}
    const claims = decodeJwt(tokens.id_token)
    const email = String(claims?.email ?? parsed.email ?? '').trim().toLowerCase()
    if (!email || !targetSet.has(email)) continue
    const item = accountExpiry(email, tokens, candidate.source, now)
    const existing = found.get(email)
    if (!existing) {
      found.set(email, item)
    } else if (existing.source === 'system' && item.source === 'orca-managed') {
      found.set(email, item)
    }
  }
  const times = await readAccountTimes()
  const accounts = targets.flatMap((email) => {
    const account = found.get(email)
    if (!account) return []
    const time = times[email] ?? {}
    return [{
      ...account,
      last_sync_at: typeof time.last_sync_at === 'string' ? time.last_sync_at : null,
      last_refresh_at: typeof time.last_refresh_at === 'string' ? time.last_refresh_at : null
    }]
  })
  return { accounts }
}

async function loadPayload(): Promise<CodexTokenAlertsPayload> {
  const [alertPayload, accountResult] = await Promise.all([readAlertFile(), loadAccounts()])
  return {
    ...alertPayload,
    accounts: accountResult.accounts,
    ...(accountResult.error ? { accounts_error: accountResult.error } : {})
  }
}

async function runAccountAction(email: string, kind: 'sync' | 'refresh'): Promise<void> {
  const target = String(email ?? '').trim().toLowerCase()
  const targets = new Set(await readTargetEmails())
  if (!target || !targets.has(target)) {
    throw new Error(`Account ${target || '(empty)'} is not managed by codex-token-sync`)
  }
  if (activeAction !== null) {
    throw new Error('Another account operation is already running')
  }
  activeAction = `${kind}:${target}`
  try {
    const flag = kind === 'refresh' ? '--refresh-account' : '--fetch-account'
    await execFileAsync(PYTHON_BIN, [syncScriptPath(), flag, target, '--quiet'], {
      timeout: kind === 'refresh' ? 180_000 : 90_000,
      maxBuffer: 1024 * 1024
    })
  } catch (err) {
    const error = err as { stdout?: string; stderr?: string; message?: string; killed?: boolean }
    const detail = [error.stderr, error.stdout, error.message]
      .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
      .join(' ')
      .trim()
      .split(/\r?\n/)
      .slice(-3)
      .join(' ')
    throw new Error(detail || `codex-token-sync ${kind} failed`)
  } finally {
    activeAction = null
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
  const payload = await loadPayload()
  try {
    await updateStatusBar(orca, payload)
  } catch (err) {
    orca.log(`statusBar.update failed: ${String((err as Error)?.message ?? err)}`)
  }
  const signature = JSON.stringify({
    alerts: payload.alerts.map((a) => [a.email, a.status, a.remaining_seconds, a.message]),
    accounts: payload.accounts.map((a) => [
      a.email, a.exp, a.remaining_seconds, a.status, a.last_sync_at, a.last_refresh_at
    ]),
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
  orca.panels.handle('accounts.sync', async (input) => {
    await runAccountAction(input?.email ?? '', 'sync')
    return await refresh(orca)
  })
  orca.panels.handle('accounts.refresh', async (input) => {
    await runAccountAction(input?.email ?? '', 'refresh')
    return await refresh(orca)
  })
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
