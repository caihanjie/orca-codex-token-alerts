import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'

test('shows expiring alerts from the worker', async () => {
  const host = mockHost({
    requests: {
      'alerts.get': () => ({
        updated_at: '2026-12-22T00:00:00Z',
        available: true,
        alerts: [
          {
            email: 'suixuan1128@gmail.com',
            status: 'expiring',
            remaining_seconds: 86000,
            exp: '2026-12-25T00:00:00Z',
            current: true,
            message: 'suixuan1128@gmail.com token expires in 23h; run: refresh suixuan1128@gmail.com'
          }
        ],
        accounts: [
          {
            email: 'suixuan1128@gmail.com',
            exp: '2026-12-25T00:00:00Z',
            remaining_seconds: 86000,
            status: 'expiring',
            source: 'orca-managed'
          },
          {
            email: 'wenjiawen0707@gmail.com',
            exp: '2027-01-01T02:25:19Z',
            remaining_seconds: 802316,
            status: 'ok',
            source: 'orca-managed'
          }
        ]
      })
    }
  })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: 'suixuan1128@gmail.com' }))
  assert.ok(view.find({ text: 'wenjiawen0707@gmail.com' }))
  assert.ok(view.find({ text: 'Managed accounts on this Mac' }))
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})
