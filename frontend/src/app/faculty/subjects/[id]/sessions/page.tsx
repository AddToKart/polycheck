'use client'

import { Suspense, useEffect, useState, useMemo } from 'react'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { Search, CalendarDays } from 'lucide-react'
import { api, requestUserLogout } from '@/lib/api-client'
import { describeMutationError } from '@/lib/run-mutation'
import { ErrorDisplay } from '@/lib/hooks'
import type { User, Subject, Section, Session } from '@polycheck/shared'
import { formatSectionHeading, formatDisplayDate, formatTimeRange } from '@polycheck/shared/utils'
import { PageHeader } from '@/components/list/ListParts'
import { Sidebar } from '@/components/layout/sidebar'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { SessionStatusPill } from '@/components/sessions/SessionStatusPill'
import { DateTile, EmptyState } from '@/components/visual/visual'
import { deriveSessionStatus, SESSION_STATUS_LABELS } from '@/lib/session-status'
import { Input } from '@/components/ui/input'
import { PaginationBar } from '@/components/ui/pagination-bar'
import { signedInAs, isStaff } from '@/lib/signed-in'
import { PageLoading } from '@/components/layout/PageLoading'
import { useRemembered } from '@/lib/remembered'

const SESSIONS_PER_PAGE = 10

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const

