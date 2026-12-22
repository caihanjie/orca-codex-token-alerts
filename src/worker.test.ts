import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import * as main from './worker'

test('reads alert file and updates status bar', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-token-alerts-'))
  const file = path.join(dir, 'alert.json')
  fs.writeFileSync(file, JSON.stringify({
    updated_at: '2026-12-22T00:00:00Z',
    alerts: [
      {
        email: 'suixuan1128@gmail.com',
        status: 'expired',
        remaining_seconds: -60,
        exp: '2026-12-21T00:00:00Z',
        current: true,
        message: 'suixuan1128@gmail.com token expired; run: refresh suixuan1128@gmail.com'
      }
    ]
  }))
  process.env.CODEX_TOKEN_SYNC_ALERT_FILE = file
  try {
    const host = mockHost({ results: { 'statusBar.update': () => ({ ok: true }) } })
    const worker = await mountWorker(main, { host })
    const payload = await worker.request('alerts.get', {})
    assert.equal(payload.available, true)
    assert.equal(payload.alerts.length, 1)
    const calls = worker.host.callsOf('statusBar.update')
    assert.ok(calls.length >= 1)
    const last = calls[calls.length - 1] as { params?: { text?: string; tone?: string; visible?: boolean } }
    assert.equal(last.params?.visible, true)
    assert.equal(last.params?.tone, 'danger')
    assert.deepEqual(worker.refusals, [])
    await worker.deactivate()
  } finally {
    delete process.env.CODEX_TOKEN_SYNC_ALERT_FILE
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
