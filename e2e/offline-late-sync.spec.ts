import { test, expect } from '@playwright/test'
import {
  API_BASE,
  apiLoginStudent,
  assertNoErrors,
  createDisposableSession,
  installSessionCleanup,
  loginFaculty,
  trackErrors,
} from './helpers'

installSessionCleanup()

test.use({ serviceWorkers: 'block' })

/**
 * A student who scanned in class with no internet, and whose phone reconnects after the professor ended the class,
 * is counted as present (inside the school's time limit) instead of being sent to the dispute queue.
 */
test.describe('Offline check-in that arrives after the class ended', () => {
  test('is recorded as present and replaces the automatic absent', async ({ page, request }) => {
    const errors = trackErrors(page)
    await loginFaculty(page)
    const sessionId = await createDisposableSession(page, { daysFromNow: 17 })
    await page.goto(`/faculty/sessions/${sessionId}`)
    await page.getByRole('button', { name: /Start class & generate QR/i }).click()
    await page.getByRole('radiogroup', { name: 'Grace period' }).getByRole('radio', { name: '5 min' }).click()
    await page.getByRole('radiogroup', { name: 'Considered absent after' }).getByRole('radio', { name: '10 min' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Start class', exact: true }).click()
    await expect(page.getByAltText('Scannable session QR code').first()).toBeVisible({ timeout: 20_000 })

    const session = (await (await page.request.get(`${API_BASE}/sessions/${sessionId}`)).json()) as {
      qrToken?: string
    }
    expect(session.qrToken).toBeTruthy()

    // The student scans offline in class, then the professor ends the class.
    const scannedAt = new Date().toISOString()
    const ended = await page.request.post(`${API_BASE}/sessions/${sessionId}/end`)
    expect(ended.ok(), await ended.text()).toBeTruthy()

    // The phone reconnects and sends what it saved.
    await apiLoginStudent(request)
    const clientAttemptId = `e2e-late-offline-${Date.now()}`
    const batch = await request.post(`${API_BASE}/sync/attendance/batches`, {
      data: {
        records: [
          {
            sessionId,
            qrToken: session.qrToken,
            deviceId: 'e2e-late-offline-device',
            clientAttemptId,
            inputChannel: 'camera',
            lat: 14.8697,
            lon: 120.9991,
            accuracyMeters: 8,
            mocked: false,
            scannedAt,
            locationCapturedAt: scannedAt,
          },
        ],
      },
    })
    expect(batch.ok(), await batch.text()).toBeTruthy()
    const receipt = (await batch.json()) as { receiptId?: string; results?: Array<Record<string, unknown>> }

    let result: Record<string, unknown> | undefined = receipt.results?.[0]
    for (let attempt = 0; !result && receipt.receiptId && attempt < 20; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 500))
      const poll = await request.get(`${API_BASE}/sync/attendance/batches/${receipt.receiptId}`)
      const body = (await poll.json()) as { state?: string; results?: Array<Record<string, unknown>> }
      if (body.state === 'completed' || body.state === 'done') result = body.results?.[0]
    }
    expect(result, 'the batch should complete').toBeTruthy()
    expect(result?.error, JSON.stringify(result)).toBeUndefined()
    expect(result?.status, JSON.stringify(result)).toBe('present')

    // The professor sees a present student, not a dispute.
    const records = (await (
      await page.request.get(`${API_BASE}/attendance?sessionId=${sessionId}&limit=200`)
    ).json()) as unknown
    const list = (Array.isArray(records) ? records : ((records as { items?: unknown[] }).items ?? [])) as Array<{
      studentId?: string
      status?: string
    }>
    const mine = list.find((record) => record.studentId === 's-001')
    expect(mine?.status, JSON.stringify(mine)).toBe('present')
    assertNoErrors(errors)
  })
})
