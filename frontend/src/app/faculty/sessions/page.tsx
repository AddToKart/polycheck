'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { Plus, ArrowLeft, ArrowRight, FileDown, FileText, Layers, X } from 'lucide-react'
import { api, requestUserLogout } from '@/lib/api-client'
import type { User, Session, Subject, Section } from '@polycheck/shared'
import { formatSectionHeading } from '@polycheck/shared/utils'
import { Sidebar } from '@/components/layout/sidebar'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { FilterBar, FilterChipGroup, FilterDateRange, FilterField, FilterSelect } from '@/components/FilterBar'
import { Input } from '@/components/ui/input'
import { RescheduleSessionDialog } from '@/components/faculty/RescheduleSessionDialog'
import { canReschedule, SESSION_SORT_OPTIONS, sortSessions } from '@/lib/session-list'
import { matchesQuery } from '@/lib/list-search'
import { PaginationBar } from '@/components/ui/pagination-bar'
import { useUrlFilters } from '@/lib/hooks/use-url-filters'
import { createSessionHref, sectionContextHref } from '@/lib/section-context'
import { deriveSessionStatus, SESSION_STATUS_LABELS } from '@/lib/session-status'
import { downloadSessionAttendance } from '@/lib/download'
import { ClassFormButton } from '@/components/monitoring-form/ClassFormButton'
import { useNotifications } from '@/lib/notifications'
import { describeMutationError } from '@/lib/run-mutation'

const PAGE_SIZES = ['10', '25', '50']

const FILTER_SCHEMA = {
  subjectId: { defaultValue: '' },
  sectionId: { defaultValue: '' },
  status: { defaultValue: '', allowed: ['active', 'scheduled', 'completed', 'rescheduled'] },
  from: { defaultValue: '' },
  to: { defaultValue: '' },
  q: { defaultValue: '' },
  sort: { defaultValue: '', allowed: ['oldest', 'upcoming', 'subject'] },
  size: { defaultValue: '', allowed: ['25', '50'] },
} as const

