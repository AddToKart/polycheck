import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Section, Session, Student, Subject, User } from '@polycheck/shared'

const apiMock = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getSection: vi.fn(),
  getSectionStudents: vi.fn(),
  getSectionSessions: vi.fn(),
  getSectionRoles: vi.fn(),
  getSubject: vi.fn(),
  getSession: vi.fn(),
  getAttendanceRecords: vi.fn(),
  getProofsOfClass: vi.fn(),
  downloadAssistantFile: vi.fn(),
}))
const routerMock = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }))
const downloadSessionAttendanceMock = vi.hoisted(() => vi.fn())
const downloadSubjectAttendanceMock = vi.hoisted(() => vi.fn())

vi.mock('@/lib/api-client', () => ({ api: apiMock, isNetworkFailure: () => false }))
vi.mock('next/navigation', () => ({
  useRouter: () => routerMock,
  useParams: () => ({ id: 'target' }),
  usePathname: () => '/faculty/subjects',
}))
vi.mock('@/components/layout/sidebar', () => ({ Sidebar: () => <aside aria-label="Sidebar" /> }))
vi.mock('@/lib/notifications', () => ({ useNotifications: () => ({ addNotification: vi.fn() }) }))
vi.mock('@/lib/download', async (original) => ({
  ...(await original<typeof import('@/lib/download')>()),
  downloadSessionAttendance: downloadSessionAttendanceMock,
  downloadSubjectAttendance: downloadSubjectAttendanceMock,
}))
vi.mock('@/components/proofs/PhotoReportButton', () => ({ PhotoReportButton: () => <button type="button">Class photos</button> }))
vi.mock('@/components/proofs/ProofPhotoGrid', () => ({ ProofPhotoGrid: () => <div>Proof grid</div> }))
vi.mock('@/components/subjects/ArchiveSubjectButton', () => ({ ArchiveSubjectButton: () => <button type="button">Archive</button> }))
vi.mock('@/components/subjects/EditSubjectDialog', () => ({ EditSubjectDialog: () => null }))
vi.mock('@/components/subjects/ArchivedSubjectDialog', () => ({ ArchivedSubjectDialog: () => null }))

import { AdminSectionInspector } from './AdminSectionInspector'
import { AdminSessionInspector } from './AdminSessionInspector'
import { AdminSubjectInspector } from './AdminSubjectInspector'

const admin = {
  id: 'admin-1',
  fullName: 'System Administrator',
  role: 'super_admin',
  scope: 'institution',
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
} as unknown as User

const subject: Subject = {
  id: 'subj-1',
  name: 'Introduction to Computing',
  code: 'CS 101',
  description: 'Foundations of computing.',
  createdAt: '2026-08-01T00:00:00.000Z',
  updatedAt: '2026-08-01T00:00:00.000Z',
}

const section: Section = {
  id: 'sec-1',
  subjectId: 'subj-1',
  section: '4-1',
  course: 'BSIT',
  room: 'CS Lab 1',
  schedule: [{ day: 'Mon', startTime: '08:00', endTime: '11:00', room: 'CS Lab 1' }],
  semester: '2026-2027 1st',
  teacherId: 't-1',
  teacherName: 'Prof. Juan Dela Cruz',
  teacherEmail: 'juan@example.edu.ph',
  teacherDepartment: 'CCIS',
  enrollmentCode: 'ENROLL1',
  studentCount: 1,
  createdAt: '2026-08-01T00:00:00.000Z',
  updatedAt: '2026-08-01T00:00:00.000Z',
}

const rosterStudent = {
  id: 's-1',
  studentId: '2026-01234',
  fullName: 'Ana Reyes',
  role: 'student',
  program: 'BS Computer Science',
  yearLevel: 1,
  isActive: true,
  enrolledSectionIds: ['sec-1'],
  attendance: { present: 5, late: 1, absent: 0, disputed: 0 },
  createdAt: '2026-08-01T00:00:00.000Z',
  updatedAt: '2026-08-01T00:00:00.000Z',
} as unknown as Student

const pastSession: Session = {
  id: 'sess-1',
  sectionId: 'sec-1',
  subjectName: 'Introduction to Computing',
  date: '2026-01-10',
  startTime: '08:00',
  endTime: '11:00',
  mode: 'in_person',
  qrValidityMinutes: 10,
  gracePeriodMinutes: 15,
  isActive: false,
  endedAt: '2026-01-10T11:00:00.000Z',
  teacherId: 't-1',
  createdAt: '2026-08-01T00:00:00.000Z',
}

