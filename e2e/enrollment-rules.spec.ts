import { test, expect, type APIRequestContext } from '@playwright/test'
import {
  ADMIN_EMAIL,
  API_BASE,
  apiLoginFaculty,
  apiLoginStudent,
  apiLogout,
  installSessionCleanup,
  SEED_PASSWORD,
} from './helpers'

installSessionCleanup()

/**
 * Who may join a section. sec-001 and sec-002 are the same subject in the same term, both made for BSIT.
 * Disposable students, so no seeded account is changed.
 */
const ORIGIN = { origin: process.env.E2E_WEB_ORIGIN ?? 'http://localhost:3000' }

interface NewStudent {
  id: string
  studentId: string
  fullName: string
}

async function createStudent(admin: APIRequestContext, program: string, label: string): Promise<NewStudent> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const studentId = `2026-${Math.floor(10000 + Math.random() * 89999)}-MN-0`
    const fullName = `E2E ${label} ${studentId.slice(5, 10)}`
    const response = await admin.post(`${API_BASE}/users/students`, {
      headers: ORIGIN,
      data: { fullName, studentId, program, yearLevel: 2, password: SEED_PASSWORD },
    })
    if (response.ok()) return { id: ((await response.json()) as { id: string }).id, studentId, fullName }
    if (response.status() !== 409) throw new Error(`Could not create a student: ${await response.text()}`)
  }
  throw new Error('Could not find a free student number')
}

test.describe('Who may join a section', () => {
  test('another program needs the professor, and a subject is taken once a term', async ({ playwright }) => {
    const admin = await playwright.request.newContext()
    const teacher = await playwright.request.newContext()
    const student = await playwright.request.newContext()
    try {
      await apiLoginFaculty(admin, ADMIN_EMAIL)
      await apiLoginFaculty(teacher)
      const hospitality = await createStudent(admin, 'BSHM', 'Hospitality')
      const other = await createStudent(admin, 'BSHM', 'Own code')

      // The professor is told first, and nothing is written.
      const refused = await teacher.post(`${API_BASE}/sections/sec-001/enroll-student`, {
        headers: ORIGIN,
        data: { studentId: hospitality.id, studentName: hospitality.fullName },
        failOnStatusCode: false,
      })
      expect(refused.status()).toBe(409)
      const refusedBody = (await refused.json()) as { code?: string; message?: string }
      expect(refusedBody.code).toBe('student_program_mismatch')
      expect(refusedBody.message ?? '').toContain('this section is for BSIT students')

      // After the professor confirms, the student joins and the roster says so.
      const confirmed = await teacher.post(`${API_BASE}/sections/sec-001/enroll-student`, {
        headers: ORIGIN,
        data: { studentId: hospitality.id, studentName: hospitality.fullName, allowDifferentProgram: true },
      })
      expect(confirmed.ok(), await confirmed.text()).toBeTruthy()
      const roster = (await (await teacher.get(`${API_BASE}/sections/sec-001/students`)).json()) as Array<{
        id: string
        differentProgram?: boolean
        isRetake?: boolean
      }>
      const row = roster.find((entry) => entry.id === hospitality.id)
      expect(row?.differentProgram).toBe(true)
      expect(row?.isRetake).toBe(false)

      // The same subject this term, in the other section: refused even with the confirmation.
      const second = await teacher.post(`${API_BASE}/sections/sec-002/enroll-student`, {
        headers: ORIGIN,
        data: { studentId: hospitality.id, studentName: hospitality.fullName, allowDifferentProgram: true },
        failOnStatusCode: false,
      })
      expect(second.status()).toBe(409)
      expect(((await second.json()) as { code?: string }).code).toBe('student_already_in_subject')

      // A student cannot get around it with the class code.
      const section = (await (await teacher.get(`${API_BASE}/sections/sec-001`)).json()) as { enrollmentCode?: string }
      expect(section.enrollmentCode).toBeTruthy()
      await apiLoginStudent(student, other.studentId, { studentUserId: other.id, sectionId: 'sec-001' })
      const byCode = await student.post(`${API_BASE}/sections/enroll-by-code`, {
        headers: ORIGIN,
        data: { enrollmentCode: section.enrollmentCode },
        failOnStatusCode: false,
      })
      expect(byCode.status()).toBe(409)
      const byCodeBody = (await byCode.json()) as { code?: string; message?: string }
      expect(byCodeBody.code).toBe('student_program_mismatch')
      expect(byCodeBody.message ?? '').toContain('Ask your professor')
      expect((await apiLogout(student)).ok()).toBeTruthy()

      await teacher.delete(`${API_BASE}/sections/sec-001/students/${hospitality.id}`, { headers: ORIGIN })
    } finally {
      await apiLogout(admin).catch(() => undefined)
      await apiLogout(teacher).catch(() => undefined)
      await Promise.all([admin.dispose(), teacher.dispose(), student.dispose()])
    }
  })
})
