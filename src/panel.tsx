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
import type { CodexTokenAlertsPayload } from './protocol'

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

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('alerts.changed', (next) => set(payload, next)))
  void refresh()
}

export default function Panel() {
  const data = read(payload)
  const problem = read(error)
  const alerts = data?.alerts ?? []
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
            : 'No alert file yet; hourly token sync may not have run.'}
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
      {data?.updated_at ? (
        <Text muted size="xs">Updated: {data.updated_at}</Text>
      ) : null}
      <Row gap="xs">
        <Button variant="ghost" onPress={() => void refresh()}>Refresh</Button>
      </Row>
    </Stack>
  )
}