describe('AdminSectionInspector', () => {
  beforeEach(() => {
    Object.values(apiMock).forEach((mock) => mock.mockReset())
    apiMock.getSection.mockResolvedValue(section)
    apiMock.getSectionStudents.mockResolvedValue([rosterStudent])
    apiMock.getSectionSessions.mockResolvedValue([pastSession])
    apiMock.getSectionRoles.mockResolvedValue([])
    apiMock.getSubject.mockResolvedValue(subject)
    apiMock.downloadAssistantFile.mockResolvedValue(new Blob(['%PDF-fake']))
    URL.createObjectURL = vi.fn(() => 'blob:mock') as unknown as typeof URL.createObjectURL
    URL.revokeObjectURL = vi.fn()
  })
  afterEach(cleanup)

  it('describes who teaches the section and keeps classroom controls out', async () => {
    render(<AdminSectionInspector user={admin} sectionId="sec-1" />)

    expect(await screen.findByText('Prof. Juan Dela Cruz')).toBeInTheDocument()
    expect(screen.getByText('juan@example.edu.ph')).toBeInTheDocument()
    expect(screen.getByText('BS Computer Science')).toBeInTheDocument()
    expect(screen.getByText(/Bachelor of Science in Information Technology/)).toBeInTheDocument()
    // No faculty management affordances anywhere on the inspector.
    expect(screen.queryByText('Enroll Student')).not.toBeInTheDocument()
    expect(screen.queryByText('Import attendance')).not.toBeInTheDocument()
    expect(screen.queryByText('Create Session')).not.toBeInTheDocument()
  })

  it('extracts the master list through the authenticated docs path', async () => {
    render(<AdminSectionInspector user={admin} sectionId="sec-1" />)

    fireEvent.click(await screen.findByRole('button', { name: /Documents & reports/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Master list PDF' }))

    await waitFor(() =>
      expect(apiMock.downloadAssistantFile).toHaveBeenCalledWith('/docs/master-list/sec-1?format=pdf'),
    )
  })
})

describe('AdminSessionInspector', () => {
  beforeEach(() => {
    Object.values(apiMock).forEach((mock) => mock.mockReset())
    apiMock.getSession.mockResolvedValue(pastSession)
    apiMock.getSection.mockResolvedValue(section)
    apiMock.getSectionStudents.mockResolvedValue([rosterStudent])
    apiMock.getAttendanceRecords.mockResolvedValue([])
    apiMock.getProofsOfClass.mockResolvedValue([])
    downloadSessionAttendanceMock.mockReset()
    downloadSessionAttendanceMock.mockResolvedValue(undefined)
  })
  afterEach(cleanup)

  it('renders a read-only record with the final statuses and exports', async () => {
    render(<AdminSessionInspector user={admin} sessionId="sess-1" />)

    expect(await screen.findByText('Ana Reyes')).toBeInTheDocument()
    expect(screen.getByText('pending')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Start class & generate QR/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /End Session/i })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }))
    await waitFor(() =>
      expect(downloadSessionAttendanceMock).toHaveBeenCalledWith('sess-1', 'Introduction to Computing-2026-01-10', 'csv'),
    )
  })
})

describe('AdminSubjectInspector', () => {
  beforeEach(() => {
    Object.values(apiMock).forEach((mock) => mock.mockReset())
    downloadSubjectAttendanceMock.mockReset()
    downloadSubjectAttendanceMock.mockResolvedValue(undefined)
  })
  afterEach(cleanup)

  it('describes the catalog entry and its sections', () => {
    render(
      <AdminSubjectInspector
        user={admin}
        subject={subject}
        sections={[section]}
        onLogout={() => undefined}
        onChanged={() => undefined}
      />,
    )

    expect(screen.getByText('Foundations of computing.')).toBeInTheDocument()
    expect(screen.getByText('Prof. Juan Dela Cruz')).toBeInTheDocument()
    expect(screen.getByText('juan@example.edu.ph')).toBeInTheDocument()
    expect(screen.getByText('Inspect section')).toBeInTheDocument()
    // Catalog management stays; classroom management does not exist here.
    expect(screen.getByRole('button', { name: 'Archive' })).toBeInTheDocument()
    expect(screen.queryByText('Add Section')).not.toBeInTheDocument()
  })
})
