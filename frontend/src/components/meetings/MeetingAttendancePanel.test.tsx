import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MeetingAttendanceReport, Session } from '@polycheck/shared'

const apiMock = vi.hoisted(() => ({
  getMeetingReports: vi.fn(),
  getMeetingConnections: vi.fn(),
  uploadMeetingReport: vi.fn(),
  fetchMeetingReport: vi.fn(),
  deleteMeetingReport: vi.fn(),
  connectMeetingAccount: vi.fn(),
}))
vi.mock('@/lib/api-client', () => ({ api: apiMock }))
vi.mock('@/lib/notifications', () => ({ useNotifications: () => ({ addNotification: vi.fn() }) }))

import { MeetingAttendancePanel } from './MeetingAttendancePanel'

const session = {
  id: 'sess-1',
  sectionId: 'sec-1',
  subjectName: 'Filipinolohiya',
  mode: 'online',
  date: '2026-12-04',
  startTime: '09:00',
  endTime: '10:30',
  meetingLink: 'https://teams.microsoft.com/l/meetup-join/abc',
} as Session

const report: MeetingAttendanceReport = {
  id: 'r1',
  sessionId: 'sess-1',
  provider: 'microsoft_teams',
  source: 'upload',
  fileName: 'teams.csv',
  meetingTitle: 'FILI 012',
  meetingStart: '2026-12-04T01:00:00.000Z',
  meetingEnd: '2026-12-04T02:30:00.000Z',
  participants: [
    {
      displayName: 'Ana Reyes',
      email: 'ana@x.edu',
      studentId: 'ana',
      studentName: 'Reyes, Ana',
      studentNumber: '2024-00001-SM-0',
      matchedBy: 'email',
      firstJoin: '2026-12-04T01:02:00.000Z',
      lastLeave: '2026-12-04T02:30:00.000Z',
      minutes: 80,
      joins: 2,
      intervals: [],
    },
    {
      displayName: 'Guest Visitor',
      email: null,
      studentId: null,
      studentName: null,
      studentNumber: null,
      matchedBy: 'none',
      firstJoin: '2026-12-04T01:10:00.000Z',
      lastLeave: '2026-12-04T01:20:00.000Z',
      minutes: 10,
      joins: 1,
      intervals: [],
    },
  ],
  notInMeeting: [{ studentId: 'ben', fullName: 'Santos, Ben', studentNumber: null }],
  createdAt: '2026-12-04T03:00:00.000Z',
  createdByName: 'Prof',
}

describe('meeting attendance panel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    apiMock.getMeetingReports.mockResolvedValue([])
    apiMock.getMeetingConnections.mockResolvedValue([
      { provider: 'microsoft_teams', available: true, connected: true, accountEmail: 'prof@x.edu', connectedAt: null },
      { provider: 'google_meet', available: false, connected: false, accountEmail: null, connectedAt: null },
    ])
  })
  afterEach(cleanup)

  it('uploads a Teams file and shows students, others and who never joined', async () => {
    apiMock.uploadMeetingReport.mockResolvedValue(report)
    render(<MeetingAttendancePanel session={session} students={[]} />)
    await screen.findByText(/No meeting report yet/)
    const file = new File([new TextEncoder().encode('Name\tFirst Join\nAna\t9:00 AM')], 'teams.csv', { type: 'text/csv' })
    fireEvent.change(screen.getByTestId('meeting-file-input'), { target: { files: [file] } })

    await waitFor(() => expect(apiMock.uploadMeetingReport).toHaveBeenCalledWith('sess-1', { fileName: 'teams.csv', content: 'Name\tFirst Join\nAna\t9:00 AM' }))
    expect(await screen.findByText('Reyes, Ana')).toBeInTheDocument()
    expect(screen.getByText('as “Ana Reyes”')).toBeInTheDocument()
    expect(screen.getByLabelText('Others in the meeting')).toHaveTextContent('Guest Visitor')
    expect(screen.getByLabelText('Enrolled students not found in the meeting')).toHaveTextContent('Santos, Ben')
  })

  it('reads the meeting through the connected account when the link is a Teams link', async () => {
    apiMock.fetchMeetingReport.mockResolvedValue(report)
    render(<MeetingAttendancePanel session={session} students={[]} />)
    fireEvent.click(await screen.findByRole('button', { name: /Get from Microsoft Teams/ }))
    await waitFor(() => expect(apiMock.fetchMeetingReport).toHaveBeenCalledWith('sess-1'))
    expect(await screen.findByTestId('meeting-report')).toBeInTheDocument()
  })
})
