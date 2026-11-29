import { test, expect, type Browser } from '@playwright/test'
import { apiLoginFaculty, apiLogout, assertNoErrors, loginFaculty, trackErrors, installSessionCleanup } from './helpers'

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
  test('occupied rooms gate session creation until the overlap is acknowledged (D-B/D-C)', async ({ browser }) => {
    const teacher = await facultyApi(browser)
    const admin = await facultyApi(browser, ADMIN_EMAIL)
    try {
      const created = await admin.request.post('/rooms', { data: { code: ROOM_CODE, name: 'E2E Availability Room' } })
      // Idempotent across reruns: 201 on first, 409 when the code already exists.
      expect([201, 409]).toContain(created.status())
      const roomId = created.status() === 409
        ? ((await admin.request.get('/rooms').then((r) => r.json())) as Array<{ code: string; id: string }>).find(
            (room) => room.code === ROOM_CODE,
          )!.id
        : (await created.json()).id

      // First class books the room (rerun tolerance: the slot may already exist).
      const first = await teacher.request.post('/sessions', {
        data: {
          sectionId: 'sec-001',
          subjectName: 'Software Engineering',
          date: FUTURE_DATE,
          startTime: '09:00',
          endTime: '10:30',
          room: ROOM_CODE,
          mode: 'in_person',
          geofence: GEOFENCE,
        },
      })
      expect([201, 409]).toContain(first.status())

      // Availability reports the room occupied with D-C occupant details.
      const availability = await admin.request.get(
        `/rooms/availability?date=${FUTURE_DATE}&startTime=10:00&endTime=11:00`,
      )
      expect(availability.ok()).toBeTruthy()
      const rooms = (await availability.json()) as Array<{
        code: string
        status: string
        occupants?: Array<{ subjectName: string; sectionLabel: string; teacherName: string; startTime: string; endTime: string }>
      }>
      const occupied = rooms.find((room) => room.code === ROOM_CODE)
      if (first.status() === 201) {
        expect(occupied?.status).toBe('occupied')
        expect(occupied?.occupants?.[0]).toMatchObject({
          subjectName: 'Software Engineering',
          sectionLabel: expect.stringContaining('BSIT'),
          teacherName: expect.stringContaining('Dela Cruz'),
          startTime: '09:00',
          endTime: '10:30',
        })
      }

      // An overlapping class is rejected with the typed conflict…
      const second = await teacher.request.post('/sessions', {
        data: {
          sectionId: 'sec-001',
          subjectName: 'Software Engineering',
          date: FUTURE_DATE,
          startTime: '10:00',
          endTime: '11:00',
          room: ROOM_CODE,
          mode: 'in_person',
          geofence: GEOFENCE,
        },
      })
      expect(second.status()).toBe(409)
      const conflict = await second.json()
      expect(conflict.code).toBe('room_conflict')
      expect(conflict.conflicts[0]).toMatchObject({ roomCode: ROOM_CODE, sectionLabel: expect.any(String) })

      // …and passes once the overlap is explicitly acknowledged.
      const acknowledged = await teacher.request.post('/sessions', {
        data: {
          sectionId: 'sec-001',
          subjectName: 'Software Engineering',
          date: FUTURE_DATE,
          startTime: '10:00',
          endTime: '11:00',
          room: ROOM_CODE,
          mode: 'in_person',
          geofence: GEOFENCE,
          allowRoomOverlap: true,
        },
      })
      expect([201, 409]).toContain(acknowledged.status()) // 409 only on reruns (same slot already exists)
      if (acknowledged.status() === 201) {
        const body = await acknowledged.json()
        expect(body.room).toBe(ROOM_CODE)
        expect(body.roomId).toBe(roomId)
      }
    } finally {
      await apiLogout(teacher.request).catch(() => undefined)
      await apiLogout(admin.request).catch(() => undefined)
      await teacher.close()
      await admin.close()
    }
  })

  test('the same subject serves two teachers with isolated sections', async ({ browser }) => {
    const teacherB = await facultyApi(browser, FACULTY_B_EMAIL)
    try {
      const catalog = await teacherB.request.get('/subjects/catalog')
      expect(catalog.ok()).toBeTruthy()
      const catalogSubjects = (await catalog.json()) as Array<{ id: string; code: string }>
      expect(catalogSubjects.map((subject) => subject.id)).toContain('subj-001')
      // The catalog carries no section data.
      expect(catalogSubjects.find((subject) => subject.id === 'subj-001')).not.toHaveProperty('sections')

      const uniqueLabel = `E2E-ISO-${Date.now() % 100000}`
      const created = await teacherB.request.post('/sections', {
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
      const mine = await teacherB.request.get('/subjects')
      const mineBody = (await mine.json()) as Array<{ id: string }>
      expect(mineBody.map((subject) => subject.id)).toContain('subj-001')

      // …and only their own sections inside it.
      const detail = await teacherB.request.get('/subjects/subj-001')
      expect(detail.ok()).toBeTruthy()
      const detailBody = await detail.json()
      const ownLabels = detailBody.sections.map((s: { section: string }) => s.section)
      expect(ownLabels).toContain(uniqueLabel)
      expect(ownLabels).not.toContain('A')

      // Teacher A's view of the same subject never contains teacher B's section.
      const teacherA = await facultyApi(browser)
      try {
        const theirs = await teacherA.request.get('/subjects/subj-001')
        const theirsBody = await theirs.json()
        const labels = theirsBody.sections.map((s: { section: string }) => s.section)
        expect(labels).toContain('A')
        expect(labels).not.toContain(uniqueLabel)
      } finally {
        await apiLogout(teacherA.request).catch(() => undefined)
        await teacherA.close()
      }

      // Cleanup the adopted section (no session history → deletable).
      const removed = await teacherB.request.delete(`/sections/${section.id}`)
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
