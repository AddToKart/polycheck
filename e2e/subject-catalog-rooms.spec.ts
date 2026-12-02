import { test, expect, type Browser } from '@playwright/test'
import { API_BASE, apiLoginFaculty, apiLogout, assertNoErrors, loginFaculty, trackErrors, installSessionCleanup } from './helpers'

installSessionCleanup()

// plan/subject-catalog-rooms-plan.md W7 — subject catalog ("data bank") +
// room catalog with availability. API legs prove the authoritative contracts
// (overlap gate, section isolation); the browser leg proves the super-admin
// console surfaces and the teacher picker renders the bank.
test.use({ serviceWorkers: 'block' })

const FACULTY_B_EMAIL = 'mesantos@example.edu.ph'
const ADMIN_EMAIL = 'mcreyes@example.edu.ph'
const ROOM_CODE = 'E2E Room 7A'
const FUTURE_DATE = '2099-06-02'
const GEOFENCE = { latitude: 14.8697, longitude: 120.9991, radiusMeters: 40 }

/** Faculty API context with guaranteed logout. */
async function facultyApi(browser: Browser, email = 'jmdelacruz@example.edu.ph') {
  const context = await browser.newContext()
  await apiLoginFaculty(context.request, email)
  return context
}

test.describe('Subject catalog + room availability', () => {
  test('a room another class has asks first, sharing it is audited, and a class can be cancelled', async ({ browser }) => {
    const teacher = await facultyApi(browser)
    const other = await facultyApi(browser, FACULTY_B_EMAIL)
    const admin = await facultyApi(browser, ADMIN_EMAIL)
    try {
      const created = await admin.request.post(`${API_BASE}/rooms`, { data: { code: ROOM_CODE, name: 'E2E Availability Room' } })
      // Idempotent across reruns: 201 on first, 409 when the code already exists.
      expect([201, 409]).toContain(created.status())

      // A date of its own for this run, so an earlier run's classes cannot be in the way.
      const date = new Date(Date.parse(`${FUTURE_DATE}T00:00:00Z`) + (Date.now() % 3000) * 86_400_000)
        .toISOString()
        .slice(0, 10)
      const book = (
        context: typeof teacher,
        sectionId: string,
        startTime: string,
        endTime: string,
        extra: Record<string, unknown> = {},
      ) =>
        context.request.post(`${API_BASE}/sessions`, {
          data: {
            sectionId,
            subjectName: 'E2E room check',
            date,
            startTime,
            endTime,
            room: ROOM_CODE,
            mode: 'in_person',
            geofence: GEOFENCE,
            ...extra,
          },
        })

      const first = await book(teacher, 'sec-001', '09:00', '10:30')
      expect(first.status()).toBe(201)
      const firstClass = await first.json()
      // Rooms are monitored, not reserved: nothing is held.
      expect(firstClass).toMatchObject({ room: ROOM_CODE })
      expect(firstClass.roomReserved).toBeFalsy()

      // Availability shows what is scheduled, with the details the owner decided to reveal.
      const availability = await admin.request.get(`${API_BASE}/rooms/availability?date=${date}&startTime=10:00&endTime=11:00`)
      expect(availability.ok()).toBeTruthy()
      const rooms = (await availability.json()) as Array<{
        code: string
        status: string
        occupants?: Array<Record<string, unknown>>
      }>
      const listed = rooms.find((room) => room.code === ROOM_CODE)
      expect(listed?.status).toBe('occupied')
      expect(listed?.occupants?.[0]).toMatchObject({
        teacherName: expect.stringContaining('Dela Cruz'),
        startTime: '09:00',
        endTime: '10:30',
      })

      // Another professor is asked first: a 409 listing who is there, and nothing is saved.
      const asked = await book(other, 'sec-004', '10:00', '11:00')
      expect(asked.status()).toBe(409)
      const conflict = await asked.json()
      expect(conflict.code).toBe('room_conflict')
      expect(conflict.conflicts[0]).toMatchObject({ roomCode: ROOM_CODE, startTime: '09:00' })

      // After the professor confirms, the class is saved in the same room.
      const shared = await book(other, 'sec-004', '10:00', '11:00', { allowRoomOverlap: true })
      expect(shared.status()).toBe(201)

      // A class starting as the other one ends needs no question.
      expect((await book(other, 'sec-005', '11:00', '12:30')).status()).toBe(201)

      // Using a busy room is written to the audit log the administrator reads.
      const audit = await admin.request.get(`${API_BASE}/audit-logs?action=session.room_overlap_acknowledged&pageSize=5`)
      expect(audit.ok()).toBeTruthy()
      const entries = (await audit.json()) as { items: Array<{ action: string; actorName?: string; flag?: string }> }
      expect(entries.items.length).toBeGreaterThan(0)
      expect(entries.items[0]).toMatchObject({ action: 'session.room_overlap_acknowledged' })

      // There is no reservation to release any more.
      const released = await teacher.request.patch(`${API_BASE}/sessions/${firstClass.id}/room-reservation`, {
        data: { reserved: false },
      })
      expect(released.status()).toBe(404)

      // A professor can cancel a class that has not started, but must say why.
      const noReason = await teacher.request.post(`${API_BASE}/sessions/${firstClass.id}/cancel`, { data: { reason: 'no' } })
      expect(noReason.status()).toBe(400)
      const cancelled = await teacher.request.post(`${API_BASE}/sessions/${firstClass.id}/cancel`, {
        data: { reason: 'E2E: the professor is at a seminar' },
      })
      expect(cancelled.ok()).toBeTruthy()
      expect(await cancelled.json()).toMatchObject({ id: firstClass.id, cancelled: true })

      // The class is gone: cancelling it again finds nothing.
      const gone = await teacher.request.post(`${API_BASE}/sessions/${firstClass.id}/cancel`, {
        data: { reason: 'E2E: cancelling twice' },
      })
      expect(gone.status()).toBe(404)

      // The super admin sees who cancelled what, and why.
      const cancelAudit = await admin.request.get(`${API_BASE}/audit-logs?action=session.cancelled&pageSize=5`)
      expect(cancelAudit.ok()).toBeTruthy()
      const cancelEntries = (await cancelAudit.json()) as { items: Array<{ action: string; detail?: string; severity?: string }> }
      expect(cancelEntries.items[0]).toMatchObject({ action: 'session.cancelled' })
      expect(cancelEntries.items[0]?.detail ?? '').toContain('seminar')
      expect(cancelEntries.items[0]).toMatchObject({ severity: 'review', flag: 'Class cancelled' })

      // The room is free again at the cancelled time.
      const after = await admin.request.get(`${API_BASE}/rooms/availability?date=${date}&startTime=09:00&endTime=09:45`)
      const freed = ((await after.json()) as Array<{ code: string; status: string }>).find((room) => room.code === ROOM_CODE)
      expect(freed?.status).toBe('available')
    } finally {
      for (const context of [teacher, other, admin]) {
        await apiLogout(context.request).catch(() => undefined)
        await context.close()
      }
    }
  })

  test('the same subject serves two teachers with isolated sections', async ({ browser }) => {
    const teacherB = await facultyApi(browser, FACULTY_B_EMAIL)
    try {
      const catalog = await teacherB.request.get(`${API_BASE}/subjects/catalog`)
      expect(catalog.ok()).toBeTruthy()
      const catalogSubjects = (await catalog.json()) as Array<{ id: string; code: string }>
      expect(catalogSubjects.map((subject) => subject.id)).toContain('subj-001')
      // The catalog carries no section data.
      expect(catalogSubjects.find((subject) => subject.id === 'subj-001')).not.toHaveProperty('sections')

      const uniqueLabel = `E2E-ISO-${Date.now() % 100000}`
      const created = await teacherB.request.post(`${API_BASE}/sections`, {
        data: {
          subjectId: 'subj-001',
          section: uniqueLabel,
          course: 'BSIT',
          room: 'E2E Room 7B',
          schedule: [{ day: 'Wed', startTime: '15:00', endTime: '16:30' }],
          semester: '2nd Semester AY 2099-2100',
        },
      })
      expect(created.status()).toBe(201)
      const section = await created.json()

      // Teacher B sees the subject (adopted via their section)…
      const mine = await teacherB.request.get(`${API_BASE}/subjects`)
      const mineBody = (await mine.json()) as Array<{ id: string }>
      expect(mineBody.map((subject) => subject.id)).toContain('subj-001')

      // …and only their own sections inside it.
      const detail = await teacherB.request.get(`${API_BASE}/subjects/subj-001`)
      expect(detail.ok()).toBeTruthy()
      const detailBody = await detail.json()
      const ownLabels = detailBody.sections.map((s: { section: string }) => s.section)
      expect(ownLabels).toContain(uniqueLabel)
      expect(ownLabels).not.toContain('A')

      // Teacher A's view of the same subject never contains teacher B's section.
      const teacherA = await facultyApi(browser)
      try {
        const theirs = await teacherA.request.get(`${API_BASE}/subjects/subj-001`)
        const theirsBody = await theirs.json()
        const labels = theirsBody.sections.map((s: { section: string }) => s.section)
        expect(labels).toContain('A')
        expect(labels).not.toContain(uniqueLabel)
      } finally {
        await apiLogout(teacherA.request).catch(() => undefined)
        await teacherA.close()
      }

      // Cleanup the adopted section (no session history → deletable).
      const removed = await teacherB.request.delete(`${API_BASE}/sections/${section.id}`)
      expect([200, 204]).toContain(removed.status())
    } finally {
      await apiLogout(teacherB.request).catch(() => undefined)
      await teacherB.close()
    }
  })

  test('the super admin console exposes the academic catalog (Academic Catalog group + Rooms page)', async ({
    browser,
  }) => {
    const admin = await browser.newContext()
    const page = await admin.newPage()
    const errors = trackErrors(page)
    try {
      await loginFaculty(page, ADMIN_EMAIL)
      await expect(page.getByRole('link', { name: 'Rooms', exact: true })).toBeVisible()

      await page.goto('/faculty/rooms')
      await expect(page.getByRole('heading', { name: 'Rooms' })).toBeVisible()
      // The seeded rooms from the catalog backfill are listed and manageable.
      await expect(page.getByText('CCIS Lab 3').first()).toBeVisible()
      await expect(page.getByRole('button', { name: 'New room' })).toBeVisible()
      assertNoErrors(errors)
    } finally {
      await page.close()
      await admin.close()
    }
  })

  test('the teacher create-session flow renders the room catalog field', async ({ browser }) => {
    const teacher = await browser.newContext()
    const page = await teacher.newPage()
    const errors = trackErrors(page)
    try {
      await loginFaculty(page)
      await page.goto('/faculty/sessions/create')
      await expect(page.getByLabel('Room')).toBeVisible()
      assertNoErrors(errors)
    } finally {
      await page.close()
      await teacher.close()
    }
  })
})
