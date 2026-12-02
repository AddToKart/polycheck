import { test, expect, type Browser } from '@playwright/test'
import { API_BASE, apiLoginFaculty, apiLogout, installSessionCleanup } from './helpers'

installSessionCleanup()

// Two professors exchange the rooms of two classes held at overlapping times. Nothing changes until the other
// professor accepts; then both rooms change together and the super admin can read it in the audit log.
test.use({ serviceWorkers: 'block' })

const FACULTY_B_EMAIL = 'mesantos@example.edu.ph'
const ADMIN_EMAIL = 'mcreyes@example.edu.ph'
const GEOFENCE = { latitude: 14.8697, longitude: 120.9991, radiusMeters: 40 }

async function facultyApi(browser: Browser, email = 'jmdelacruz@example.edu.ph') {
  const context = await browser.newContext()
  await apiLoginFaculty(context.request, email)
  return context
}

test('professors exchange rooms only after the other accepts, and it is audited', async ({ browser }) => {
  const teacherA = await facultyApi(browser)
  const teacherB = await facultyApi(browser, FACULTY_B_EMAIL)
  const admin = await facultyApi(browser, ADMIN_EMAIL)
  try {
    // Two rooms of their own, so no other test is in the way. 201 the first time, 409 on a rerun.
    for (const code of ['E2E Swap A', 'E2E Swap B']) {
      const created = await admin.request.post(`${API_BASE}/rooms`, { data: { code } })
      expect([201, 409]).toContain(created.status())
    }
    const date = new Date(Date.parse('2098-06-02T00:00:00Z') + (Date.now() % 3000) * 86_400_000).toISOString().slice(0, 10)
    const book = async (context: typeof teacherA, sectionId: string, room: string, startTime: string, endTime: string) => {
      const response = await context.request.post(`${API_BASE}/sessions`, {
        data: { sectionId, subjectName: 'E2E swap', date, startTime, endTime, room, mode: 'in_person', geofence: GEOFENCE },
      })
      expect(response.status(), await response.text()).toBe(201)
      return (await response.json()) as { id: string; room: string }
    }
    const first = await book(teacherA, 'sec-001', 'E2E Swap A', '09:00', '10:30')
    const second = await book(teacherB, 'sec-004', 'E2E Swap B', '10:00', '11:30')
    const roomOf = async (context: typeof teacherA, id: string) =>
      ((await (await context.request.get(`${API_BASE}/sessions/${id}`)).json()) as { room: string }).room

    // A's class could swap with B's, and the other way round.
    const candidates = (await (await teacherA.request.get(`${API_BASE}/room-swaps/candidates?sessionId=${first.id}`)).json()) as Array<{
      sessionId: string
      room: string
      teacherName: string
    }>
    expect(candidates.map((item) => item.sessionId)).toContain(second.id)

    // Asking changes nothing.
    const asked = await teacherA.request.post(`${API_BASE}/room-swaps`, { data: { sessionId: first.id, targetSessionId: second.id } })
    expect(asked.status(), await asked.text()).toBe(201)
    const request = (await asked.json()) as { id: string; status: string; direction: string }
    expect(request).toMatchObject({ status: 'pending', direction: 'outgoing' })
    expect(await roomOf(teacherA, first.id)).toBe('E2E Swap A')
    expect(await roomOf(teacherB, second.id)).toBe('E2E Swap B')

    // The same class cannot have two open requests.
    const again = await teacherA.request.post(`${API_BASE}/room-swaps`, { data: { sessionId: first.id, targetSessionId: second.id } })
    expect(again.status()).toBe(409)

    // The professor asked sees it, and only they can accept.
    const incoming = (await (await teacherB.request.get(`${API_BASE}/room-swaps`)).json()) as Array<{ id: string; direction: string }>
    expect(incoming.find((item) => item.id === request.id)?.direction).toBe('incoming')
    expect((await teacherA.request.post(`${API_BASE}/room-swaps/${request.id}/accept`)).status()).toBe(403)

    // Accepting exchanges both rooms together.
    const accepted = await teacherB.request.post(`${API_BASE}/room-swaps/${request.id}/accept`)
    expect(accepted.status(), await accepted.text()).toBe(200)
    expect(await accepted.json()).toMatchObject({ status: 'accepted' })
    expect(await roomOf(teacherA, first.id)).toBe('E2E Swap B')
    expect(await roomOf(teacherB, second.id)).toBe('E2E Swap A')

    // It cannot be accepted twice.
    expect((await teacherB.request.post(`${API_BASE}/room-swaps/${request.id}/accept`)).status()).toBe(409)

    // The super admin reads it in the audit log.
    const audit = await admin.request.get(`${API_BASE}/audit-logs?action=session.rooms_swapped&pageSize=5`)
    const entries = (await audit.json()) as { items: Array<{ action: string; severity: string; flag?: string; detail?: string }> }
    expect(entries.items[0]).toMatchObject({ action: 'session.rooms_swapped', severity: 'review' })
    expect(entries.items[0]?.detail ?? '').toContain('E2E Swap')

    // Asking again and being declined leaves the rooms where they are.
    const second_ask = await teacherA.request.post(`${API_BASE}/room-swaps`, { data: { sessionId: first.id, targetSessionId: second.id } })
    expect(second_ask.status(), await second_ask.text()).toBe(201)
    const declinedId = ((await second_ask.json()) as { id: string }).id
    const declined = await teacherB.request.post(`${API_BASE}/room-swaps/${declinedId}/decline`)
    expect(declined.status()).toBe(200)
    expect(await declined.json()).toMatchObject({ status: 'declined' })
    expect(await roomOf(teacherA, first.id)).toBe('E2E Swap B')

    // A professor cannot swap with their own class, and a student has no part in it.
    expect(
      (await teacherA.request.post(`${API_BASE}/room-swaps`, { data: { sessionId: first.id, targetSessionId: first.id } })).status(),
    ).toBe(400)
    expect((await admin.request.get(`${API_BASE}/room-swaps`)).status()).toBe(403)
  } finally {
    for (const context of [teacherA, teacherB, admin]) {
      await apiLogout(context.request).catch(() => undefined)
      await context.close()
    }
  }
})
