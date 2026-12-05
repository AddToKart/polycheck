import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Session } from '@polycheck/shared'

const apiMock = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getSession: vi.fn(),
  getSettings: vi.fn(),
  getAttendanceRecords: vi.fn(),
  getProofsOfClass: vi.fn(),
  getSection: vi.fn(),
  getSectionStudents: vi.fn(),
  generateQrCode: vi.fn(),
  endSession: vi.fn(),
  updateAttendanceStatus: vi.fn(),
  addAttendanceRecord: vi.fn(),
  deleteProofOfClass: vi.fn(),
  getStudent: vi.fn(),
  logout: vi.fn(),
}))
const downloadSessionAttendanceMock = vi.hoisted(() => vi.fn())
const routerMock = vi.hoisted(() => ({ push: vi.fn(), back: vi.fn(), replace: vi.fn() }))
const qrMock = vi.hoisted(() => vi.fn())
const subscribeMock = vi.hoisted(() => vi.fn(() => vi.fn()))
const addNotificationMock = vi.hoisted(() => vi.fn())

vi.mock('@/lib/api-client', () => ({
  api: apiMock,
  // Match the real class shape used by the cockpit's override branch.
  ApiHttpError: class HttpApiError extends Error {
    constructor(
      message: string,
      readonly status = 0,
      readonly code?: string,
      readonly remainingMinutes?: number,
      readonly distanceMeters?: number,
      readonly allowedDistanceMeters?: number,
      readonly canRequestOverride?: boolean,
    ) {
      super(message)
    }
  },
}))
vi.mock('next/navigation', () => ({
  useParams: () => ({ id: 'session-1' }),
  useRouter: () => routerMock,
}))
vi.mock('@/components/layout/sidebar', () => ({ Sidebar: () => <aside aria-label="Sidebar" /> }))
vi.mock('@/components/CampusMap', () => ({ default: () => <div>Campus map</div> }))
vi.mock('@/lib/notifications', () => ({ useNotifications: () => ({ addNotification: addNotificationMock }) }))
vi.mock('@/lib/realtime', () => ({ subscribeToSession: subscribeMock }))
vi.mock('@/lib/download', () => ({ downloadSessionAttendance: downloadSessionAttendanceMock }))
vi.mock('qrcode', () => ({ default: { toDataURL: qrMock } }))
// WEB-03: the countdown reads the `/health`-corrected clock. The harness pins
// the device/corrected pair so a fake-timer run is deterministic.
const trustedNowMock = vi.hoisted(() => ({ nowMs: 0, offsetMs: null as number | null }))
vi.mock('@/lib/hooks/use-trusted-now', () => ({ useTrustedNow: () => trustedNowMock }))

import SessionDetailPage from './page'

const teacher = {
  id: 'teacher-1',
  fullName: 'Prof. Test',
  role: 'teacher' as const,
  isActive: true,
  createdAt: '2026-08-01T00:00:00.000Z',
  updatedAt: '2026-08-01T00:00:00.000Z',
}

const session: Session = {
  id: 'session-1',
  sectionId: 'section-1',
  subjectName: 'Software Engineering',
  mode: 'in_person',
  // Far in the future so the fixture stays "scheduled" no matter when the
  // suite runs (a past-dated inactive session is completed and hides the QR).
  date: '2099-08-06',
  startTime: '08:00',
  endTime: '10:00',
  qrValidityMinutes: 10,
  gracePeriodMinutes: 15,
  geofence: { latitude: 14.8697, longitude: 120.9991, radiusMeters: 40 },
  isActive: false,
  qrToken: 'stable-token',
  teacherId: teacher.id,
  createdAt: '2026-08-01T00:00:00.000Z',
}

