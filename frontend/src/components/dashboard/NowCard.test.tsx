import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { periodSentence } from '@/components/charts/DailyRateChart'
import { meterOf } from '@/components/list/ListParts'
import { initialsOf, RateMeter } from '@/components/visual/visual'
import { NowCard, pickSpotlight, type TodayClass } from './NowCard'

const meeting = (id: string, startTime: string, endTime: string, state: TodayClass['state']): TodayClass => ({
  id,
  title: id,
  detail: 'Section A',
  startTime,
  endTime,
  state,
  href: `/faculty/sessions/${id}`,
})

const at = (hours: number, minutes = 0) => hours * 60 + minutes

describe('the "right now" card', () => {
  afterEach(cleanup)

  it('puts a running class first and counts down its time', () => {
    const spot = pickSpotlight(
      [meeting('next', '13:00', '14:00', 'waiting'), meeting('now', '09:00', '10:00', 'running')],
      at(9, 15),
    )
    expect(spot).toMatchObject({ kind: 'running', progress: 25, note: '45 min left of class time' })
  })

  it('says so when attendance is still open after class time', () => {
    expect(pickSpotlight([meeting('late', '09:00', '10:00', 'running')], at(11))).toMatchObject({
      progress: 100,
      note: 'Class time is over and attendance is still open',
    })
  })

  it('skips a class whose time passed without starting', () => {
    const spot = pickSpotlight(
      [meeting('missed', '07:00', '08:00', 'waiting'), meeting('later', '13:30', '15:00', 'waiting')],
      at(12),
    )
    expect(spot).toMatchObject({ kind: 'next', note: 'Starts in 1 hr 30 min' })
    expect(spot.kind === 'next' && spot.item.id).toBe('later')
  })

  it('tells a finished day from a free one', () => {
    expect(pickSpotlight([meeting('done', '07:00', '08:00', 'done')], at(12)).kind).toBe('done')
    expect(pickSpotlight([], at(12)).kind).toBe('none')
  })

  it('shows what is already settled instead of a button', () => {
    render(
      <NowCard
        classes={[{ ...meeting('now', '00:00', '23:59', 'running'), settled: 'You are marked Present' }]}
        runningAction="Check in now"
        nextAction="See this subject"
        rest={{ href: '/student/schedule', label: 'See my schedule' }}
      />,
    )
    expect(screen.getByText('You are marked Present')).toBeInTheDocument()
    expect(screen.queryByText('Check in now')).not.toBeInTheDocument()
  })
})

describe('visual rules', () => {
  afterEach(cleanup)

  it('skips titles when making initials', () => {
    expect(initialsOf('Prof. Juan Miguel Dela Cruz')).toBe('JM')
    expect(initialsOf('  ')).toBe('?')
  })

  it('lets a percentage or a share draw its own bar', () => {
    expect(meterOf({ value: '67%' })).toBe(67)
    expect(meterOf({ value: '1/4' })).toBe(25)
    expect(meterOf({ value: '0/0' })).toBe(0)
    expect(meterOf({ value: 12 })).toBeNull()
    expect(meterOf({ value: '67%', meter: false })).toBeNull()
  })

  it('names a meter for screen readers only when given a label', () => {
    render(<RateMeter rate={40} target={75} label="40 percent, below 75" />)
    expect(screen.getByRole('img', { name: '40 percent, below 75' })).toBeInTheDocument()
  })

  it('sums a period up in one sentence', () => {
    expect(periodSentence([{ date: '2026-11-30', present: 0, late: 0, absent: 0 }])).toBe(
      'No attendance was recorded in these days.',
    )
    expect(
      periodSentence([
        { date: '2026-11-29', present: 3, late: 0, absent: 1 },
        { date: '2026-11-30', present: 0, late: 0, absent: 0 },
      ]),
    ).toBe('75% across 1 day with classes. Point at a day for its figures.')
  })
})
