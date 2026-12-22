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

async function refresh(): Promise<void> {
  try {
    set(payload, await plugin.request('alerts.get', {}))
    set(error, null)
  } catch (err) {
    set(error, String((err as Error)?.message ?? err))
  }
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function formatLocal(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

function formatRemaining(seconds: number | null): string {
  if (seconds === null) return 'unknown'
  if (seconds <= 0) return 'expired'
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  if (days > 0) return `${days}d${hours}h left`
  if (hours > 0) return `${hours}h${minutes}m left`
  return `${minutes}m left`
}

function accountBadge(account: ManagedAccountExpiry): { label: string; tone: 'success' | 'warning' | 'danger' } {
  if (account.status === 'expired') return { label: 'EXPIRED', tone: 'danger' }
  if (account.status === 'expiring') return { label: 'EXPIRING', tone: 'warning' }
  if (account.status === 'ok') return { label: 'OK', tone: 'success' }
  return { label: 'UNKNOWN', tone: 'warning' }
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('alerts.changed', (next) => set(payload, next)))
  void refresh()
}

export default function Panel() {
  const data = read(payload)
  const problem = read(error)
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
          <Text size="sm">Managed accounts on this Mac</Text>
          {accounts.map((account) => {
            const badge = accountBadge(account)
            return (
              <Stack key={account.email} gap="xs">
                <Row justify="between" gap="xs">
                  <Text size="sm">{account.email}</Text>
                  <Badge tone={badge.tone}>{badge.label}</Badge>
                </Row>
                <Text muted size="xs">
                  {account.exp
                    ? `Expires ${formatLocal(account.exp)} (${formatRemaining(account.remaining_seconds)})`
                    : 'Expiry unknown'}
                </Text>
              </Stack>
            )
          })}
        </Stack>
      ) : null}
      {data?.updated_at ? (
        <Text muted size="xs">Updated: {data.updated_at}</Text>
      ) : null}
      <Row gap="xs">
        <Button variant="ghost" onPress={() => void refresh()}>Refresh</Button>
      </Row>
    </Stack>
  )
}