describe('faculty session cockpit', () => {
  beforeEach(() => {
    Object.values(apiMock).forEach((mock) => mock.mockReset())
    vi.clearAllMocks()
    apiMock.getCurrentUser.mockReturnValue(teacher)
    apiMock.getSettings.mockResolvedValue([])
    apiMock.getSession.mockResolvedValue(session)
    apiMock.getAttendanceRecords.mockResolvedValue([])
    apiMock.getProofsOfClass.mockResolvedValue([])
    apiMock.getSection.mockResolvedValue({ id: 'section-1', teacherId: teacher.id })
    apiMock.getSectionStudents.mockResolvedValue([])
    apiMock.generateQrCode.mockResolvedValue({ ...session, isActive: true })
    apiMock.endSession.mockResolvedValue({ ...session, isActive: false, endedAt: '2026-08-06T10:00:00.000Z' })
    apiMock.updateAttendanceStatus.mockResolvedValue({ id: 'rec-1', status: 'present' })
    apiMock.addAttendanceRecord.mockResolvedValue({ id: 'rec-1', status: 'present' })
    apiMock.getStudent.mockResolvedValue(null)
    apiMock.deleteProofOfClass.mockResolvedValue(true)
    qrMock.mockResolvedValue('data:image/png;base64,qr')
    routerMock.push.mockReset()
    subscribeMock.mockClear()
    trustedNowMock.nowMs = Date.parse('2026-08-06T08:00:00.000Z')
    trustedNowMock.offsetMs = null
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('loads independent cockpit data in parallel without a duplicate session request', async () => {
    render(<SessionDetailPage />)

    expect(apiMock.getSession).toHaveBeenCalledTimes(1)
    expect(apiMock.getAttendanceRecords).toHaveBeenCalledTimes(1)
    expect(apiMock.getProofsOfClass).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('heading', { name: 'Software Engineering' })).toBeInTheDocument()
    expect(apiMock.getSection).toHaveBeenCalledWith('section-1')
    expect(apiMock.getSectionStudents).toHaveBeenCalledWith('section-1')
  })

  it('shows initialization failure and successfully retries', async () => {
    apiMock.getSession.mockRejectedValueOnce(new Error('Backend unavailable'))

    render(<SessionDetailPage />)

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('The session cockpit couldn’t load')
    expect(alert).toHaveTextContent('Backend unavailable')

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('heading', { name: 'Software Engineering' })).toBeInTheDocument()
    expect(apiMock.getSession).toHaveBeenCalledTimes(2)
  })

  it('keeps stale data visible, reports refresh failure, and does not regenerate an unchanged QR', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-06T08:00:00.000Z'))
    render(<SessionDetailPage />)

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(screen.getByRole('heading', { name: 'Software Engineering' })).toBeInTheDocument()
    expect(qrMock).toHaveBeenCalledTimes(1)

    await act(async () => { vi.advanceTimersByTime(5_000) })
    expect(screen.getAllByText('Updated 5s ago').length).toBeGreaterThan(0)

    apiMock.getSession.mockRejectedValueOnce(new Error('Refresh timed out'))
    fireEvent.click(screen.getByRole('button', { name: 'Refresh session data' }))
    await act(async () => { await Promise.resolve() })

    expect(screen.getByRole('alert')).toHaveTextContent('Refresh timed out')
    expect(screen.getByRole('heading', { name: 'Software Engineering' })).toBeInTheDocument()
    expect(qrMock).toHaveBeenCalledTimes(1)

    await act(async () => { vi.advanceTimersByTime(5_000) })
    expect(screen.getAllByText('Updated 10s ago').length).toBeGreaterThan(0)
  })

  it('does not start another poll while a refresh is still in flight', async () => {
    vi.useFakeTimers()
    apiMock.getSession.mockResolvedValue({ ...session, isActive: true })
    render(<SessionDetailPage />)

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(screen.getByRole('heading', { name: 'Software Engineering' })).toBeInTheDocument()

    let resolveRefresh: (value: Session) => void = () => undefined
    apiMock.getSession.mockReturnValueOnce(new Promise((resolve) => { resolveRefresh = resolve }))
    await act(async () => { vi.advanceTimersByTime(10_000) })
    expect(apiMock.getSession).toHaveBeenCalledTimes(2)

    await act(async () => { vi.advanceTimersByTime(10_000) })
    expect(apiMock.getSession).toHaveBeenCalledTimes(2)

    await act(async () => {
      resolveRefresh({ ...session, isActive: true })
      await Promise.resolve()
    })
    expect(screen.queryByText('Session data could not be refreshed.')).not.toBeInTheDocument()
  })

  it('does not let a pre-generation refresh overwrite the authoritative activation response', async () => {
    const inactiveSession = { ...session, qrToken: undefined }
    apiMock.getSession.mockResolvedValueOnce(inactiveSession)
    apiMock.generateQrCode.mockResolvedValue({ ...inactiveSession, isActive: true, qrToken: 'authoritative-token' })
    render(<SessionDetailPage />)
    expect(await screen.findByRole('heading', { name: 'Software Engineering' })).toBeInTheDocument()

    let resolveStaleRead: (value: Session) => void = () => undefined
    let resolveTrailingRead: (value: Session) => void = () => undefined
    apiMock.getSession
      .mockReturnValueOnce(new Promise((resolve) => { resolveStaleRead = resolve }))
      .mockReturnValueOnce(new Promise((resolve) => { resolveTrailingRead = resolve }))

    fireEvent.click(screen.getByRole('button', { name: 'Refresh session data' }))
    fireEvent.click(screen.getByRole('button', { name: /Start class & generate QR/i }))
    fireEvent.click(await screen.findByRole('button', { name: /^Start class$/ }))

    expect(await screen.findByText('Active')).toBeInTheDocument()
    await act(async () => {
      resolveStaleRead(inactiveSession)
      await Promise.resolve()
    })

    expect(screen.getByText('Active')).toBeInTheDocument()
    expect(apiMock.getSession).toHaveBeenCalledTimes(3)

    await act(async () => {
      resolveTrailingRead({ ...inactiveSession, isActive: true, qrToken: 'authoritative-token' })
      await Promise.resolve()
    })
  })

  describe('letting students type or upload the code', () => {
    const open = async () => {
      const inactiveSession = { ...session, qrToken: undefined }
      apiMock.getSession.mockResolvedValueOnce(inactiveSession)
      apiMock.generateQrCode.mockResolvedValue({ ...inactiveSession, isActive: true, qrToken: 'token' })
      render(<SessionDetailPage />)
      await screen.findByRole('heading', { name: 'Software Engineering' })
      fireEvent.click(screen.getByRole('button', { name: /Start class & generate QR/i }))
    }

    it('is off unless the professor turns it on', async () => {
      await open()
      expect(await screen.findByRole('switch', { name: /Let students type or upload the code/i })).not.toBeChecked()
      fireEvent.click(await screen.findByRole('button', { name: /^Start class$/ }))
      await waitFor(() => expect(apiMock.generateQrCode).toHaveBeenCalled())
      expect(apiMock.generateQrCode.mock.calls[0][4]).toEqual({ allowCodeEntry: false })
    })

    it('signs the choice into the QR when the professor turns it on', async () => {
      await open()
      fireEvent.click(await screen.findByRole('switch', { name: /Let students type or upload the code/i }))
      fireEvent.click(await screen.findByRole('button', { name: /^Start class$/ }))
      await waitFor(() => expect(apiMock.generateQrCode).toHaveBeenCalled())
      expect(apiMock.generateQrCode.mock.calls[0][4]).toEqual({ allowCodeEntry: true })
    })

    it('is hidden, and never sent, when the school switched it off', async () => {
      apiMock.getSettings.mockResolvedValue([{ key: 'allow_code_entry', value: 'false', updatedAt: '' }])
      await open()
      await waitFor(() => expect(apiMock.getSettings).toHaveBeenCalled())
      await screen.findByRole('button', { name: /^Start class$/ })
      expect(screen.queryByRole('switch', { name: /Let students type or upload the code/i })).not.toBeInTheDocument()
    })
  })

  it('does not let a pre-end refresh reactivate an authoritatively ended session', async () => {
    apiMock.getSession.mockResolvedValueOnce({ ...session, isActive: true })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<SessionDetailPage />)
    expect(await screen.findByText('Active')).toBeInTheDocument()

    let resolveStaleRead: (value: Session) => void = () => undefined
    let resolveTrailingRead: (value: Session) => void = () => undefined
    apiMock.getSession
      .mockReturnValueOnce(new Promise((resolve) => { resolveStaleRead = resolve }))
      .mockReturnValueOnce(new Promise((resolve) => { resolveTrailingRead = resolve }))

    fireEvent.click(screen.getByRole('button', { name: 'Refresh session data' }))
    fireEvent.click(screen.getByRole('button', { name: /End Session/i }))
    expect(await screen.findByText('Completed')).toBeInTheDocument()

    await act(async () => {
      resolveStaleRead({ ...session, isActive: true })
      await Promise.resolve()
    })

    expect(screen.getByText('Completed')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /End Session/i })).not.toBeInTheDocument()

    await act(async () => {
      resolveTrailingRead({ ...session, isActive: false, endedAt: '2026-08-06T10:00:00.000Z' })
      await Promise.resolve()
    })
  })

  it('reconciles an activation applied by the server when its response is lost', async () => {
    const inactiveSession = { ...session, isActive: false, qrToken: undefined }
    const serverActivated = { ...inactiveSession, isActive: true, qrToken: 'server-token' }
    apiMock.getSession.mockResolvedValueOnce(inactiveSession)
    apiMock.generateQrCode.mockRejectedValueOnce(new Error('Request timed out'))

    render(<SessionDetailPage />)
    expect(await screen.findByRole('heading', { name: 'Software Engineering' })).toBeInTheDocument()
    apiMock.getSession.mockResolvedValue(serverActivated)

    fireEvent.click(screen.getByRole('button', { name: /Start class & generate QR/i }))
    fireEvent.click(await screen.findByRole('button', { name: /^Start class$/ }))

    expect(await screen.findByText('Active')).toBeInTheDocument()
    expect(apiMock.getSession).toHaveBeenCalledTimes(2)
    expect(addNotificationMock).toHaveBeenCalledWith('error', 'QR Generation Failed', 'Request timed out')
  })

  it('reconciles a server-ended session when the end response is lost', async () => {
    const activeSession = { ...session, isActive: true }
    const serverEnded = { ...activeSession, isActive: false, endedAt: '2026-08-06T10:00:00.000Z' }
    apiMock.getSession.mockResolvedValueOnce(activeSession)
    apiMock.endSession.mockRejectedValueOnce(new Error('Network unavailable'))
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(<SessionDetailPage />)
    expect(await screen.findByText('Active')).toBeInTheDocument()
    apiMock.getSession.mockResolvedValue(serverEnded)

    fireEvent.click(screen.getByRole('button', { name: /End Session/i }))

    expect(await screen.findByText('Completed')).toBeInTheDocument()
    expect(apiMock.getSession).toHaveBeenCalledTimes(2)
    expect(addNotificationMock).toHaveBeenCalledWith('error', 'Could Not End Session', 'Network unavailable')
  })

  it('opens student detail modal on roster row click without instantly overwriting status and allows setting status', async () => {
    const student = {
      id: 'student-1',
      fullName: 'Alexandra Marie Reyes',
      studentId: '2024-00001-MN-0',
      role: 'student' as const,
      isActive: true,
      createdAt: '2026-08-01T00:00:00.000Z',
      updatedAt: '2026-08-01T00:00:00.000Z',
      program: 'BSIT',
      yearLevel: 3,
    }
    apiMock.getSectionStudents.mockResolvedValue([student])
    apiMock.getAttendanceRecords.mockResolvedValue([])

    render(<SessionDetailPage />)

    // Wait for student roster to render
    expect(await screen.findByText('Alexandra Marie Reyes')).toBeInTheDocument()
    expect(screen.getByText('2024-00001-MN-0')).toBeInTheDocument()

    // Clicking the student row should NOT call updateAttendanceStatus or addAttendanceRecord
    fireEvent.click(screen.getByText('Alexandra Marie Reyes'))

    expect(apiMock.updateAttendanceStatus).not.toHaveBeenCalled()
    expect(apiMock.addAttendanceRecord).not.toHaveBeenCalled()

    // It should open the profile & attendance control modal
    expect(await screen.findByText('Student Profile & Session Attendance Control')).toBeInTheDocument()
    expect(screen.getByText('Current Session Status')).toBeInTheDocument()
    expect(screen.getByText('Administrative Controls')).toBeInTheDocument()
    expect(screen.getByText('Click card to flip')).toBeInTheDocument()

    // Pressing a status only asks: nothing is saved yet, and cancelling saves nothing
    const presentButton = screen.getByRole('button', { name: /^present$/i })
    fireEvent.click(presentButton)
    const confirmation = await screen.findByRole('alertdialog')
    expect(confirmation).toHaveTextContent('Pending will change to Present')
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Cancel' }))
    expect(apiMock.addAttendanceRecord).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: /^present$/i }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Confirm change' }))

    await waitFor(() => expect(apiMock.addAttendanceRecord).toHaveBeenCalled())
    expect(apiMock.addAttendanceRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        studentId: 'student-1',
        sessionId: 'session-1',
        status: 'present',
        manuallySet: true,
      }),
    )
  })

  // ── WEB-03: the QR countdown uses the `/health`-corrected clock ──────────

  it('shows the remaining window from the corrected clock, not the device clock', async () => {
    // Device clock reads 4 h ahead; a token that expires 2 min (server time)
    // from now must still show a live countdown, not "Grace ended".
    const deviceNow = Date.parse('2026-08-06T12:00:00.000Z')
    const offsetMs = -4 * 60 * 60_000
    trustedNowMock.nowMs = deviceNow
    trustedNowMock.offsetMs = offsetMs
    const serverNow = deviceNow + offsetMs
    apiMock.getSession.mockResolvedValue({
      ...session,
      isActive: true,
      qrGeneratedAt: new Date(serverNow - 60_000).toISOString(),
      qrTokenExpiresAt: new Date(serverNow + 2 * 60_000).toISOString(),
    })

    render(<SessionDetailPage />)

    expect(await screen.findByText(/Expires in: 02:00/)).toBeInTheDocument()
    expect(screen.queryByText(/Grace ended/)).not.toBeInTheDocument()
  })

  it('reports the grace window once the corrected clock passes expiry', async () => {
    const deviceNow = Date.parse('2026-08-06T04:00:00.000Z')
    const offsetMs = 4 * 60 * 60_000
    trustedNowMock.nowMs = deviceNow
    trustedNowMock.offsetMs = offsetMs
    const serverNow = deviceNow + offsetMs
    apiMock.getSession.mockResolvedValue({
      ...session,
      isActive: true,
      qrGeneratedAt: new Date(serverNow - 12 * 60_000).toISOString(),
      qrTokenExpiresAt: new Date(serverNow - 2 * 60_000).toISOString(),
    })

    render(<SessionDetailPage />)

    expect(await screen.findByText(/Grace: 13:/)).toBeInTheDocument()
  })

  // ── Completed sessions: no QR, no activation — final record exports ──────

  it('hides QR generation for a completed session and exports its final record', async () => {
    apiMock.getSession.mockResolvedValue({
      ...session,
      date: '2026-08-06',
      isActive: false,
      endedAt: '2026-08-06T10:00:00.000Z',
    })
    downloadSessionAttendanceMock.mockResolvedValue(undefined)

    render(<SessionDetailPage />)

    expect(await screen.findByText('Session completed')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Start class & generate QR/i })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Export PDF' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }))

    await waitFor(() =>
      expect(downloadSessionAttendanceMock).toHaveBeenCalledWith('session-1', 'Software Engineering-2026-08-06', 'csv'),
    )
    await waitFor(() =>
      expect(addNotificationMock).toHaveBeenCalledWith('success', 'Attendance exported', 'The CSV file has been saved.'),
    )

    fireEvent.click(screen.getByRole('button', { name: 'Export PDF' }))
    await waitFor(() =>
      expect(downloadSessionAttendanceMock).toHaveBeenCalledWith('session-1', 'Software Engineering-2026-08-06', 'pdf'),
    )
  })

  it('says attendance is recorded once the correction window has passed', async () => {
    apiMock.getSession.mockResolvedValue({ ...session, date: '2026-08-06', isActive: false, endedAt: '2026-08-06T10:00:00.000Z' })
    apiMock.getSettings.mockResolvedValue([{ key: 'attendance_edit_window_hours', value: '2', updatedAt: '' }])

    render(<SessionDetailPage />)

    expect(await screen.findByTestId('attendance-edit-state')).toHaveTextContent(/Attendance is recorded/)
  })

  it('says until when marks can be corrected while the window is open', async () => {
    apiMock.getSession.mockResolvedValue({ ...session, isActive: false, endedAt: new Date().toISOString() })
    apiMock.getSettings.mockResolvedValue([{ key: 'attendance_edit_window_hours', value: '24', updatedAt: '' }])

    render(<SessionDetailPage />)

    expect(await screen.findByTestId('attendance-edit-state')).toHaveTextContent(/still correct marks until/)
  })

  it('keeps the export surface from double-firing while a download is pending', async () => {
    apiMock.getSession.mockResolvedValue({
      ...session,
      date: '2026-08-06',
      isActive: false,
      endedAt: '2026-08-06T10:00:00.000Z',
    })
    let resolveExport: () => void = () => undefined
    downloadSessionAttendanceMock.mockReturnValue(new Promise<void>((resolve) => { resolveExport = resolve }))

    render(<SessionDetailPage />)
    const csvButton = await screen.findByRole('button', { name: 'Export CSV' })
    fireEvent.click(csvButton)
    fireEvent.click(csvButton)

    expect(downloadSessionAttendanceMock).toHaveBeenCalledTimes(1)

    await act(async () => {
      resolveExport()
      await Promise.resolve()
    })
  })

  // ── WEB-07: proof deletion is confirmed, deduped, and surfaces failures ──

  const proof = {
    id: 'proof-1',
    sectionId: 'section-1',
    sessionId: 'session-1',
    uploadedBy: 'student-1',
    uploadedByStudentName: 'Alexandra Marie Reyes',
    photoData: 'data:image/png;base64,proof',
    uploadedAt: '2026-08-06T08:30:00.000Z',
  }

  it('deletes a proof only after the destructive confirmation', async () => {
    apiMock.getProofsOfClass.mockResolvedValue([proof])
    apiMock.deleteProofOfClass = vi.fn().mockResolvedValue(true)
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)

    render(<SessionDetailPage />)
    fireEvent.click(await screen.findByRole('button', { name: /^Delete$/ }))

    expect(confirmSpy).toHaveBeenCalledWith(
      expect.stringContaining('Delete the proof-of-class photo from Alexandra Marie Reyes'),
    )
    expect(apiMock.deleteProofOfClass).not.toHaveBeenCalled()
  })

  it('deletes a proof once on a double click and refreshes the list', async () => {
    apiMock.getProofsOfClass.mockResolvedValue([proof])
    const gate = Promise.withResolvers<boolean>()
    const deleteMock = vi.fn(() => gate.promise)
    apiMock.deleteProofOfClass = deleteMock
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(<SessionDetailPage />)
    const deleteButton = await screen.findByRole('button', { name: /^Delete$/ })
    fireEvent.click(deleteButton)
    fireEvent.click(deleteButton)

    expect(deleteMock).toHaveBeenCalledTimes(1)
    expect(deleteMock).toHaveBeenCalledWith('proof-1')

    await act(async () => {
      gate.resolve(true)
      await Promise.resolve()
    })
    // The list is refetched from the server after the delete resolves.
    expect(apiMock.getProofsOfClass).toHaveBeenCalledTimes(2)
  })

  it('surfaces a proof-delete failure as a notification and keeps the photo', async () => {
    apiMock.getProofsOfClass.mockResolvedValue([proof])
    apiMock.deleteProofOfClass = vi.fn().mockRejectedValue(new Error('Proof storage unavailable'))
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    render(<SessionDetailPage />)
    fireEvent.click(await screen.findByRole('button', { name: /^Delete$/ }))

    // `useNotifications` is mocked to a spy in this harness, so assert the
    // exact emitted notification instead of rendered toast text.
    await waitFor(() =>
      expect(addNotificationMock).toHaveBeenCalledWith(
        'error',
        'Could not delete proof',
        'Proof storage unavailable',
      ),
    )
    // The failed delete must not drop the proof from the visible list.
    expect(screen.getByText('Alexandra Marie Reyes')).toBeInTheDocument()
    expect(apiMock.getProofsOfClass).toHaveBeenCalledTimes(1)
  })
})
