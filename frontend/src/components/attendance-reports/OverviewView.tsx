'use client'

import { ArrowRight } from 'lucide-react'
import type { ReportDay, ReportGroupRow, ReportOverview } from '@polycheck/shared'
import { Panel } from '@/components/layout/Panel'
import { DailyRateChart } from '@/components/charts/DailyRateChart'
import { sortGroups } from './GroupTable'
import { percent } from './parts'

/** More days than this are shown a week at a time, so each bar stays readable. */
const DAYS_BEFORE_WEEKS = 45
const SHOWN = 5

const MARKS = [
  { key: 'present', label: 'Present', bar: 'bg-golden' },
  { key: 'late', label: 'Late', bar: 'bg-maroon dark:bg-red-400' },
  { key: 'incomplete', label: 'Incomplete', bar: 'bg-amber-600' },
  { key: 'absent', label: 'Absent', bar: 'bg-maroon-dark dark:bg-red-700' },
  { key: 'excused', label: 'Excused', bar: 'bg-golden-dark' },
  { key: 'pending', label: 'Pending', bar: 'bg-zinc-400' },
  { key: 'disputed', label: 'Disputed', bar: 'bg-orange-600' },
] as const

const mondayOf = (date: string) => {
  const day = new Date(`${date}T00:00:00Z`)
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7))
  return day.toISOString().slice(0, 10)
}

export function byWeek(days: ReportDay[]): ReportDay[] {
  const weeks = new Map<string, ReportDay>()
  for (const day of days) {
    const date = mondayOf(day.date)
    const week = weeks.get(date)
    if (!week) {
      weeks.set(date, { ...day, date })
      continue
    }
    week.classesHeld += day.classesHeld
    for (const mark of MARKS) week[mark.key] += day[mark.key]
  }
  return [...weeks.values()]
}

const link = 'inline-flex items-center gap-1 text-xs font-semibold text-maroon underline-offset-2 hover:underline dark:text-golden'

function ShortList({ rows, empty }: { rows: ReportGroupRow[]; empty: string }) {
  if (rows.length === 0) return <p className="px-4 py-5 text-sm text-zinc-600 dark:text-zinc-400">{empty}</p>
  return (
    <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
      {rows.slice(0, SHOWN).map((row) => (
        <li key={row.key} className="flex items-center justify-between gap-3 px-4 py-2.5">
          <span className="min-w-0">
            <span className="block truncate text-sm font-bold">{row.label}</span>
            <span className="block truncate text-xs text-zinc-600 dark:text-zinc-400">{row.detail}</span>
          </span>
          <span className="shrink-0 font-heading text-lg font-bold">{row.classesHeld === 0 ? 'No class' : percent(row.attendanceRate)}</span>
        </li>
      ))}
    </ul>
  )
}

export function OverviewView({
  report,
  onSections,
  onStudentsBelow,
}: {
  report: ReportOverview
  onSections: (show: 'below' | 'no_class') => void
  onStudentsBelow: () => void
}) {
  const weekly = report.days.length > DAYS_BEFORE_WEEKS
  const days = weekly ? byWeek(report.days) : report.days
  const { totals, thresholdPercent } = report
  const below = sortGroups(report.bySection.filter((row) => row.belowRequired), 'lowest_rate')
  const idle = report.bySection.filter((row) => row.classesHeld === 0)
  const courses = sortGroups(report.byCourse, 'lowest_rate')

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-5">
        <Panel
          title={weekly ? 'Attendance rate by week' : 'Attendance rate by class day'}
          id="report-trend"
          description={`Present and late out of every counted mark. The required rate is ${thresholdPercent}%.`}
        >
          {days.length === 0 ? (
            <p className="py-10 text-center text-sm text-zinc-500">No class has been held for these filters.</p>
          ) : (
            <DailyRateChart days={days} label={weekly ? 'Attendance rate by week' : 'Attendance rate by class day'} />
          )}
        </Panel>

        <Panel title="By course" id="report-courses" flush>
          {courses.length === 0 ? (
            <p className="px-4 py-5 text-sm text-zinc-600 dark:text-zinc-400">No courses in this report.</p>
          ) : (
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {courses.map((course) => (
                <li key={course.key || course.label} className="grid grid-cols-[minmax(0,1fr)_3.75rem] items-center gap-x-4 gap-y-1 px-4 py-2.5 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_3.75rem]">
                  <span className="min-w-0">
                    <span className="block text-sm font-bold">{course.label}</span>
                    <span className="block text-xs text-zinc-600 dark:text-zinc-400">
                      {course.sections} {course.sections === 1 ? 'section' : 'sections'} · {course.classesHeld} {course.classesHeld === 1 ? 'class' : 'classes'}
                    </span>
                  </span>
                  <span aria-hidden="true" className="order-last col-span-2 h-2.5 bg-zinc-100 sm:order-none sm:col-span-1 dark:bg-zinc-800">
                    <span
                      className={`block h-full ${course.belowRequired ? 'bg-maroon-dark dark:bg-red-500' : 'bg-maroon dark:bg-golden'}`}
                      style={{ width: `${course.attendanceRate ?? 0}%` }}
                    />
                  </span>
                  <span className="text-right text-sm font-bold tabular-nums">{percent(course.attendanceRate)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="min-w-0 space-y-5">
        <Panel title="What was recorded" id="report-marks" description={`${totals.totalMarks} marks · ${totals.counted} counted in the rate`}>
          <ul className="space-y-2.5">
            {MARKS.map((mark) => {
              const value = totals[mark.key]
              const share = totals.totalMarks > 0 ? Math.round((value / totals.totalMarks) * 100) : 0
              return (
                <li key={mark.key} className="grid grid-cols-[5.5rem_minmax(0,1fr)_5.5rem] items-center gap-3 text-sm">
                  <span className="text-zinc-700 dark:text-zinc-300">{mark.label}</span>
                  <span aria-hidden="true" className="h-2.5 bg-zinc-100 dark:bg-zinc-800">
                    <span className={`block h-full ${mark.bar}`} style={{ width: `${share}%` }} />
                  </span>
                  <span className="text-right tabular-nums">
                    <b>{value}</b> <span className="text-xs text-zinc-500">{share}%</span>
                  </span>
                </li>
              )
            })}
          </ul>
          <p className="mt-3 text-xs text-zinc-600 dark:text-zinc-400">Excused, pending and disputed marks are left out of the rate.</p>
        </Panel>

        <Panel
          title={`Sections below ${thresholdPercent}%`}
          id="report-below"
          actions={
            below.length > 0 ? (
              <button type="button" className={link} onClick={() => onSections('below')}>
                See all {below.length} <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </button>
            ) : undefined
          }
          flush
        >
          <ShortList rows={below} empty="Every section with counted marks meets the required rate." />
        </Panel>

        <Panel
          title="Sections with no class held"
          id="report-idle"
          actions={
            idle.length > 0 ? (
              <button type="button" className={link} onClick={() => onSections('no_class')}>
                See all {idle.length} <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </button>
            ) : undefined
          }
          flush
        >
          <ShortList rows={idle} empty="Every section here has held at least one class." />
        </Panel>

        <Panel title="Students to follow up" id="report-students-below">
          <p className="text-sm">
            <span className="font-heading text-3xl font-bold">{totals.studentsBelowRequired}</span>{' '}
            of {totals.students} students are below {thresholdPercent}%.
          </p>
          {totals.studentsBelowRequired > 0 ? (
            <button type="button" className={`${link} mt-2`} onClick={onStudentsBelow}>
              See who they are <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          ) : null}
        </Panel>
      </div>
    </div>
  )
}