const shortDate = (date: string) =>
  new Date(`${date}T00:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })

const STATUS_BADGE_CLASSES: Record<ReturnType<typeof deriveSessionStatus>, string> = {
  active: 'bg-golden text-maroon-dark',
  scheduled: 'border border-zinc-300 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300',
  completed: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400',
  rescheduled: 'bg-maroon-dark text-golden border border-golden',
}

function SessionsContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const filters = useUrlFilters(FILTER_SCHEMA)
  const { subjectId, sectionId, status, from, to, q, sort, size } = filters.values
  const pageSize = Number(size || PAGE_SIZES[0])
  const { addNotification } = useNotifications()
  const [rescheduling, setRescheduling] = useState<Session | null>(null)
  const [exportingKey, setExportingKey] = useState<string | null>(null)
  const [user, setUser] = useState<User | null>(null)
  const [sessions, setSessions] = useState<Session[]>([])
  const [allSubjects, setAllSubjects] = useState<Subject[]>([])
  const [allSections, setAllSections] = useState<Section[]>([])
  const [error, setError] = useState('')
  const [page, setPage] = useState(1)

  useEffect(() => {
    setPage(1)
  }, [subjectId, sectionId, status, from, to, q, sort, size])

  useEffect(() => {
    const cu = api.getCurrentUser()
    if (!cu || (cu.role !== 'teacher' && cu.role !== 'super_admin')) {
      router.push('/')
      return
    }
    setUser(cu)
    const fetchData = async () => {
      try {
        const [sessions, subjects, sections] = await Promise.all([
          api.getSessions(),
          api.getSubjects(),
          api.getSections(),
        ])
        setSessions(sessions)
        setAllSubjects(subjects)
        setAllSections(sections)
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Sessions could not load.')
      }
    }
    void fetchData()
  }, [router])

  const sectionMap = useMemo(() => new Map(allSections.map((section) => [section.id, section])), [allSections])

  const filteredSessions = useMemo(
    () =>
      sortSessions(
        sessions.filter((session) => {
          const section = sectionMap.get(session.sectionId)
          if (subjectId && section?.subjectId !== subjectId) return false
          if (sectionId && session.sectionId !== sectionId) return false
          if (status && deriveSessionStatus(session) !== status) return false
          if (from && session.date < from) return false
          if (to && session.date > to) return false
          if (!q) return true
          const subject = section ? allSubjects.find((item) => item.id === section.subjectId) : undefined
          return matchesQuery(q, [
            session.subjectName,
            subject?.code,
            section ? formatSectionHeading(section) : undefined,
            session.room,
            session.date,
            shortDate(session.date),
          ])
        }),
        sort,
      ),
    [sessions, sectionMap, allSubjects, subjectId, sectionId, status, from, to, q, sort],
  )

  const totalPages = Math.max(1, Math.ceil(filteredSessions.length / pageSize))
  const safePage = Math.min(page, totalPages)

  const pagedSessions = useMemo(
    () => filteredSessions.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredSessions, safePage, pageSize],
  )

  type GroupedSessions = Record<string, Session[]>
  const grouped = useMemo(
    () =>
      pagedSessions.reduce<Record<string, { subjectId: string; sessions: GroupedSessions }>>((acc, s) => {
        const section = sectionMap.get(s.sectionId)
        const subject = section ? allSubjects.find((sub) => sub.id === section.subjectId) : undefined
        const subjectName = subject?.name ?? s.subjectName
        const subjectId = subject?.id ?? ''
        if (!acc[subjectName]) acc[subjectName] = { subjectId, sessions: {} }
        if (!acc[subjectName].sessions[s.sectionId]) acc[subjectName].sessions[s.sectionId] = []
        acc[subjectName].sessions[s.sectionId].push(s)
        return acc
      }, {}),
    [pagedSessions, allSubjects, sectionMap],
  )

  const subjectOptions = useMemo(
    () => allSubjects.map((subject) => ({ value: subject.id, label: `${subject.name} (${subject.code})` })),
    [allSubjects],
  )

  const sectionOptions = useMemo(
    () =>
      allSections
        .filter((section) => !subjectId || section.subjectId === subjectId)
        .map((section) => {
          const subject = allSubjects.find((item) => item.id === section.subjectId)
          return {
            value: section.id,
            label: `Section ${section.section}${subject ? ` · ${subject.code}` : ''}`,
          }
        })
        .sort((left, right) => left.label.localeCompare(right.label)),
    [allSections, allSubjects, subjectId],
  )

  const activeSection = sectionId ? sectionMap.get(sectionId) : undefined
  const activeSubject = activeSection
    ? allSubjects.find((subject) => subject.id === activeSection.subjectId)
    : undefined
  const clearSectionHref = sectionContextHref('/faculty/sessions', searchParams?.toString() ?? '', null)

  const getSectionLabel = (targetSectionId: string) => {
    const sec = sectionMap.get(targetSectionId)
    if (!sec) return 'Unknown Section'
    return `${formatSectionHeading(sec)}${sec.room ? ` \u2014 ${sec.room}` : ''}`
  }

  const handleSubjectChange = (value: string) => {
    filters.setFilters({ subjectId: value, sectionId: '' })
  }

  const handleActivate = (sessionId: string) => {
    router.push(`/faculty/sessions/${sessionId}`)
  }

  const handleExportSession = async (session: Session, format: 'csv' | 'pdf') => {
    const key = `${session.id}:${format}`
    if (exportingKey) return
    setExportingKey(key)
    try {
      await downloadSessionAttendance(session.id, `${session.subjectName}-${session.date}`, format)
      addNotification('success', 'Attendance exported', `The ${format.toUpperCase()} file has been saved.`)
    } catch (error) {
      addNotification('error', 'Export failed', describeMutationError(error))
    } finally {
      setExportingKey(null)
    }
  }

  const handleLogout = () => {
    void requestUserLogout().then((outcome) => {
      if (outcome.loggedOut) router.push('/')
    })
  }

  if (!user) return null

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
      <Sidebar user={user} onLogout={handleLogout} />

      <main className="flex-1 overflow-y-auto">
        <div className="p-8 max-w-5xl mx-auto">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-8">
            <div className="min-w-0">
              <h1 className="text-3xl font-heading font-bold text-maroon dark:text-white">Sessions</h1>
              <p className="text-zinc-500 dark:text-zinc-400 mt-1">
                {filteredSessions.length === sessions.length
                  ? `${sessions.length} session${sessions.length !== 1 ? 's' : ''}`
                  : `${filteredSessions.length} of ${sessions.length} sessions`}
              </p>
            </div>
            {user.role === 'teacher' && (
              <Button asChild>
                <Link href={createSessionHref(sectionId)}>
                  <Plus className="w-4 h-4" />
                  New Session
                </Link>
              </Button>
            )}
          </div>

          {sectionId ? (
            <section
              aria-label="Active section context"
              className="mb-6 flex flex-col gap-3 border border-maroon/30 bg-maroon/5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-golden/30 dark:bg-golden/5"
            >
              <div className="flex items-start gap-3">
                <Layers className="mt-0.5 h-4 w-4 shrink-0 text-maroon dark:text-golden" aria-hidden="true" />
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-500 dark:text-zinc-400">
                    Section context
                  </p>
                  <p className="mt-1 text-sm font-bold text-foreground">
                    {activeSubject ? `${activeSubject.name} (${activeSubject.code})` : 'Unknown subject'}
                    {activeSection ? ` · Section ${activeSection.section}` : ''}
                    {activeSection?.room ? ` · ${activeSection.room}` : ''}
                  </p>
                  {!activeSection ? (
                    <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                      This section is not available. Clear the context to see every session again.
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-3 self-start sm:self-auto">
                {activeSection ? (
                  <Link
                    href={`/faculty/sections/${activeSection.id}`}
                    className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-zinc-500 transition-colors hover:text-maroon dark:text-zinc-400 dark:hover:text-golden"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    Section detail
                  </Link>
                ) : null}
                <Link
                  href={clearSectionHref}
                  className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-maroon transition-colors hover:underline dark:text-golden"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear section
                </Link>
              </div>
            </section>
          ) : null}

          <FilterBar
            className="mb-8"
            onClear={filters.clearAll}
            activeCount={filters.activeCount}
            label="Session filters"
          >
            <FilterSelect
              id="session-subject"
              label="Subject"
              value={subjectId}
              onChange={handleSubjectChange}
              options={subjectOptions}
              allLabel="All subjects"
              className="min-w-[12rem] flex-1 max-sm:basis-full"
            />
            <FilterSelect
              id="session-section"
              label="Section"
              value={sectionId}
              onChange={(value) => filters.setFilter('sectionId', value)}
              options={sectionOptions}
              allLabel="All sections"
              className="min-w-[12rem] flex-1 max-sm:basis-full"
            />
            <FilterChipGroup
              label="Status"
              value={status}
              onChange={(value) => filters.setFilter('status', value)}
              options={[
                { value: '', label: 'All' },
                { value: 'active', label: 'Active' },
                { value: 'scheduled', label: 'Scheduled' },
                { value: 'completed', label: 'Completed' },
                { value: 'rescheduled', label: 'Rescheduled' },
              ]}
              className="min-w-[14rem] flex-1 max-sm:basis-full"
            />
            <FilterDateRange
              idPrefix="session"
              from={from}
              to={to}
              onFromChange={(value) => filters.setFilter('from', value)}
              onToChange={(value) => filters.setFilter('to', value)}
            />
            <FilterField id="session-search" label="Search" className="min-w-[12rem] flex-1">
              <Input
                id="session-search"
                type="search"
                value={q}
                onChange={(event) => filters.setFilter('q', event.target.value)}
                placeholder="Subject, section, room or date"
                className="h-9 rounded-none"
              />
            </FilterField>
            <FilterSelect
              id="session-sort"
              label="Sort by"
              value={sort}
              onChange={(value) => filters.setFilter('sort', value)}
              options={SESSION_SORT_OPTIONS.map((option) => ({ ...option }))}
              className="min-w-[11rem]"
            />
            <FilterSelect
              id="session-page-size"
              label="Per page"
              value={size || PAGE_SIZES[0]}
              onChange={(value) => filters.setFilter('size', value === PAGE_SIZES[0] ? '' : value)}
              options={PAGE_SIZES.map((value) => ({ value, label: value }))}
              className="min-w-[6rem]"
            />
          </FilterBar>

          {error ? (
            <div role="alert" className="mb-6 border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
              {error}
            </div>
          ) : null}

          {Object.entries(grouped)
            .map(([subjectName, group]) => {
              const subject = allSubjects.find((s) => s.id === group.subjectId)
              return (
                <Card key={subjectName} className="mb-8 border-t-4 border-t-maroon dark:border-t-golden">
                  <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 pb-3">
                    <CardTitle className="min-w-0 text-lg">{subjectName}</CardTitle>
                    {subject && (
                      <Link
                        href={sectionContextHref(`/faculty/subjects/${subject.id}/sessions`, '', sectionId)}
                        className="text-xs font-bold uppercase tracking-widest text-maroon dark:text-golden hover:underline flex items-center gap-1"
                      >
                        All Sessions <ArrowRight className="w-3 h-3" />
                      </Link>
                    )}
                  </CardHeader>
                  {Object.entries(group.sessions).map(([targetSectionId, sectionSessions]) => (
                    <div key={targetSectionId}>
                      <div className="px-6 py-2 bg-zinc-100/90 dark:bg-zinc-800/70 border-b border-t border-zinc-300/60 dark:border-zinc-700">
                        <span className="text-xs font-bold text-zinc-700 dark:text-zinc-300 uppercase tracking-wider">
                          {getSectionLabel(targetSectionId)}
                        </span>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b-2 border-zinc-300/60 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/50">
                              <th className="text-left px-3 py-3 sm:px-6 font-bold text-zinc-500 dark:text-zinc-400">Date</th>
                              <th className="text-left px-3 py-3 sm:px-6 font-bold text-zinc-500 dark:text-zinc-400">Time</th>
                              <th className="text-left px-3 py-3 sm:px-6 font-bold text-zinc-500 dark:text-zinc-400">Room</th>
                              <th className="text-left px-3 py-3 sm:px-6 font-bold text-zinc-500 dark:text-zinc-400">Status</th>
                              <th className="text-right px-3 py-3 sm:px-6 font-bold text-zinc-500 dark:text-zinc-400">Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {sectionSessions.map((session) => {
                              const sessionStatus = deriveSessionStatus(session)
                              return (
                                <tr
                                  key={session.id}
                                  className="border-b border-zinc-200/80 dark:border-zinc-800 hover:bg-zinc-50/50 dark:hover:bg-zinc-800/50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/40 dark:focus-visible:ring-golden/40"
                                  onClick={() => router.push(`/faculty/sessions/${session.id}`)}
                                  tabIndex={0}
                                  aria-label={`Open session on ${session.date}`}
                                  onKeyDown={(event) => {
                                    if (event.key === 'Enter' || event.key === ' ') {
                                      event.preventDefault()
                                      router.push(`/faculty/sessions/${session.id}`)
                                    }
                                  }}
                                >
                                  <td className="px-3 py-3 sm:px-6 text-zinc-900 dark:text-zinc-100">
                                    {new Date(session.date).toLocaleDateString('en-US', {
                                      weekday: 'short',
                                      year: 'numeric',
                                      month: 'short',
                                      day: 'numeric',
                                    })}
                                    {session.isRescheduled && session.rescheduledFromDate ? (
                                      <span className="mt-0.5 block text-xs font-medium text-maroon dark:text-golden">
                                        Rescheduled from {shortDate(session.rescheduledFromDate)}
                                        {session.originalScheduleTime ? `, ${session.originalScheduleTime}` : ''}
                                      </span>
                                    ) : null}
                                  </td>
                                  <td className="px-3 py-3 sm:px-6 text-zinc-600 dark:text-zinc-400">
                                    {session.startTime} - {session.endTime}
                                  </td>
                                  <td className="px-3 py-3 sm:px-6 text-zinc-600 dark:text-zinc-400 text-xs">
                                    {session.room || '\u2014'}
                                  </td>
                                  <td className="px-3 py-3 sm:px-6">
                                    <Badge className={STATUS_BADGE_CLASSES[sessionStatus]}>
                                      {SESSION_STATUS_LABELS[sessionStatus]}
                                    </Badge>
                                  </td>
                                  <td className="px-3 py-3 sm:px-6 text-right">
                                    <div className="flex flex-wrap justify-end gap-2">
                                    {user.role === 'teacher' && canReschedule(session) && (
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        aria-label={`Reschedule session on ${session.date}`}
                                        onClick={(e) => {
                                          e.stopPropagation()
                                          setRescheduling(session)
                                        }}
                                        onKeyDown={(e) => e.stopPropagation()}
                                      >
                                        Reschedule
                                      </Button>
                                    )}
                                    {user.role === 'teacher' && !session.isActive && sessionStatus !== 'completed' && (
                                      <Button
                                        size="sm"
                                        onClick={(e) => {
                                          e.stopPropagation()
                                          handleActivate(session.id)
                                        }}
                                      >
                                        Activate
                                      </Button>
                                    )}
                                    {sessionStatus === 'completed' && (
                                      <>
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          aria-label={`Export attendance CSV for ${session.date}`}
                                          disabled={Boolean(exportingKey)}
                                          onClick={(e) => {
                                            e.stopPropagation()
                                            void handleExportSession(session, 'csv')
                                          }}
                                          onKeyDown={(e) => e.stopPropagation()}
                                        >
                                          <FileDown className="w-3.5 h-3.5" />
                                          CSV
                                        </Button>
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          aria-label={`Export attendance PDF for ${session.date}`}
                                          disabled={Boolean(exportingKey)}
                                          onClick={(e) => {
                                            e.stopPropagation()
                                            void handleExportSession(session, 'pdf')
                                          }}
                                          onKeyDown={(e) => e.stopPropagation()}
                                        >
                                          <FileText className="w-3.5 h-3.5" />
                                          PDF
                                        </Button>
                                        <ClassFormButton sessionId={session.id} label={session.date} text="Form" />
                                      </>
                                    )}
                                    </div>
                                  </td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}
                </Card>
              )
            })}

          {filteredSessions.length > 0 && (
            <PaginationBar
              page={safePage}
              totalPages={totalPages}
              totalItems={filteredSessions.length}
              pageSize={pageSize}
              itemName="sessions"
              onPageChange={setPage}
              showNumbers
              className="mb-8 border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900"
            />
          )}

          {sessions.length === 0 ? (
            <div className="text-center py-16 text-zinc-400 dark:text-zinc-500">
              <p className="text-lg mb-2">No sessions found</p>
              <p className="text-sm">Sessions will appear here once subjects have scheduled meetings.</p>
            </div>
          ) : filteredSessions.length === 0 ? (
            <div className="border border-dashed border-zinc-300 py-16 text-center dark:border-zinc-700">
              <p className="text-lg font-heading font-bold text-foreground">
                {sectionId ? 'No sessions match this section and filters' : 'No sessions match these filters'}
              </p>
              <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
                Adjust the search, subject, section, status, or dates.
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {sectionId ? (
                  <Button variant="outline" asChild>
                    <Link href={clearSectionHref}>Clear section</Link>
                  </Button>
                ) : null}
                <Button variant="outline" onClick={filters.clearAll}>
                  Clear filters
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </main>
      {rescheduling ? (
        <RescheduleSessionDialog
          session={rescheduling}
          label={`${rescheduling.subjectName}, ${getSectionLabel(rescheduling.sectionId)}`}
          onClose={() => setRescheduling(null)}
          onSaved={(saved) => {
            setSessions((current) => current.map((item) => (item.id === saved.id ? saved : item)))
            setRescheduling(null)
          }}
        />
      ) : null}
    </div>
  )
}

export default function SessionsPage() {
  return (
    <Suspense fallback={null}>
      <SessionsContent />
    </Suspense>
  )
}

