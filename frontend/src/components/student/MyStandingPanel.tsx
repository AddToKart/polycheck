'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { Gauge } from 'lucide-react'
import type { AttendanceStanding } from '@polycheck/shared'
import { Panel } from '@/components/layout/Panel'
import { CodeTile, RateMeter, RowsSkeleton } from '@/components/visual/visual'
import { useRemembered } from '@/lib/remembered'
import { loadMyStanding } from '@/lib/my-standing'

/** What this standing means for the student, in plain words. */
export function standingWords(standing: AttendanceStanding) {
  if (standing.attendanceRate === null) return 'No class has counted yet.'
  if (standing.status === 'below_threshold') return `Below the required ${standing.thresholdPercent}%.`
  const spare = standing.absencesBeforeBelowThreshold
  if (spare === null) return `Meets the required ${standing.thresholdPercent}%.`
  if (spare === 0) return 'One more absence puts you below the requirement.'
  return `You can miss ${spare} more ${spare === 1 ? 'class' : 'classes'} and stay above ${standing.thresholdPercent}%.`
}

/** The student's own standing in every subject, against the required rate. */
export function MyStandingPanel() {
  const [standings, setStandings] = useRemembered<AttendanceStanding[] | null>('my-standing', null)

  useEffect(() => {
    let active = true
    loadMyStanding()
      .then((result) => active && setStandings(result))
      // This panel is extra: the dashboard works without it.
      .catch(() => active && setStandings((last) => last ?? []))
    return () => {
      active = false
    }
  }, [setStandings])

  if (standings && standings.length === 0) return null

  return (
    <Panel title="Where I stand" id="my-standing" icon={<Gauge />} description="Your attendance in each subject against the required rate." flush>
      {standings === null ? (
        <RowsSkeleton rows={2} />
      ) : (
        <ul className="grid gap-px bg-zinc-200 sm:grid-cols-2 dark:bg-zinc-800">
          {standings.map((standing) => {
            const rate = standing.attendanceRate === null ? null : Math.round(standing.attendanceRate)
            const short = standing.status === 'below_threshold' || standing.status === 'at_risk'
            return (
              <li key={standing.sectionId} className="bg-white last:odd:sm:col-span-2 dark:bg-zinc-900">
                <Link href={`/student/subjects/${standing.sectionId}`} className="lift-row flex h-full items-start gap-3 px-4 py-3">
                  <CodeTile code={standing.subjectCode} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start justify-between gap-2">
                      <span className="min-w-0 break-words text-sm font-bold text-foreground">{standing.subjectName}</span>
                      <span className="shrink-0 font-heading text-xl font-bold leading-none">{rate === null ? '—' : `${rate}%`}</span>
                    </span>
                    <RateMeter
                      rate={rate ?? 0}
                      target={standing.thresholdPercent}
                      className="mt-2 h-2"
                      fillClassName={short ? 'bg-golden-dark dark:bg-golden-dark' : undefined}
                    />
                    <span className={`mt-1.5 block text-xs ${short ? 'font-bold text-foreground' : 'text-zinc-600 dark:text-zinc-400'}`}>
                      {standingWords(standing)}
                    </span>
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </Panel>
  )
}
