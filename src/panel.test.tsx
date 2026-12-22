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
        ]
      })
    }
  })
  const view = await mount(panel, { host })
  const found = view.find({ text: 'suixuan1128@gmail.com' })
  assert.ok(found)
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})
