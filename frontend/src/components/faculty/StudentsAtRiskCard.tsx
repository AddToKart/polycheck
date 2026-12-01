'use client'

import Link from 'next/link'
import { AlertTriangle, ChevronRight, RefreshCw, ShieldCheck } from 'lucide-react'
import type { AttendanceStandingStatus, Section, StudentAtRisk } from '@polycheck/shared'
import { formatSectionHeading } from '@polycheck/shared/utils'
import { Panel } from '@/components/layout/Panel'
import { Button } from '@/components/ui/button'
import { EmptyState, Monogram, RateMeter, RowsSkeleton } from '@/components/visual/visual'

const STANDING_STYLES: Record<
  AttendanceStandingStatus,
  { label: string; className: string }
> = {
  below_threshold: {
    label: 'Below threshold',
    className: 'bg-maroon-dark text-golden border border-golden',
  },
  at_risk: { label: 'At risk', className: 'bg-golden text-maroon-dark' },
  on_track: {
    label: 'On track',
    className: 'border border-zinc-300 text-zinc-500 dark:border-zinc-700 dark:text-zinc-400',
  },
  insufficient_data: {
    label: 'Not enough data',
    className: 'border border-zinc-300 text-zinc-400 dark:border-zinc-700 dark:text-zinc-500',
  },
}

function riskCaption(student: StudentAtRisk): string {
  if (student.status === 'below_threshold') {
    return `Below the ${student.thresholdPercent}% attendance threshold`
  }
  if (student.absencesBeforeBelowThreshold !== null) {
    const absences = student.absencesBeforeBelowThreshold
    if (absences === 0) return 'Next absence drops below threshold'
    return `${absences} absence${absences === 1 ? '' : 's'} until below threshold`
  }
  return 'Not enough counted sessions yet'
}

interface StudentsAtRiskCardProps {
  students: StudentAtRisk[]
  sections: Section[]
  sectionId: string
  loading: boolean
  error: string
  onSectionChange: (sectionId: string) => void
  onRetry: () => void
}

/** RISK2 — deterministic "students to check on" widget for the teacher dashboard. */
export function StudentsAtRiskCard({
  students,
  sections,
  sectionId,
  loading,
  error,
  onSectionChange,
  onRetry,
}: StudentsAtRiskCardProps) {
  return (
    <Panel
      title="Students to check on"
      id="students-to-check-on"
      icon={<AlertTriangle />}
      flush
      actions={
        <>
          <label htmlFor="at-risk-section" className="sr-only">
            Section
          </label>
          <select
            id="at-risk-section"
            value={sectionId}
            onChange={(event) => onSectionChange(event.target.value)}
            className="h-9 min-w-[10rem] rounded-none border border-zinc-300 bg-white px-2 text-xs text-zinc-700 outline-none focus:border-maroon dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
          >
            <option value="">All sections</option>
            {sections.map((section) => (
              <option key={section.id} value={section.id}>
                {formatSectionHeading(section)}
              </option>
            ))}
          </select>
        </>
      }
    >
      {loading ? (
        <div role="status">
          <span className="sr-only">Checking attendance rates…</span>
          <div aria-hidden="true">
            <RowsSkeleton rows={3} />
          </div>
        </div>
      ) : error ? (
        <div role="alert" className="flex flex-col items-center gap-3 p-8 text-center">
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
          <Button variant="outline" size="sm" onClick={onRetry}>
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
            Retry
          </Button>
        </div>
      ) : students.length === 0 ? (
        <EmptyState icon={<ShieldCheck />} title="No students falling behind" message="Everyone in this scope is meeting the attendance threshold." />
      ) : (
        <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
          {students.map((student) => {
            const standing = STANDING_STYLES[student.status] ?? STANDING_STYLES.insufficient_data
            return (
              <li key={`${student.studentId}:${student.sectionId}`}>
                <Link
                  href={`/faculty/students/${student.studentId}?sectionId=${student.sectionId}`}
                  className="lift-row group flex items-start gap-3 px-4 py-3"
                >
                  <Monogram name={student.studentName} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="break-words text-sm font-bold text-foreground group-hover:text-maroon dark:group-hover:text-golden">
                          {student.studentName}
                        </p>
                        <p className="mt-0.5 break-words text-xs text-zinc-500 dark:text-zinc-400">
                          {student.subjectName} · Section {student.sectionName}
                        </p>
                      </div>
                      <span className="shrink-0 font-heading text-lg font-bold leading-none text-foreground">
                        {student.attendanceRate === null ? '—' : `${Math.round(student.attendanceRate)}%`}
                      </span>
                    </div>
                    {student.attendanceRate === null ? null : (
                      <RateMeter rate={student.attendanceRate} target={student.thresholdPercent} className="mt-2" />
                    )}
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                      <p className="text-xs font-medium text-zinc-600 dark:text-zinc-400">{riskCaption(student)}</p>
                      <span className={`inline-flex items-center whitespace-nowrap px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider ${standing.className}`}>
                        {standing.label}
                      </span>
                    </div>
                  </div>
                  <ChevronRight
                    className="mt-3 h-4 w-4 shrink-0 text-zinc-300 transition-all group-hover:translate-x-0.5 group-hover:text-maroon dark:text-zinc-600 dark:group-hover:text-golden"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </Panel>
  )
}
