import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { User } from '@polycheck/shared'
import { AppTourProvider, useAppTour } from './AppTourProvider'
import { readTourOutcome, writeTourOutcome } from './tour-storage'

const navigation = vi.hoisted(() => ({
  pathname: '/student/dashboard',
  push: vi.fn(),
}))

vi.mock('next/navigation', () => ({
  usePathname: () => navigation.pathname,
  useRouter: () => ({ push: navigation.push }),
}))

const student: User = {
  id: 'student-tour-1',
  fullName: 'Tour Student',
  role: 'student',
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

function ReplayButton() {
  const tour = useAppTour()
  return <button onClick={() => tour?.replay()}>Replay guided tour</button>
}

describe('AppTourProvider', () => {
  beforeEach(() => {
    localStorage.clear()
    window.history.replaceState(null, '', '/')
    navigation.pathname = '/student/dashboard'
    navigation.push.mockClear()
  })

  afterEach(cleanup)

  it('starts once for a new student and remembers Skip', async () => {
    render(
      <AppTourProvider user={student}>
        <p>Dashboard</p>
      </AppTourProvider>,
    )

    expect(await screen.findByText('Your attendance workspace')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Skip tour' }))

    await waitFor(() => {
      expect(screen.queryByText('Your attendance workspace')).not.toBeInTheDocument()
    })
    expect(readTourOutcome(localStorage, student.id, 'student')).toBe('skipped')

    cleanup()
    render(
      <AppTourProvider user={student}>
        <p>Dashboard again</p>
      </AppTourProvider>,
    )
    await new Promise((resolve) => window.setTimeout(resolve, 450))
    expect(screen.queryByText('Your attendance workspace')).not.toBeInTheDocument()
  })

  it('keeps a tall card, and so its buttons, on a small screen', async () => {
    const cardHeight = 340
    const size = { width: window.innerWidth, height: window.innerHeight }
    Object.assign(window, { innerWidth: 320, innerHeight: 640 })
    // The first card is short and the next one tall, so the card has to be measured again.
    const height = vi
      .spyOn(HTMLElement.prototype, 'offsetHeight', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return this.textContent?.includes('Check in with the class QR') ? cardHeight : 200
      })
    const scroll = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined)
    try {
      render(
        <AppTourProvider user={student}>
          <button
            data-tour="student-scan"
            ref={(element) => {
              if (element) {
                element.getBoundingClientRect = () => new DOMRect(25, 220, 270, 88)
              }
            }}
          >
            Scan
          </button>
        </AppTourProvider>,
      )
      await screen.findByText('Your attendance workspace')
      fireEvent.click(screen.getByRole('button', { name: 'Next' }))

      const card = await screen.findByRole('dialog', { name: 'Check in with the class QR' })
      await waitFor(() => expect(card.style.top).not.toBe('50%'))
      const top = Number.parseFloat(card.style.top)
      expect(top).toBeGreaterThanOrEqual(12)
      expect(top + cardHeight).toBeLessThanOrEqual(640 - 12)
      expect(scroll).toHaveBeenCalled()
    } finally {
      height.mockRestore()
      scroll.mockRestore()
      Object.assign(window, { innerWidth: size.width, innerHeight: size.height })
    }
  })

  it('does not start for a super admin', async () => {
    render(
      <AppTourProvider user={{ ...student, id: 'admin-1', role: 'super_admin' }}>
        <p>Admin console</p>
      </AppTourProvider>,
    )
    await new Promise((resolve) => window.setTimeout(resolve, 450))
    expect(screen.queryByText(/Your .* workspace/)).not.toBeInTheDocument()
  })

  it('replays from Profile after a route layout remount even when previously skipped', async () => {
    writeTourOutcome(localStorage, student.id, 'student', 'skipped')
    navigation.pathname = '/profile'
    render(<AppTourProvider user={student}><ReplayButton /></AppTourProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'Replay guided tour' }))
    expect(navigation.push).toHaveBeenCalledWith('/student/dashboard#guided-tour')

    cleanup()
    navigation.pathname = '/student/dashboard'
    window.history.replaceState(null, '', '/student/dashboard#guided-tour')
    render(<AppTourProvider user={student}><p>Dashboard</p></AppTourProvider>)
    expect(await screen.findByRole('dialog', { name: 'Your attendance workspace' })).toBeInTheDocument()
    expect(window.location.hash).toBe('')
  })
})
