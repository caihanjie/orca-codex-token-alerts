import {
  atom,
  Badge,
  Button,
  Heading,
  plugin,
  read,
  Row,
  set,
  Stack,
  Text,
  type PanelContext
} from 'orca'
import type { CodexTokenAlertsPayload, ManagedAccountExpiry } from './protocol'

const payload = atom<CodexTokenAlertsPayload | null>(null)
const error = atom<string | null>(null)
const busy = atom<string | null>(null)
const actionError = atom<string | null>(null)
const actionNote = atom<string | null>(null)

async function refresh(): Promise<void> {
  try {
    set(payload, await plugin.request('alerts.get', {}))
    set(error, null)
  } catch (err) {
    set(error, String((err as Error)?.message ?? err))
  }
}

async function runAction(email: string, kind: 'sync' | 'refresh'): Promise<void> {
  set(busy, `${email}:${kind}`)
  set(actionError, null)
  set(actionNote, null)
  try {
    const next = kind === 'refresh'
      ? await plugin.request('accounts.refresh', { email })
      : await plugin.request('accounts.sync', { email })
    set(payload, next)
    set(actionNote, kind === 'refresh'
      ? `${email} 已在 5090 刷新`
      : `${email} 已同步新 token（未刷新）`)
  } catch (err) {
    const label = kind === 'refresh' ? '刷新' : '同步'
    set(actionError, `${email} ${label}失败: ${String((err as Error)?.message ?? err)}`)
  } finally {
    set(busy, null)
  }
}

function formatBeijing(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(date)
  const values: Record<string, string> = {}
  for (const part of parts) {
    if (part.type !== 'literal') values[part.type] = part.value
  }
  return `${values.year}-${values.month}-${values.day} ${values.hour}:${values.minute}:${values.second}`
}

function formatRemaining(seconds: number | null): string {
  if (seconds === null) return '未知'
  if (seconds <= 0) return '已过期'
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  if (days > 0) return `${days}天${hours}小时后过期`
  if (hours > 0) return `${hours}小时${minutes}分钟后过期`
  return `${minutes}分钟后过期`
}

function accountBadge(account: ManagedAccountExpiry): { label: string; tone: 'success' | 'warning' | 'danger' } {
  if (account.status === 'expired') return { label: '已过期', tone: 'danger' }
  if (account.status === 'expiring') return { label: '即将过期', tone: 'warning' }
  if (account.status === 'ok') return { label: '有效', tone: 'success' }
  return { label: '未知', tone: 'warning' }
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('alerts.changed', (next) => set(payload, next)))
  void refresh()
}

export default function Panel() {
  const data = read(payload)
  const problem = read(error)
  const busyValue = read(busy)
  const opError = read(actionError)
  const opNote = read(actionNote)
  const alerts = data?.alerts ?? []
  const accounts = data?.accounts ?? []
  return (
    <Stack gap="md">
      <Row justify="between">
        <Heading>Codex Token Alerts</Heading>
        <Badge tone={alerts.length === 0 ? 'success' : alerts.some((a) => a.status === 'expired') ? 'danger' : 'warning'}>
          {alerts.length === 0 ? 'OK' : `${alerts.length} alert`}
        </Badge>
      </Row>
      {problem ? (
        <Text size="xs">Error: {problem}</Text>
      ) : null}
      {alerts.length === 0 ? (
        <Text muted size="xs">
          {data?.available
            ? 'All managed accounts are fresh. No refresh needed.'
            : 'No alert file yet; token sync may not have run.'}
        </Text>
      ) : (
        alerts.map((alert) => (
          <Stack key={`${alert.email}-${alert.status}`} gap="xs">
            <Row justify="between" gap="xs">
              <Text size="sm">{alert.email}</Text>
              <Badge tone={alert.status === 'expired' ? 'danger' : 'warning'}>
                {alert.status === 'expired' ? 'EXPIRED' : 'EXPIRING'}
              </Badge>
            </Row>
            <Text muted size="xs">{alert.message}</Text>
          </Stack>
        ))
      )}
      {data?.accounts_error ? (
        <Text size="xs">Account expiry error: {data.accounts_error}</Text>
      ) : null}
      {accounts.length > 0 ? (
        <Stack gap="sm">
          <Text size="sm">本机受管账号</Text>
          <Text muted size="xs">同步 token = 只拉取新 token 不刷新；刷新 token = 在 5090 显式刷新</Text>
          {accounts.map((account) => {
            const badge = accountBadge(account)
            const syncBusy = busyValue === `${account.email}:sync`
            const refreshBusy = busyValue === `${account.email}:refresh`
            return (
              <Stack key={account.email} gap="xs">
                <Row justify="between" gap="xs">
                  <Text size="sm">{account.email}</Text>
                  <Badge tone={badge.tone}>{badge.label}</Badge>
                </Row>
                <Text muted size="xs">
                  {account.exp
                    ? `过期时间: ${formatBeijing(account.exp)} 北京时间（${formatRemaining(account.remaining_seconds)}）`
                    : '过期时间: 未知'}
                </Text>
                <Text muted size="xs">
                  最近同步: {account.last_sync_at ? `${formatBeijing(account.last_sync_at)} 北京时间` : '从未'}
                </Text>
                <Text muted size="xs">
                  最近刷新: {account.last_refresh_at ? `${formatBeijing(account.last_refresh_at)} 北京时间` : '从未'}
                </Text>
                <Row gap="xs">
                  <Button
                    variant="ghost"
                    disabled={busyValue !== null}
                    onPress={() => void runAction(account.email, 'sync')}
                  >
                    {syncBusy ? '同步中…' : '同步 token'}
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={busyValue !== null}
                    onPress={() => void runAction(account.email, 'refresh')}
                  >
                    {refreshBusy ? '刷新中…' : '刷新 token'}
                  </Button>
                </Row>
              </Stack>
            )
          })}
        </Stack>
      ) : null}
      {opError ? (
        <Text size="xs">操作失败: {opError}</Text>
      ) : null}
      {opNote ? (
        <Text muted size="xs">{opNote}</Text>
      ) : null}
      {data?.updated_at ? (
        <Text muted size="xs">更新时间: {formatBeijing(data.updated_at)} 北京时间</Text>
      ) : null}
      <Row gap="xs">
        <Button variant="ghost" disabled={busyValue !== null} onPress={() => void refresh()}>
          重新读取状态
        </Button>
      </Row>
    </Stack>
  )
}
