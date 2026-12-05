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
 * Typing the class code is a professor switch, and the check-in map must show real check-ins only:
 * - with the switch off, a pasted or uploaded code is refused (a camera scan still works);
 * - a scan from outside the class area is refused, saved as a denied attempt, and plotted on the map;
 * - the "pending" rows made when a class starts are never drawn as ghost students.
 */
test.describe('Class code switch and check-in map', () => {
  test('a typed code is refused unless the professor allows it, and an outside scan reaches the map', async ({
    page,
    request,
  }) => {
    const errors = trackErrors(page)
    await loginFaculty(page)
    const sessionId = await createDisposableSession(page, { daysFromNow: 15 })
    await page.goto(`/faculty/sessions/${sessionId}`)

    await page.getByRole('button', { name: /Start class & generate QR/i }).click()
    await expect(page.getByRole('dialog')).toContainText('Start class')
    // The switch starts off: typing the class code is something the professor opts into.
    await expect(page.getByLabel('Let students type or upload the code')).not.toBeChecked()
    await page.getByRole('radiogroup', { name: 'Grace period' }).getByRole('radio', { name: '5 min' }).click()
    await page.getByRole('radiogroup', { name: 'Considered absent after' }).getByRole('radio', { name: '10 min' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Start class', exact: true }).click()
    await expect(page.getByAltText('Scannable session QR code').first()).toBeVisible({ timeout: 20_000 })

    const session = (await (await page.request.get(`${API_BASE}/sessions/${sessionId}`)).json()) as {
      qrToken?: string
    }
    expect(session.qrToken).toBeTruthy()

    await apiLoginStudent(request)
    const inside = { lat: 14.8697, lon: 120.9991, accuracyMeters: 8, mocked: false }

    // 1. Typed code, switch off -> refused with the plain reason.
    const typed = await request.post(`${API_BASE}/attendance/scan`, {
      data: {
        sessionId,
        qrToken: session.qrToken,
        deviceId: 'e2e-code-entry-device',
        inputChannel: 'manual',
        clientAttemptId: `e2e-typed-${Date.now()}`,
        ...inside,
      },
    })
    const typedBody = (await typed.json()) as { error?: string; reason?: string; status?: string }
    expect(typedBody.error ?? '', JSON.stringify(typedBody)).toMatch(/camera|code|QR/i)
    expect(typedBody.status).not.toBe('present')

    // 2. Scan from ~330 m outside the class area with the camera -> refused as outside, still recorded.
    const outside = await request.post(`${API_BASE}/attendance/scan`, {
      data: {
        sessionId,
        qrToken: session.qrToken,
        deviceId: 'e2e-code-entry-device',
        inputChannel: 'camera',
        clientAttemptId: `e2e-outside-${Date.now()}`,
        lat: 14.8727,
        lon: 120.9991,
        accuracyMeters: 8,
        mocked: false,
      },
    })
    const outsideBody = (await outside.json()) as { error?: string }
    expect(outsideBody.error ?? '', JSON.stringify(outsideBody)).toBeTruthy()

    const attempts = (await (
      await page.request.get(`${API_BASE}/attendance/attempts?sessionId=${sessionId}`)
    ).json()) as Array<{ outcome?: string; accepted?: boolean; denialReason?: string; latitude?: number | null }>
    expect(attempts.some((attempt) => attempt.latitude != null), JSON.stringify(attempts)).toBe(true)

    // 3. The map: the outside attempt is counted, and the waiting students are not drawn as check-ins.
    await page.reload()
    await page.getByRole('button', { name: 'Open the live check-in map' }).click()
    const dialog = page.getByRole('dialog')
    const counters = dialog.getByTestId('radar-counters')
    await expect(counters).toContainText(/Checked in: 0/, { timeout: 20_000 })
    await expect(counters).toContainText(/Not accepted: [1-9]/, { timeout: 20_000 })
    await page.keyboard.press('Escape')
    // Leave nothing running: an open class would give the student a pending row that later journeys trip over.
    await page.request.post(`${API_BASE}/sessions/${sessionId}/end`)
    assertNoErrors(errors)
  })
})
