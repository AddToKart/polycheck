'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react'
import type { FakeGpsAttempt, User } from '@polycheck/shared'
import { formatDateTime, formatDisplayDate } from '@polycheck/shared/utils'
import { api, requestUserLogout } from '@/lib/api-client'
import { Sidebar } from '@/components/layout/sidebar'
import { PageLoading } from '@/components/layout/PageLoading'
import { EmptyState, Monogram } from '@/components/visual/visual'
import { Button } from '@/components/ui/button'
import { FilterToolbar } from '@/components/list/FilterToolbar'
import { NoMatches, PageHeader, ResultsBar } from '@/components/list/ListParts'
import { LoadingSpinner } from '@/lib/hooks'
import { useRemembered } from '@/lib/remembered'
import { filterFakeGps, groupFakeGpsByStudent } from '@/lib/fake-gps'
import { isStaff, signedInAs } from '@/lib/signed-in'

/**
 * Every refused check-in from a phone faking its location, across the professor's classes, grouped by student.
 * Read-only: these attempts never counted as attendance. The list carries no location at all.
 */
export default function FakeGpsPage() {
  const router = useRouter()
  const [user] = useState<User | null>(signedInAs<User>(isStaff))
  const [rows, setRows, loaded] = useRemembered<FakeGpsAttempt[]>('fake-gps:attempts', [])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')

  const load = useCallback(async () => {
    setBusy(true)
    setError('')
    try {
      setRows(await api.getFakeGpsAttempts())
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The list could not be loaded.')
    } finally {
      setBusy(false)
    }
  }, [setRows])

  useEffect(() => {
    if (!user) {
      router.replace('/faculty')
      return
    }
    void load()
  }, [user, router, load])

  const students = useMemo(() => groupFakeGpsByStudent(filterFakeGps(rows, query)), [rows, query])
  const studentTotal = useMemo(() => new Set(rows.map((row) => row.studentId)).size, [rows])

  if (!user) return <PageLoading />

  return (
    <div className="flex flex-col md:flex-row min-h-screen bg-zinc-100 dark:bg-brand-black">
      <Sidebar
        user={user}
        onLogout={() => {
          void requestUserLogout().then((outcome) => {
            if (outcome.loggedOut) router.push('/')
          })
        }}
      />
      <main className="min-w-0 flex-1">
        <div className="page-shell">
          <PageHeader
            title="Fake GPS"
            description={
              loaded && rows.length > 0
                ? `${rows.length} refused ${rows.length === 1 ? 'attempt' : 'attempts'} by ${studentTotal} ${studentTotal === 1 ? 'student' : 'students'}`
                : 'Check-ins refused because the phone was faking its location.'
            }
            actions={
              <Button variant="outline" size="sm" onClick={() => void load()} disabled={busy} className="bg-white/10 text-white hover:bg-white/20">
                <RefreshCw className={busy ? 'mr-1.5 h-3.5 w-3.5 animate-spin motion-reduce:animate-none' : 'mr-1.5 h-3.5 w-3.5'} aria-hidden="true" />
                Refresh
              </Button>
            }
          />

          <p className="mb-3 border-l-4 border-golden bg-white px-4 py-3 text-sm text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
            These attempts were refused and never counted as attendance. Only the student and the class are kept here, not
            where they were. Attempts older than 90 days are removed.
          </p>

          <FilterToolbar
            label="Fake GPS search"
            search={{ id: 'fake-gps-search', value: query, onChange: setQuery, placeholder: 'Student name, number, subject or section' }}
            onClearAll={() => setQuery('')}
          />
          <ResultsBar shown={students.length} noun="student" busy={busy && !loaded} />

          {error && !loaded ? (
            <div className="flex flex-col items-center gap-3 border border-zinc-200 bg-white p-12 text-center dark:border-zinc-800 dark:bg-zinc-900">
              <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>
              <Button variant="outline" size="sm" onClick={() => void load()}>
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                Retry
              </Button>
            </div>
          ) : !loaded ? (
            <LoadingSpinner className="py-16" />
          ) : students.length === 0 ? (
            query ? (
              <NoMatches things="students" active={[]} search={query} onClearAll={() => setQuery('')} />
            ) : (
              <EmptyState
                icon={<ShieldCheck />}
                title="No fake GPS attempts"
                message="When a student checks in from a phone faking its location, the attempt is refused and listed here with the class."
                className="border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
              />
            )
          ) : (
            <ul className="space-y-3" data-testid="fake-gps-list">
              {students.map((student) => (
                <li key={student.studentId} className="reveal border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
                  <div className="flex flex-wrap items-center gap-3 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
                    <Monogram name={student.studentName} />
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm font-bold text-foreground">{student.studentName}</p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        {student.studentNumber ?? 'No student number'} · last tried {formatDateTime(student.lastAt)}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1.5 border border-red-300 bg-red-50 px-2 py-1 text-xs font-bold text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
                      <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                      {student.attempts.length} {student.attempts.length === 1 ? 'attempt' : 'attempts'}
                      {student.classCount > 1 ? ` · ${student.classCount} classes` : ''}
                    </span>
                  </div>
                  <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {student.attempts.map((attempt) => (
                      <li key={attempt.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
                        <div className="min-w-0">
                          <p className="break-words font-semibold text-zinc-800 dark:text-zinc-200">
                            {attempt.subjectName} · {attempt.sectionLabel}
                          </p>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400">
                            Class on {formatDisplayDate(attempt.classDate, { weekday: true })} · tried {formatDateTime(attempt.timestamp)}
                            {attempt.offline ? ' · sent offline' : ''}
                            {attempt.deviceIdMasked ? ` · device ${attempt.deviceIdMasked}` : ''}
                          </p>
                        </div>
                        <Link
                          href={`/faculty/sessions/${encodeURIComponent(attempt.sessionId)}`}
                          className="text-xs font-semibold text-maroon hover:underline dark:text-golden"
                        >
                          Open the class
                        </Link>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>
    </div>
  )
}
