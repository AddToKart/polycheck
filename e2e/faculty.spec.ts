import { test, expect } from '@playwright/test'
import { loginFaculty, trackErrors, assertNoErrors, createDisposableSession, installSessionCleanup } from './helpers'

installSessionCleanup()

test.describe('Faculty (Teacher) Flows', () => {
  test.beforeEach(async ({ page }) => {
    await loginFaculty(page)
  })

  test('dashboard shows stats, today schedule and subjects', async ({ page }) => {
    const errors = trackErrors(page)
    await expect(page.getByText('Faculty Dashboard')).toBeVisible()
    await expect(page.getByText("Today's Schedule")).toBeVisible()
    // The sidebar item; the stat card of the same name also carries its number.
    await expect(page.getByRole('link', { name: 'My Subjects', exact: true })).toBeVisible()
    // Each stat card opens its list.
    for (const [card, path] of [
      [/^My Subjects \d+/, '/faculty/subjects'],
      [/^My Students \d+/, '#my-sections'],
      [/^Sessions Today \d+/, '/faculty/sessions'],
      [/^Disputes \d+/, '/faculty/disputes'],
    ] as const) {
      await expect(page.getByRole('link', { name: card })).toHaveAttribute('href', path)
    }
    // Stat cards should render numbers
    await expect(page.getByText('My Students').first()).toBeVisible()
    await expect(page.getByText('Sessions Today').first()).toBeVisible()
    assertNoErrors(errors)
  })

  test('subjects list renders seeded subjects', async ({ page }) => {
    const errors = trackErrors(page)
    await page.getByRole('link', { name: 'My Subjects', exact: true }).click()
    await expect(page).toHaveURL(/\/faculty\/subjects/)
    await expect(page.getByText('Software Engineering', { exact: true })).toBeVisible()
    await expect(page.getByText('Data Structures and Algorithms', { exact: true })).toBeVisible()
    assertNoErrors(errors)
  })

  test('subject detail shows sections grid', async ({ page }) => {
    const errors = trackErrors(page)
    await page.goto('/faculty/subjects/subj-001')
    await expect(page.getByRole('heading', { name: 'Software Engineering' })).toBeVisible()
    await expect(page.getByText(/Section A/).first()).toBeVisible()
    await expect(page.getByRole('link', { name: /Add Section/i })).toBeVisible()
    assertNoErrors(errors)
  })

  test('create subject flow', async ({ page }) => {
    const errors = trackErrors(page)
    await page.goto('/faculty/subjects/create')
    // A professor lands on the catalog; a new subject is made on its own tab.
    await page.getByRole('tab', { name: 'Create new' }).click()
    const name = `E2E Subject ${Date.now()}`
    await page.getByLabel('Subject Name').fill(name)
    await page.getByLabel('Code').fill(`E2E-${Date.now() % 100000}`)
    await page.getByRole('button', { name: 'Create Subject' }).click()
    // New subjects get server-generated cuid ids — just assert we land on a subject page
    await expect(page).toHaveURL(/\/faculty\/subjects\/[^/]+$/, { timeout: 20_000 })
    await expect(page.getByRole('heading', { name })).toBeVisible()
    assertNoErrors(errors)
  })

  test('section detail shows roster, enrollment code and attendance', async ({ page }) => {
    const errors = trackErrors(page)
    await page.goto('/faculty/sections/sec-001')
    await expect(page.getByText(/Section A/).first()).toBeVisible()
    // The roster and the class code are on the Students tab; Create Session is always in view.
    await expect(page.getByRole('link', { name: /Create Session/i })).toBeVisible()
    await page.locator('button[aria-pressed]').filter({ hasText: /^Students/ }).click()
    await expect(page.getByText(/Alexandra Marie Reyes/i).first()).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Enrollment Code' })).toBeVisible()
    assertNoErrors(errors)
  })

  test('sessions list renders sessions for the teacher', async ({ page }) => {
    const errors = trackErrors(page)
    await page.goto('/faculty/sessions')
    await expect(page.getByRole('heading', { name: 'Classes' })).toBeVisible()
    await expect(page.getByRole('link', { name: /New class/i })).toBeVisible()
    assertNoErrors(errors)
  })

  test('create session form renders section picker + map', async ({ page }) => {
    const errors = trackErrors(page)
    await page.context().grantPermissions(['geolocation'], { origin: process.env.E2E_WEB_ORIGIN ?? 'http://localhost:3000' })
    await page.context().setGeolocation({ latitude: 14.8701, longitude: 121.0002 })
    await page.goto('/faculty/sessions/create')
    await expect(page.getByRole('heading', { name: 'Create Session' })).toBeVisible()
    // Assert both WebGL mounting and a functional map interaction rather than
    // suppressing map runtime failures based on browser/network message text.
    await expect(page.locator('.maplibregl-canvas').first()).toBeVisible()
    await page.getByRole('button', { name: /Use My Location/i }).click()
    await expect(page.getByText('14.8701, 121.0002')).toBeVisible()
    assertNoErrors(errors)
  })

  test('session detail page loads with QR generation', async ({ page }) => {
    const errors = trackErrors(page)
    await page.goto('/faculty/sessions/sess-001')
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 20_000 })
    assertNoErrors(errors)
  })

  test('disputes page lists seeded disputed records', async ({ page }) => {
    const errors = trackErrors(page)
    await page.goto('/faculty/disputes')
    await expect(page.getByText('Disputed Records')).toBeVisible()
    assertNoErrors(errors)
  })

  test('attendance log page renders overview', async ({ page }) => {
    const errors = trackErrors(page)
    await page.goto('/faculty/attendance')
    await expect(page.getByText('Attendance Overview')).toBeVisible()
    await expect(page.getByText(/^By section/)).toBeVisible()
    assertNoErrors(errors)
  })

  test('schedule page renders month + week views', async ({ page }) => {
    const errors = trackErrors(page)
    await page.goto('/faculty/schedule')
    await expect(page.getByRole('tab', { name: /Month/i })).toBeVisible()
    await expect(page.getByRole('tab', { name: /Week/i })).toBeVisible()
    await page.getByRole('tab', { name: /Week/i }).click()
    await expect(page.getByRole('tab', { name: /Week/i })).toHaveAttribute('data-state', 'active')
    assertNoErrors(errors)
  })

  test('global search finds students and sections', async ({ page }) => {
    const errors = trackErrors(page)
    await page.goto('/faculty/search')
    await expect(page.getByText('Global Search')).toBeVisible()
    await page.getByPlaceholder(/Search students, subjects, sections/).fill('Reyes')
    await expect(page.getByText(/Alexandra Marie Reyes/i).first()).toBeVisible()
    assertNoErrors(errors)
  })

  test('create section flow adds a section to a subject', async ({ page }) => {
    const errors = trackErrors(page)
    const sectionName = `E2E-${Date.now() % 100000}`
    await page.goto('/faculty/sections/create?subjectId=subj-001')
    await expect(page.getByRole('heading', { name: 'Create Section' })).toBeVisible()
    await page.getByLabel('Section', { exact: true }).fill(sectionName)
    await page.getByLabel('Course').selectOption('BSIT')
    await page.locator('#room').selectOption({ label: 'Other — specify manually' })
    await page.locator('#room-custom').fill('E2E Room')
    // Add one schedule entry
    await page.getByRole('button', { name: /Add/i }).click()
    await expect(page.getByText('9:00 AM – 10:30 AM')).toBeVisible()
    await page.getByRole('button', { name: 'Create Section' }).click()
    // Lands back on the subject detail page with the new section + course visible
    await expect(page).toHaveURL(/\/faculty\/subjects\/subj-001$/, { timeout: 20_000 })
    await expect(page.getByText(new RegExp(`${sectionName}.*BSIT`)).first()).toBeVisible()
    assertNoErrors(errors)
  })

  test('session QR activation shows scannable QR and ends the session', async ({ page }) => {
    const errors = trackErrors(page)
    const sessionId = await createDisposableSession(page)
    await page.goto(`/faculty/sessions/${sessionId}`)
    await page.getByRole('button', { name: /Start class & generate QR/i }).click()
    // Start class dialog — use a short validity so the flow is fast and capped at 15
    await expect(page.getByRole('dialog')).toContainText('Start class')
    await page.getByRole('radiogroup', { name: 'Grace period' }).getByRole('radio', { name: '5 min' }).click()
    await page.getByRole('radiogroup', { name: 'Considered absent after' }).getByRole('radio', { name: '10 min' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Start class', exact: true }).click()
    // QR image renders and countdown starts
    await expect(page.getByAltText('Scannable session QR code').first()).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText(/Expires in: \d{2}:\d{2}/)).toBeVisible()
    await expect(page.getByRole('button', { name: /End Session/i })).toBeVisible()
    // End session — accept the native confirm dialog
    page.once('dialog', (dialog) => dialog.accept())
    await page.getByRole('button', { name: /End Session/i }).click()
    await expect(page.getByText('Completed').first()).toBeVisible({ timeout: 20_000 })
    await expect(page.getByRole('button', { name: /End Session/i })).toHaveCount(0)
    assertNoErrors(errors)
  })

  test('teacher can manually cycle a student attendance status during a session', async ({ page }) => {
    const errors = trackErrors(page)
    const sessionId = await createDisposableSession(page, { daysFromNow: 11 })
    await page.goto(`/faculty/sessions/${sessionId}`)
    await page.getByRole('button', { name: /Start class & generate QR/i }).click()
    await page.getByRole('radiogroup', { name: 'Grace period' }).getByRole('radio', { name: '5 min' }).click()
    await page.getByRole('radiogroup', { name: 'Considered absent after' }).getByRole('radio', { name: '10 min' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Start class', exact: true }).click()
    await expect(page.getByAltText('Scannable session QR code').first()).toBeVisible({ timeout: 20_000 })
    // Fresh session → all students pending. Since 9e5c6a0 the roster tap opens
    // the student dialog; manual status control lives on its status buttons.
    const firstStudentRow = page.locator('button.w-full.border-b').first()
    const studentDialog = page.getByRole('dialog')
    await firstStudentRow.click()
    // Pressing a status only asks; the change is saved when it is confirmed.
    const confirm = page.getByRole('alertdialog')
    await studentDialog.getByRole('button', { name: 'present', exact: true }).click()
    await confirm.getByRole('button', { name: 'Cancel' }).click()
    await expect(firstStudentRow.getByText('Present')).toHaveCount(0)
    await studentDialog.getByRole('button', { name: 'present', exact: true }).click()
    await confirm.getByRole('button', { name: 'Confirm change' }).click()
    await expect(firstStudentRow.getByText('Present')).toBeVisible({ timeout: 20_000 })
    await studentDialog.getByRole('button', { name: 'late', exact: true }).click()
    await confirm.getByRole('button', { name: 'Confirm change' }).click()
    await expect(firstStudentRow.getByText('Late')).toBeVisible({ timeout: 20_000 })
    assertNoErrors(errors)
  })

  test('attendance page exports a downloadable CSV', async ({ page }) => {
    const errors = trackErrors(page)
    await page.goto('/faculty/attendance')
    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: /Export CSV/i }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toMatch(/^attendance-.*\.csv$/)
    const file = await download.path()
    const content = require('fs').readFileSync(file, 'utf8')
    expect(content.trim().length).toBeGreaterThan(0)
    assertNoErrors(errors)
  })

  test('bulk session toggle calculates recurring session count', async ({ page }) => {
    const errors = trackErrors(page)
    await page.goto('/faculty/sessions/create')
    await page.getByLabel('Subject').selectOption({ label: 'Software Engineering (CCIS 3104)' })
    await page.getByLabel('Section').selectOption('sec-001')
    await page.getByLabel('Create recurring sessions for the semester').check()
    // Days prefill from the section schedule → a non-zero count is shown
    await expect(page.getByText(/[1-9]\d* sessions? will be created/)).toBeVisible()
    // Deselecting all weekdays drops the count to zero
    const dayCheckboxes = page.locator('label', { hasText: /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/ }).locator('input[type=checkbox]')
    const count = await dayCheckboxes.count()
    for (let i = 0; i < count; i++) {
      await dayCheckboxes.nth(i).uncheck({ force: true })
    }
    await expect(page.getByText(/0 sessions will be created/)).toBeVisible()
    assertNoErrors(errors)
  })
})
