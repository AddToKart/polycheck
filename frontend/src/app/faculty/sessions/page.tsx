'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { Plus, ArrowLeft, ArrowRight, ArrowLeftRight, CalendarClock, ClipboardList, FileDown, FileText, Layers, X, CalendarX } from 'lucide-react'
import { api, requestUserLogout } from '@/lib/api-client'
import { formatCampusDate, type User, type Session, type Subject, type Section } from '@polycheck/shared'
import { formatDisplayDate, formatSectionHeading, formatTimeRange, listTerms } from '@polycheck/shared/utils'
import { Sidebar } from '@/components/layout/sidebar'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { SessionStatusPill } from '@/components/sessions/SessionStatusPill'
import { CodeTile, DateTile } from '@/components/visual/visual'
import { FilterToolbar } from '@/components/list/FilterToolbar'
import { PageLoading } from '@/components/layout/PageLoading'
import { useRemembered } from '@/lib/remembered'
import { RowsSkeleton } from '@/components/visual/visual'
import { NoMatches, PageHeader, ResultsBar, StatusTabs } from '@/components/list/ListParts'
import { RowMenu, type RowAction } from '@/components/list/RowMenu'
import { RescheduleSessionDialog } from '@/components/faculty/RescheduleSessionDialog'
import { CancelSessionDialog } from '@/components/faculty/CancelSessionDialog'
import { SwapRoomDialog } from '@/components/rooms/SwapRoomDialog'
import { RoomSwapPanel } from '@/components/rooms/RoomSwapPanel'
import { canReschedule, SESSION_SORT_OPTIONS, sortSessions } from '@/lib/session-list'
import { matchesQuery } from '@/lib/list-search'
import { activeFilters, effectiveTermKey, sectionInTerm, termOptions, type FilterDefinition } from '@/lib/list-filters'
import { PaginationBar } from '@/components/ui/pagination-bar'
import { useUrlFilters } from '@/lib/hooks/use-url-filters'
import { useTerms } from '@/lib/hooks/use-terms'
import { createSessionHref, sectionContextHref } from '@/lib/section-context'
import { deriveSessionStatus, SESSION_STATUS_LABELS, type SessionListStatus } from '@/lib/session-status'
import { downloadClassMonitoringForm, downloadSessionAttendance } from '@/lib/download'
import { useNotifications } from '@/lib/notifications'
import { describeMutationError } from '@/lib/run-mutation'

const PAGE_SIZES = ['10', '25', '50']

const FILTER_SCHEMA = {
  term: { defaultValue: '' },
  subjectId: { defaultValue: '' },
  sectionId: { defaultValue: '' },
  course: { defaultValue: '' },
  mode: { defaultValue: '', allowed: ['in_person', 'online'] },
  room: { defaultValue: '' },
  status: { defaultValue: '', allowed: ['active', 'scheduled', 'completed', 'rescheduled'] },
  from: { defaultValue: '' },
  to: { defaultValue: '' },
  q: { defaultValue: '' },
  sort: { defaultValue: '', allowed: ['oldest', 'upcoming', 'subject'] },
  size: { defaultValue: '', allowed: ['25', '50'] },
} as const

const STATUS_ORDER: SessionListStatus[] = ['active', 'scheduled', 'completed', 'rescheduled']

const shortDate = (date: string) => formatDisplayDate(date, { year: false })

function SessionsContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const filters = useUrlFilters(FILTER_SCHEMA)
  const { term, subjectId, sectionId, course, mode, room, status, from, to, q, sort, size } = filters.values
  const { terms, currentTermKey, ready: termsReady } = useTerms()
  const pageSize = Number(size || PAGE_SIZES[0])
  const { addNotification } = useNotifications()
  const [rescheduling, setRescheduling] = useState<Session | null>(null)
  const [cancelling, setCancelling] = useState<Session | null>(null)
  const [swapping, setSwapping] = useState<Session | null>(null)
  // Bumped when a swap is asked or answered, so the panel above the list reloads.
  const [swapKey, setSwapKey] = useState(0)
  const [exportingKey, setExportingKey] = useState<string | null>(null)
  const [user, setUser] = useState<User | null>(() => api.getCurrentUser())
  const [sessions, setSessions, loaded] = useRemembered<Session[]>('sessions:list', [])
  const [allSubjects, setAllSubjects] = useRemembered<Subject[]>('sessions:subjects', [])
  const [allSections, setAllSections] = useRemembered<Section[]>('sessions:sections', [])
  const [error, setError] = useState('')
  const [page, setPage] = useState(1)

  useEffect(() => {
    setPage(1)
  }, [term, subjectId, sectionId, course, mode, room, status, from, to, q, sort, size])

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
        setAllSubjects(subjects)
        setAllSections(sections)
        setSessions(sessions)
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Sessions could not load.')
      }
    }
    void fetchData()
  }, [router, setAllSections, setAllSubjects, setSessions])

  const sectionMap = useMemo(() => new Map(allSections.map((section) => [section.id, section])), [allSections])

  // The server's term list follows the administrator's choice; without it, the sections' own
  // semester names still give the choices.
  const termChoices = terms.length > 0 ? terms : listTerms(allSections.map((section) => section.semester))
  const termKey = effectiveTermKey(term, currentTermKey, sectionId)
  const termName = termChoices.find((item) => item.key === termKey)?.label ?? null

  /** Everything except the status tab, so each tab can show how many it holds. */
  const matching = useMemo(
    () =>
      sessions.filter((session) => {
        const section = sectionMap.get(session.sectionId)
        if (termKey && section && !sectionInTerm(section.semester, termKey)) return false
        if (subjectId && section?.subjectId !== subjectId) return false
        if (sectionId && session.sectionId !== sectionId) return false
        if (course && section?.course !== course) return false
        if (mode && session.mode !== mode) return false
        if (room && session.room !== room) return false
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
    [sessions, sectionMap, allSubjects, termKey, subjectId, sectionId, course, mode, room, from, to, q],
  )

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const session of matching) {
      const key = deriveSessionStatus(session)
      counts[key] = (counts[key] ?? 0) + 1
    }
    return counts
  }, [matching])

  const filteredSessions = useMemo(
    () => sortSessions(status ? matching.filter((session) => deriveSessionStatus(session) === status) : matching, sort),
    [matching, status, sort],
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

  const termSections = useMemo(
    () => allSections.filter((section) => sectionInTerm(section.semester, termKey)),
    [allSections, termKey],
  )

  const subjectOptions = useMemo(
    () =>
      allSubjects
        .filter((subject) => termSections.length === 0 || termSections.some((section) => section.subjectId === subject.id))
        .map((subject) => ({ value: subject.id, label: `${subject.name} (${subject.code})` })),
    [allSubjects, termSections],
  )

  const sectionOptions = useMemo(
    () =>
      termSections
        .filter((section) => (!subjectId || section.subjectId === subjectId) && (!course || section.course === course))
        .map((section) => {
          const subject = allSubjects.find((item) => item.id === section.subjectId)
          return {
            value: section.id,
            label: `${formatSectionHeading(section)}${subject ? ` · ${subject.code}` : ''}`,
          }
        })
        .sort((left, right) => left.label.localeCompare(right.label)),
    [termSections, allSubjects, subjectId, course],
  )

  const distinct = (values: Array<string | undefined>) =>
    [...new Set(values.filter((value): value is string => Boolean(value)))]
      .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
      .map((value) => ({ value, label: value }))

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

  const definitions: FilterDefinition[] = [
    {
      kind: 'select',
      id: 'session-term',
      label: 'Term',
      main: true,
      value: term,
      options: termOptions(termChoices, currentTermKey ?? termChoices[0]?.key ?? null),
      onChange: (value) => filters.setFilters({ term: value, sectionId: '' }),
    },
    {
      kind: 'select',
      id: 'session-section',
      label: 'Section',
      main: true,
      value: sectionId,
      allLabel: 'All sections',
      options: sectionOptions,
      onChange: (value) => filters.setFilter('sectionId', value),
    },
    {
      kind: 'date',
      id: 'session-date',
      label: 'Date',
      main: true,
      from,
      to,
      onChange: (range) => filters.setFilters(range),
    },
    {
      kind: 'select',
      id: 'session-subject',
      label: 'Subject',
      value: subjectId,
      allLabel: 'All subjects',
      options: subjectOptions,
      onChange: (value) => filters.setFilters({ subjectId: value, sectionId: '' }),
    },
    {
      kind: 'select',
      id: 'session-course',
      label: 'Course',
      value: course,
      allLabel: 'All courses',
      options: distinct(termSections.map((section) => section.course)),
      onChange: (value) => filters.setFilters({ course: value, sectionId: '' }),
    },
    {
      kind: 'select',
      id: 'session-mode',
      label: 'Mode',
      value: mode,
      allLabel: 'Face to face and online',
      options: [
        { value: 'in_person', label: 'Face to face' },
        { value: 'online', label: 'Online' },
      ],
      onChange: (value) => filters.setFilter('mode', value),
    },
    {
      kind: 'select',
      id: 'session-room',
      label: 'Room',
      value: room,
      allLabel: 'All rooms',
      options: distinct(sessions.map((session) => session.room)),
      onChange: (value) => filters.setFilter('room', value),
    },
  ]
  const chips = activeFilters(definitions)

  const handleActivate = (sessionId: string) => {
    router.push(`/faculty/sessions/${sessionId}`)
  }

  const handleClassForm = async (session: Session) => {
    if (exportingKey) return
    setExportingKey(`${session.id}:form`)
    try {
      await downloadClassMonitoringForm(session.id, session.date)
      addNotification('success', 'Monitoring form downloaded', 'The Class Monitoring Form PDF has been saved.')
    } catch (error) {
      addNotification('error', 'Download failed', describeMutationError(error))
    } finally {
      setExportingKey(null)
    }
  }

  /** The actions beside a row's one main button. */
  const rowActions = (session: Session, sessionStatus: SessionListStatus): RowAction[] => {
    if (sessionStatus === 'completed') {
      return [
        {
          label: 'Export attendance CSV',
          icon: <FileDown />,
          disabled: Boolean(exportingKey),
          onSelect: () => void handleExportSession(session, 'csv'),
        },
        {
          label: 'Export attendance PDF',
          icon: <FileText />,
          disabled: Boolean(exportingKey),
          onSelect: () => void handleExportSession(session, 'pdf'),
        },
        {
          label: 'Class monitoring form',
          icon: <ClipboardList />,
          disabled: Boolean(exportingKey),
          onSelect: () => void handleClassForm(session),
        },
      ]
    }
    return user?.role === 'teacher' && canReschedule(session)
      ? [
          { label: 'Reschedule', icon: <CalendarClock />, onSelect: () => setRescheduling(session) },
          ...(session.mode !== 'online' && session.roomId
            ? [{ label: 'Swap rooms', icon: <ArrowLeftRight />, onSelect: () => setSwapping(session) }]
            : []),
          { label: 'Cancel class', icon: <CalendarX />, onSelect: () => setCancelling(session) },
        ]
      : []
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

  if (!user) return <PageLoading />

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
      <Sidebar user={user} onLogout={handleLogout} />

      <main className="min-w-0 flex-1">
        <div className="page-shell">
          <PageHeader
            title="Sessions"
            description="Class meetings and their attendance."
            actions={
              user.role === 'teacher' ? (
                <Button asChild data-tour="faculty-new-session">
                  <Link href={createSessionHref(sectionId)}>
                    <Plus className="w-4 h-4" />
                    New Session
                  </Link>
                </Button>
              ) : null
            }
          />

          {user.role === 'teacher' ? (
            <RoomSwapPanel
              refreshKey={swapKey}
              onChanged={() => {
                // A swap changes the rooms of two classes: read the list again.
                void api.getSessions().then(setSessions).catch(() => undefined)
              }}
            />
          ) : null}

          {sectionId ? (
            <section
              aria-label="Active section context"
              className="mb-4 flex flex-col gap-3 border border-maroon/30 bg-maroon/5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-golden/30 dark:bg-golden/5"
            >
              <div className="flex items-start gap-3">
                <Layers className="mt-0.5 h-4 w-4 shrink-0 text-maroon dark:text-golden" aria-hidden="true" />
                <div>
                  <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">Section context</p>
                  <p className="mt-0.5 text-sm font-bold text-foreground">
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
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-600 transition-colors hover:text-maroon dark:text-zinc-400 dark:hover:text-golden"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    Section detail
                  </Link>
                ) : null}
                <Link
                  href={clearSectionHref}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-maroon transition-colors hover:underline dark:text-golden"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear section
                </Link>
              </div>
            </section>
          ) : null}

          <StatusTabs
            label="Session status"
            className="mb-3"
            value={status}
            onChange={(value) => filters.setFilter('status', value)}
            tabs={[
              { value: '', label: 'All', count: loaded ? matching.length : undefined },
              ...STATUS_ORDER.map((key) => ({
                value: key,
                label: SESSION_STATUS_LABELS[key],
                count: loaded ? (statusCounts[key] ?? 0) : undefined,
              })),
            ]}
          />

          <FilterToolbar
            label="Session filters"
            search={{
              id: 'session-search',
              value: q,
              onChange: (value) => filters.setFilter('q', value),
              placeholder: 'Subject, section, room or date',
            }}
            filters={definitions}
            onClearAll={filters.clearAll}
          />

          <ResultsBar
            shown={filteredSessions.length}
            total={sessions.length}
            noun="session"
            busy={(!loaded && !error) || !termsReady}
            sort={{
              id: 'session-sort',
              value: sort,
              options: SESSION_SORT_OPTIONS,
              onChange: (value) => filters.setFilter('sort', value),
            }}
          />

          {error ? (
            <div role="alert" className="mb-6 border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
              {error}
            </div>
          ) : null}

          {Object.entries(grouped)
            .map(([subjectName, group]) => {
              const subject = allSubjects.find((s) => s.id === group.subjectId)
              return (
                <Card key={subjectName} className="reveal mb-6 border-t-4 border-t-maroon dark:border-t-golden">
                  <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 bg-[linear-gradient(90deg,rgba(123,17,19,0.07),rgba(123,17,19,0)_62%)] pb-3 dark:bg-[linear-gradient(90deg,rgba(255,223,0,0.08),rgba(255,223,0,0)_62%)]">
                    <div className="flex min-w-0 items-center gap-3">
                      {subject ? <CodeTile code={subject.code} /> : null}
                      <CardTitle className="min-w-0 text-lg">{subjectName}</CardTitle>
                    </div>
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
                                    <span className="flex items-center gap-3">
                                      <DateTile date={session.date} today={session.date === formatCampusDate()} className="max-sm:hidden" />
                                      <span className="font-semibold">{formatDisplayDate(session.date)}</span>
                                    </span>
                                    {session.isRescheduled && session.rescheduledFromDate ? (
                                      <span className="mt-0.5 block text-xs font-medium text-maroon dark:text-golden">
                                        Rescheduled from {shortDate(session.rescheduledFromDate)}
                                        {session.originalScheduleTime ? `, ${session.originalScheduleTime}` : ''}
                                      </span>
                                    ) : null}
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-3 sm:px-6 text-zinc-600 dark:text-zinc-400">
                                    {formatTimeRange(session.startTime, session.endTime)}
                                  </td>
                                  <td className="px-3 py-3 sm:px-6 text-zinc-600 dark:text-zinc-400 text-xs">
                                    {session.room || '\u2014'}
                                  </td>
                                  <td className="px-3 py-3 sm:px-6">
                                    <SessionStatusPill status={sessionStatus} label={SESSION_STATUS_LABELS[sessionStatus]} />
                                  </td>
                                  <td className="px-3 py-3 sm:px-6 text-right">
                                    <div className="flex items-center justify-end gap-2">
                                      <Button
                                        size="sm"
                                        variant={user.role === 'teacher' && sessionStatus !== 'completed' && !session.isActive ? 'default' : 'outline'}
                                        onClick={(e) => {
                                          e.stopPropagation()
                                          handleActivate(session.id)
                                        }}
                                        onKeyDown={(e) => e.stopPropagation()}
                                      >
                                        {user.role === 'teacher' && !session.isActive && sessionStatus !== 'completed' ? 'Activate' : 'Open'}
                                      </Button>
                                      <RowMenu
                                        label={`More actions for the session on ${session.date}`}
                                        actions={rowActions(session, sessionStatus)}
                                      />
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
            <div className="mb-8 flex flex-wrap items-center justify-between gap-3 border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
              <PaginationBar
                page={safePage}
                totalPages={totalPages}
                totalItems={filteredSessions.length}
                pageSize={pageSize}
                itemName="sessions"
                onPageChange={setPage}
                showNumbers
                className="flex-1 border-t-0"
              />
              <label htmlFor="session-page-size" className="flex items-center gap-2 px-4 py-2 text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                Per page
                <select
                  id="session-page-size"
                  value={size || PAGE_SIZES[0]}
                  onChange={(event) => filters.setFilter('size', event.target.value === PAGE_SIZES[0] ? '' : event.target.value)}
                  className="h-9 border border-zinc-300 bg-white px-2 text-sm text-foreground dark:border-zinc-700 dark:bg-zinc-900"
                >
                  {PAGE_SIZES.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          {!loaded && !error ? (
            <div role="status" data-tour-loading>
              <span className="sr-only">Loading</span>
              <RowsSkeleton rows={5} />
            </div>
          ) : null}

          {!loaded || filteredSessions.length > 0 ? null : sessions.length === 0 ? (
            <div className="text-center py-16 text-zinc-500 dark:text-zinc-400">
              <p className="text-lg mb-2">No sessions yet</p>
              <p className="text-sm">Sessions will appear here once subjects have scheduled meetings.</p>
            </div>
          ) : (
            <NoMatches
              things="sessions"
              active={chips}
              search={q}
              term={termName}
              onClearAll={filters.clearAll}
              onAllTerms={() => filters.setFilter('term', 'all')}
            />
          )}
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
      {swapping ? (
        <SwapRoomDialog
          session={swapping}
          label={`${swapping.subjectName}, ${getSectionLabel(swapping.sectionId)}`}
          onClose={() => setSwapping(null)}
          onRequested={() => {
            setSwapping(null)
            setSwapKey((key) => key + 1)
            addNotification('success', 'Swap requested', 'Nothing changes until the other professor accepts.')
          }}
        />
      ) : null}
      {cancelling ? (
        <CancelSessionDialog
          session={cancelling}
          label={`${cancelling.subjectName}, ${getSectionLabel(cancelling.sectionId)}`}
          onClose={() => setCancelling(null)}
          onCancelled={(id) => {
            setSessions((current) => current.filter((item) => item.id !== id))
            setCancelling(null)
          }}
        />
      ) : null}
    </div>
  )
}

export default function SessionsPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <SessionsContent />
    </Suspense>
  )
}

