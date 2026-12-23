import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import * as main from './worker'

function fakeJwt(payload: Record<string, unknown>): string {
  return `x.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.y`
}

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'codex-token-alerts-'))
}

function writeConfig(dir: string): string {
  const config = path.join(dir, 'config')
  fs.writeFileSync(config, 'TARGET_EMAILS=suixuan1128@gmail.com,wenjiawen0707@gmail.com,senzai2613@gmail.com\n')
  return config
}

test('reads alert file and updates status bar', async () => {
  const dir = makeTempDir()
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
  process.env.CODEX_TOKEN_SYNC_ACCOUNTS_ROOT = dir
  process.env.CODEX_TOKEN_SYNC_CONFIG_FILE = writeConfig(dir)
  try {
    const host = mockHost({ results: { 'statusBar.update': () => ({ ok: true }) } })
    const worker = await mountWorker(main, { host })
    const payload = await worker.request('alerts.get', {})
    assert.equal(payload.available, true)
    assert.equal(payload.alerts.length, 1)
    const calls = worker.host.callsOf('statusBar.update')
    assert.ok(calls.length >= 1)
    const last = calls[calls.length - 1] as { text?: string; tone?: string; visible?: boolean }
    assert.equal(last.visible, true)
    assert.equal(last.tone, 'danger')
    assert.deepEqual(worker.refusals, [])
    await worker.deactivate()
  } finally {
    delete process.env.CODEX_TOKEN_SYNC_ALERT_FILE
    delete process.env.CODEX_TOKEN_SYNC_ACCOUNTS_ROOT
    delete process.env.CODEX_TOKEN_SYNC_CONFIG_FILE
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('reports local managed account expiry times and sync timestamps', async () => {
  const dir = makeTempDir()
  const home = path.join(dir, 'codex-accounts', 'managed-1', 'home')
  fs.mkdirSync(home, { recursive: true })
  const exp = Math.floor(Date.now() / 1000) + 5 * 24 * 3600
  fs.writeFileSync(path.join(home, 'auth.json'), JSON.stringify({
    auth_mode: 'chatgpt',
    tokens: {
      id_token: fakeJwt({ email: 'wenjiawen0707@gmail.com' }),
      access_token: fakeJwt({ exp }),
      refresh_token: ''
    }
  }))
  const systemDir = path.join(dir, 'system')
  fs.mkdirSync(systemDir, { recursive: true })
  fs.writeFileSync(path.join(systemDir, 'auth.json'), JSON.stringify({
    auth_mode: 'chatgpt',
    tokens: {
      id_token: fakeJwt({ email: 'suixuan1128@gmail.com' }),
      access_token: fakeJwt({ exp: exp + 3600 }),
      refresh_token: ''
    }
  }))
  const timesFile = path.join(dir, 'account-times.json')
  fs.writeFileSync(timesFile, JSON.stringify({
    accounts: {
      'wenjiawen0707@gmail.com': {
        last_sync_at: '2026-12-22T20:00:00Z',
        last_refresh_at: '2026-12-22T19:00:00Z'
      }
    }
  }))
  process.env.CODEX_TOKEN_SYNC_ACCOUNTS_ROOT = dir
  process.env.CODEX_TOKEN_SYNC_CONFIG_FILE = writeConfig(dir)
  process.env.CODEX_TOKEN_SYNC_ALERT_FILE = path.join(dir, 'alert.json')
  process.env.CODEX_TOKEN_SYNC_ACCOUNT_TIMES_FILE = timesFile
  try {
    const host = mockHost({ results: { 'statusBar.update': () => ({ ok: true }) } })
    const worker = await mountWorker(main, { host })
    const payload = await worker.request('alerts.get', {})
    assert.equal(payload.accounts.length, 2)
    const wen = payload.accounts.find((a) => a.email === 'wenjiawen0707@gmail.com')
    assert.ok(wen)
    assert.equal(wen.status, 'ok')
    assert.equal(wen.exp, new Date(exp * 1000).toISOString())
    assert.ok(wen.remaining_seconds > 0)
    assert.equal(wen.last_sync_at, '2026-12-22T20:00:00Z')
    assert.equal(wen.last_refresh_at, '2026-12-22T19:00:00Z')
    const sui = payload.accounts.find((a) => a.email === 'suixuan1128@gmail.com')
    assert.ok(sui)
    assert.equal(sui.source, 'system')
    assert.equal(sui.last_sync_at, null)
    assert.deepEqual(worker.refusals, [])
    await worker.deactivate()
  } finally {
    delete process.env.CODEX_TOKEN_SYNC_ACCOUNTS_ROOT
    delete process.env.CODEX_TOKEN_SYNC_CONFIG_FILE
    delete process.env.CODEX_TOKEN_SYNC_ALERT_FILE
    delete process.env.CODEX_TOKEN_SYNC_ACCOUNT_TIMES_FILE
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