function SubjectSessionsContent() {
  const params = useParams()
  const searchParams = useSearchParams()
  const router = useRouter()
  const id = params.id as string

  const [user, setUser] = useState<User | null>(signedInAs<User>(isStaff))
  const [subject, setSubject] = useRemembered<Subject | null>(`subject:${id}`, null)
  const [subjectSections, setSubjectSections, sectionsKnown] = useRemembered<Section[]>(`subject:${id}:sections`, [])
  const [sectionFilter, setSectionFilter] = useState(searchParams.get('sectionId') || '')
  const [dayFilter, setDayFilter] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [activating, setActivating] = useState('')
  const [allSessions, setAllSessions, sessionsKnown] = useRemembered<Session[]>('sessions:list', [])
  const [page, setPage] = useState(1)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    setPage(1)
  }, [sectionFilter, dayFilter, searchQuery])

  useEffect(() => {
    const cu = api.getCurrentUser()
    if (!cu || (cu.role !== 'teacher' && cu.role !== 'super_admin')) {
      router.push('/')
      return
    }
    setUser(cu)
  }, [router])

  useEffect(() => {
    if (!id) return
    let active = true
    const fn = async () => {
      setLoadError(null)
      try {
        const [subj, everySection] = await Promise.all([api.getSubject(id), api.getSections()])
        if (!subj) { router.push('/faculty/subjects'); return }
        if (!active) return
        setSubject(subj)
        let secs = everySection.filter((s) => s.subjectId === id)
        if (user && user.role === 'teacher') {
          secs = secs.filter((s) => s.teacherId === user.id)
        }
        setSubjectSections(secs)
      } catch (error) {
        if (active) {
          setLoadError(describeMutationError(error, 'Unable to load this subject.'))
        }
      }
    }
    void fn()
    return () => {
      active = false
    }
  }, [id, router, user, reloadKey, setSubject, setSubjectSections])

  useEffect(() => {
    let active = true
    const fn = async () => {
      try {
        const sessions = await api.getSessions()
        if (active) setAllSessions(sessions)
      } catch (error) {
        if (active) {
          setLoadError(describeMutationError(error, 'Unable to load sessions.'))
        }
      }
    }
    void fn()
    return () => {
      active = false
    }
  }, [reloadKey, setAllSessions])

  const filtered = useMemo(() => {
    const sectionIds = subjectSections.map((sec) => sec.id)
    if (sectionIds.length === 0) return []

    let result = allSessions.filter((s) => sectionIds.includes(s.sectionId))

    if (sectionFilter) {
      result = result.filter((s) => s.sectionId === sectionFilter)
    }
    if (dayFilter) {
      result = result.filter((s) => DAYS[new Date(s.date).getDay()] === dayFilter)
    }
    if (searchQuery) {
      const q = searchQuery.toLowerCase()
      result = result.filter((s) => s.date.includes(q) || (s.room && s.room.toLowerCase().includes(q)))
    }
    return result
  }, [allSessions, subjectSections, sectionFilter, dayFilter, searchQuery])

  const totalPages = Math.max(1, Math.ceil(filtered.length / SESSIONS_PER_PAGE))
  const safePage = Math.min(page, totalPages)
  const paged = useMemo(
    () => filtered.slice((safePage - 1) * SESSIONS_PER_PAGE, safePage * SESSIONS_PER_PAGE),
    [filtered, safePage]
  )

  const groupedBySection = useMemo(() => {
    const map = new Map<string, Session[]>()
    for (const s of paged) {
      const arr = map.get(s.sectionId) || []
      arr.push(s)
      map.set(s.sectionId, arr)
    }
    return map
  }, [paged])

  const getSectionLabel = (sec: Section) =>
    `${formatSectionHeading(sec)}${sec.room ? ` \u2014 ${sec.room}` : ''}`

  const handleActivate = (sessionId: string) => {
    setActivating(sessionId)
    router.push(`/faculty/sessions/${sessionId}`)
  }

  const handleLogout = () => {
    void requestUserLogout().then((outcome) => {
      if (outcome.loggedOut) router.push('/')
    })
  }

  if (loadError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-brand-black p-6">
        <Card className="w-full max-w-md">
          <CardContent className="p-8">
            <ErrorDisplay message={loadError} onRetry={() => setReloadKey((key) => key + 1)} />
          </CardContent>
        </Card>
      </div>
    )
  }

  if (!user || !subject || (!loadError && (!sectionsKnown || !sessionsKnown))) return <PageLoading />

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
      <Sidebar user={user} onLogout={handleLogout} backHref={`/faculty/subjects/${id}`} backLabel="Back to Subject" />

      <main className="min-w-0 flex-1">
        <div className="page-shell">
          <PageHeader
            back={{ href: `/faculty/subjects/${id}`, label: 'Subject' }}
            title={subject.name}
            description={`${subject.code} · ${filtered.length} session${filtered.length !== 1 ? 's' : ''}`}
          />

          {/* Filters Bar */}
          <Card className="mb-8">
            <CardContent className="pt-6">
              <div className="flex flex-col gap-4">
                {/* Day filter */}
                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mr-2">Day</span>
                  <Button
                    key="all"
                    variant={dayFilter === '' ? 'default' : 'outline'}
                    size="sm"
                    className="text-xs font-bold uppercase tracking-wider rounded-none h-8"
                    onClick={() => setDayFilter('')}
                  >
                    All
                  </Button>
                  {DAYS.map((day) => (
                    <Button
                      key={day}
                      variant={dayFilter === day ? 'default' : 'outline'}
                      size="sm"
                      className="text-xs font-bold uppercase tracking-wider rounded-none h-8"
                      onClick={() => setDayFilter(day)}
                    >
                      {day}
                    </Button>
                  ))}
                </div>

                {/* Section filter + Search */}
                <div className="flex flex-col sm:flex-row gap-3">
                  <div className="flex-1">
                    <select
                      value={sectionFilter}
                      onChange={(e) => setSectionFilter(e.target.value)}
                      className="flex h-10 w-full rounded-none border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/30 focus-visible:border-maroon"
                    >
                      <option value="">All Sections</option>
                      {subjectSections.map((sec) => (
                        <option key={sec.id} value={sec.id}>
                          {getSectionLabel(sec)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                    <Input
                      placeholder="Search by date or room..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="pl-9"
                    />
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Sessions by Section */}
          {subjectSections.length === 0 ? (
            <EmptyState
              icon={<CalendarDays />}
              title="No sections yet"
              message="This subject has no sections, so there are no class meetings to show."
              className="border border-dashed border-zinc-300 bg-white dark:border-zinc-700 dark:bg-zinc-900"
            />
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={<CalendarDays />}
              title="No sessions match your filters"
              message="Change or clear the filters above to see more."
              className="border border-dashed border-zinc-300 bg-white dark:border-zinc-700 dark:bg-zinc-900"
            />
          ) : (
            Array.from(groupedBySection.entries()).map(([sectionId, sectionSessions]) => {
              const sec = subjectSections.find((s) => s.id === sectionId)
              if (!sec) return null
              return (
                <Card key={sectionId} className="mb-6">
                  <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 pb-3 border-b border-zinc-200 dark:border-zinc-800">
                    <CardTitle className="flex items-center gap-2 text-base">
                      <CalendarDays className="w-4 h-4 text-maroon dark:text-golden" />
                      {getSectionLabel(sec)}
                    </CardTitle>
                    <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
                      {sectionSessions.length} session{sectionSessions.length !== 1 ? 's' : ''}
                    </span>
                  </CardHeader>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/50">
                          <th className="text-left px-3 py-3 sm:px-6 font-medium text-zinc-500 dark:text-zinc-400">Date</th>
                          <th className="text-left px-3 py-3 sm:px-6 font-medium text-zinc-500 dark:text-zinc-400">Time</th>
                          <th className="text-left px-3 py-3 sm:px-6 font-medium text-zinc-500 dark:text-zinc-400">Room</th>
                          <th className="text-left px-3 py-3 sm:px-6 font-medium text-zinc-500 dark:text-zinc-400">Status</th>
                          <th className="text-right px-3 py-3 sm:px-6 font-medium text-zinc-500 dark:text-zinc-400">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sectionSessions.map((session) => (
                          <tr
                            key={session.id}
                            className="border-b border-zinc-100 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800/50 transition-colors cursor-pointer"
                            onClick={() => router.push(`/faculty/sessions/${session.id}`)}
                          >
                            <td className="px-3 py-3 sm:px-6 text-zinc-900 dark:text-zinc-100">
                              <span className="flex items-center gap-3">
                                <DateTile date={session.date} className="max-sm:hidden" />
                                <span className="font-semibold">{formatDisplayDate(session.date)}</span>
                              </span>
                            </td>
                            <td className="px-3 py-3 sm:px-6 text-zinc-600 dark:text-zinc-400">
                              {formatTimeRange(session.startTime, session.endTime)}
                            </td>
                            <td className="px-3 py-3 sm:px-6 text-zinc-600 dark:text-zinc-400 text-xs">
                              {session.room || '\u2014'}
                            </td>
                            <td className="px-3 py-3 sm:px-6">
                              <SessionStatusPill
                                status={deriveSessionStatus(session)}
                                label={SESSION_STATUS_LABELS[deriveSessionStatus(session)]}
                              />
                            </td>
                            <td className="px-3 py-3 sm:px-6 text-right">
                              {!session.isActive && deriveSessionStatus(session) !== 'completed' && (
                                <Button
                                  size="sm"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    handleActivate(session.id)
                                  }}
                                  disabled={activating === session.id}
                                >
                                  {activating === session.id ? '...' : 'Activate'}
                                </Button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              )
            })
          )}
          {filtered.length > 0 && (
            <PaginationBar
              page={safePage}
              totalPages={totalPages}
              totalItems={filtered.length}
              pageSize={SESSIONS_PER_PAGE}
              itemName="sessions"
              onPageChange={setPage}
              showNumbers
              className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-sm mt-6"
            />
          )}
        </div>
      </main>
    </div>
  )
}

export default function SubjectSessionsPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <SubjectSessionsContent />
    </Suspense>
  )
}
