'use client'

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { Plus, ArrowLeft, ArrowRight, ArrowLeftRight, CalendarClock, ChevronDown, ClipboardList, CloudOff, MapPin, Video, FileDown, FileText, Layers, RefreshCw, X, CalendarX } from 'lucide-react'
import { api, ApiHttpError, requestUserLogout, type SessionListData } from '@/lib/api-client'
import { formatCampusDate, formatDateTime, type User, type Session, type Subject, type Section } from '@polycheck/shared'
import { formatDisplayDate, formatSectionHeading, formatTimeRange, listTerms } from '@polycheck/shared/utils'
import { Sidebar } from '@/components/layout/sidebar'
import { Button } from '@/components/ui/button'
import { SessionStatusPill } from '@/components/sessions/SessionStatusPill'
import { CodeTile } from '@/components/visual/visual'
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
  // Empty shows today and what is coming; past classes are one tab away.
  status: { defaultValue: '', allowed: ['active', 'scheduled', 'completed', 'rescheduled', 'all'] },
  from: { defaultValue: '' },
  to: { defaultValue: '' },
  q: { defaultValue: '' },
  sort: { defaultValue: '', allowed: ['newest', 'oldest', 'upcoming', 'subject'] },
  size: { defaultValue: '', allowed: ['25', '50'] },
} as const

// A moved class is still scheduled: it shows under Scheduled with a "Moved" note (`?status=rescheduled` from old
// links reads as Scheduled too).
const STATUS_ORDER: SessionListStatus[] = ['active', 'scheduled', 'completed']
const listStatusOf = (session: Session): SessionListStatus => {
  const status = deriveSessionStatus(session)
  return status === 'rescheduled' ? 'scheduled' : status
}

const shortDate = (date: string) => formatDisplayDate(date, { year: false })

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** A small date block: month over day, so a row stays one line tall. */
function MiniDate({ date, today, quiet }: { date: string; today: boolean; quiet: boolean }) {
  const [year, month, day] = date.split('-').map(Number)
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]
  return (
    <span className="flex items-center gap-2.5">
      <span
        aria-hidden="true"
        className={`flex w-10 shrink-0 flex-col items-center border py-0.5 leading-none ${
          today
            ? 'border-golden bg-golden text-maroon-dark'
            : quiet
              ? 'border-zinc-200 text-zinc-500 dark:border-zinc-700 dark:text-zinc-400'
              : 'border-maroon/30 bg-maroon/[0.06] text-maroon dark:border-golden/30 dark:bg-golden/10 dark:text-golden'
        }`}
      >
        <span className="text-[9px] font-bold tracking-wider">{MONTHS[month - 1]}</span>
        <span className="font-heading text-base font-bold">{day}</span>
      </span>
      <span className={`text-sm ${quiet ? 'text-zinc-500 dark:text-zinc-400' : 'font-semibold text-foreground'}`}>
        <span className="sr-only">{formatDisplayDate(date)}</span>
        <span aria-hidden="true">
          {today ? 'Today' : weekday}
          <span className="max-sm:hidden">{year !== new Date().getFullYear() ? ` · ${year}` : ''}</span>
        </span>
      </span>
    </span>
  )
}

/** Says on every row whether the class meets in a room or online. */
function ModeTag({ online, quiet }: { online: boolean; quiet: boolean }) {
  return (
    <span
      data-testid="session-mode"
      className={`ml-2.5 inline-flex items-center gap-1 px-1.5 py-0.5 align-middle text-[11px] font-bold ${
        online
          ? 'bg-sky-50 text-sky-800 ring-1 ring-inset ring-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:ring-sky-900'
          : 'bg-maroon/[0.06] text-maroon ring-1 ring-inset ring-maroon/20 dark:bg-golden/10 dark:text-golden dark:ring-golden/30'
      } ${quiet ? 'opacity-75' : ''}`}
    >
      {online ? <Video className="h-3 w-3" aria-hidden="true" /> : <MapPin className="h-3 w-3" aria-hidden="true" />}
      {online ? 'Online' : 'Face to face'}
    </span>
  )
}

/** Tracks the browser's online state, which flips at once when the network goes away. */
function useOnline() {
  const [online, setOnline] = useState(true)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false)
    update()
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  return online
}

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
  const online = useOnline()
  /** `saved`: the list on screen came from this device, not the server. */
  const [source, setSource] = useState<'live' | 'saved'>('live')
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
  const freshArrived = useRef(false)
  // Whether this visit started with the list already in memory (an earlier visit in this tab).
  const [startedWithData] = useState(loaded)

  useEffect(() => {
    setPage(1)
  }, [term, subjectId, sectionId, course, mode, room, status, from, to, q, sort, size])

  const apply = useCallback(
    (data: SessionListData) => {
      setAllSubjects(data.subjects)
      setAllSections(data.sections)
      setSessions(data.sessions)
      setSavedAt(data.savedAt)
    },
    [setAllSections, setAllSubjects, setSessions],
  )

  /**
   * The saved copy on this device first, so the list appears at once even offline, then the server's answer.
   * A weak connection gives up after a few seconds and keeps the saved copy on screen.
   */
  const load = useCallback(async (term?: string | null) => {
    setRefreshing(true)
    const fresh = api.fetchSessionList(term).then(
      (data) => {
        freshArrived.current = true
        apply(data)
        setSource('live')
        setError('')
      },
      (cause: unknown) => {
        if (cause instanceof ApiHttpError && cause.status < 500) {
          setError(cause.message)
          return
        }
        setSource('saved')
      },
    )
    if (!startedWithData) {
      const saved = await api.getSavedSessionList()
      if (saved && !freshArrived.current) {
        apply(saved)
        setSource('saved')
      }
    }
    await fresh
    if (!freshArrived.current) {
      // Nothing from the server: make sure the page stops loading even with nothing saved.
      const saved = await api.getSavedSessionList()
      if (saved) apply(saved)
      else setSessions((current) => current)
    }
    setRefreshing(false)
  }, [apply, setSessions, startedWithData])

  useEffect(() => {
    const cu = api.getCurrentUser()
    if (!cu || (cu.role !== 'teacher' && cu.role !== 'super_admin')) {
      router.push('/')
      return
    }
    setUser(cu)
  }, [router])

  // The server sends only the chosen term's classes, so it is asked once the term list is known, and again when
  // the term changes. The saved copy shows meanwhile.
  const serverTerm = termsReady ? (effectiveTermKey(term, currentTermKey, sectionId) ?? '') : null
  useEffect(() => {
    if (serverTerm === null) return
    void load(serverTerm || null)
  }, [load, serverTerm])

  // Coming back online refreshes the list by itself.
  const wasOnline = useRef(online)
  useEffect(() => {
    if (online && !wasOnline.current && serverTerm !== null) void load(serverTerm || null)
    wasOnline.current = online
  }, [online, load, serverTerm])

  const usingSaved = !online || source === 'saved'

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
      const key = listStatusOf(session)
      counts[key] = (counts[key] ?? 0) + 1
    }
    return counts
  }, [matching])

  // The first tab is today and what is coming, soonest first; past classes are one tab away.
  const upcomingView = status === ''
  const effectiveSort = sort === 'newest' ? '' : sort || (upcomingView ? 'upcoming' : '')
  const filteredSessions = useMemo(
    () =>
      sortSessions(
        status === 'all'
          ? matching
          : upcomingView
            ? matching.filter((session) => listStatusOf(session) !== 'completed')
            : matching.filter((session) => listStatusOf(session) === (status === 'rescheduled' ? 'scheduled' : status)),
        effectiveSort,
      ),
    [matching, status, upcomingView, effectiveSort],
  )
  const upcomingCount = matching.length - (statusCounts.completed ?? 0)

  const totalPages = Math.max(1, Math.ceil(filteredSessions.length / pageSize))
  const safePage = Math.min(page, totalPages)

  const pagedSessions = useMemo(
    () => filteredSessions.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredSessions, safePage, pageSize],
  )

  /** One group per section, in the order its first class appears. */
  const grouped = useMemo(() => {
    const groups = new Map<string, Session[]>()
    for (const session of pagedSessions) {
      const list = groups.get(session.sectionId)
      if (list) list.push(session)
      else groups.set(session.sectionId, [session])
    }
    return [...groups.entries()]
  }, [pagedSessions])

  /** Classes per section across every page, for the section header. */
  const sectionTotals = useMemo(() => {
    const totals = new Map<string, { all: number; upcoming: number }>()
    for (const session of matching) {
      const entry = totals.get(session.sectionId) ?? { all: 0, upcoming: 0 }
      entry.all += 1
      if (listStatusOf(session) !== 'completed') entry.upcoming += 1
      totals.set(session.sectionId, entry)
    }
    return totals
  }, [matching])

  const toggleSection = (id: string) =>
    setCollapsed((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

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
  const rowActions = (session: Session, sessionStatus: SessionListStatus): RowAction[] =>
    rowActionsOnline(session, sessionStatus).map((action) =>
      usingSaved ? { ...action, disabled: true, title: 'Needs a connection to the server' } : action,
    )

  const rowActionsOnline = (session: Session, sessionStatus: SessionListStatus): RowAction[] => {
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
            title="Classes"
            description="Every class meeting and its attendance."
            actions={
              user.role === 'teacher' ? (
                <Button asChild data-tour="faculty-new-session">
                  <Link href={createSessionHref(sectionId)}>
                    <Plus className="w-4 h-4" />
                    New class
                  </Link>
                </Button>
              ) : null
            }
          />

          {usingSaved ? (
            <div
              role="status"
              data-testid="sessions-offline-note"
              className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 border border-golden bg-golden/10 px-4 py-2.5 text-sm text-zinc-800 dark:text-zinc-200"
            >
              <CloudOff className="h-4 w-4 shrink-0 text-maroon dark:text-golden" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <strong>{online ? 'Could not reach the server.' : 'You are offline.'}</strong>{' '}
                {savedAt
                  ? `Showing the classes saved on this device on ${formatDateTime(savedAt)}.`
                  : 'Showing the classes saved on this device.'}{' '}
                You can still open a class and start attendance; rescheduling, room swaps and downloads wait for a connection.
              </span>
              {online ? (
                <Button size="sm" variant="outline" onClick={() => void load(serverTerm || null)} disabled={refreshing}>
                  <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin motion-reduce:animate-none' : ''}`} aria-hidden="true" />
                  Try again
                </Button>
              ) : null}
            </div>
          ) : null}

          {user.role === 'teacher' && online ? (
            <RoomSwapPanel
              refreshKey={swapKey}
              onChanged={() => {
                // A swap changes the rooms of two classes: read the list again.
                void load(serverTerm || null)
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
            value={status === 'rescheduled' ? 'scheduled' : status}
            onChange={(value) => filters.setFilter('status', value)}
            tabs={[
              { value: '', label: 'Upcoming & today', count: loaded ? upcomingCount : undefined },
              ...STATUS_ORDER.map((key) => ({
                value: key,
                label: SESSION_STATUS_LABELS[key],
                count: loaded ? (statusCounts[key] ?? 0) : undefined,
              })),
              { value: 'all', label: 'All', count: loaded ? matching.length : undefined },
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
            noun="class"
            plural="classes"
            busy={(!loaded && !error) || !termsReady || (refreshing && !usingSaved && loaded)}
            sort={{
              id: 'session-sort',
              value: effectiveSort,
              options: SESSION_SORT_OPTIONS,
              // The upcoming tab sorts soonest first unless told otherwise.
              onChange: (value) =>
                filters.setFilter(
                  'sort',
                  upcomingView ? (value === 'upcoming' ? '' : value === '' ? 'newest' : value) : value,
                ),
            }}
          />

          {error ? (
            <div role="alert" className="mb-6 border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
              {error}
            </div>
          ) : null}

          <div className="mb-4 space-y-3">
            {grouped.map(([targetSectionId, sectionSessions]) => {
              const section = sectionMap.get(targetSectionId)
              const subject = section ? allSubjects.find((item) => item.id === section.subjectId) : undefined
              const totals = sectionTotals.get(targetSectionId)
              const isCollapsed = collapsed.has(targetSectionId)
              const today = formatCampusDate()
              return (
                <section
                  key={targetSectionId}
                  aria-label={`${subject?.name ?? sectionSessions[0].subjectName}, ${section ? formatSectionHeading(section) : 'section'}`}
                  className="border border-zinc-200 border-l-[3px] border-l-maroon bg-white dark:border-zinc-800 dark:border-l-golden dark:bg-zinc-900"
                  data-testid="session-section-group"
                >
                  <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-zinc-200 px-3 py-2 dark:border-zinc-800">
                    <button
                      type="button"
                      onClick={() => toggleSection(targetSectionId)}
                      aria-expanded={!isCollapsed}
                      aria-label={`${isCollapsed ? 'Show' : 'Hide'} classes of ${section ? formatSectionHeading(section) : 'this section'}`}
                      className="flex h-8 w-8 shrink-0 items-center justify-center text-zinc-500 hover:bg-zinc-100 hover:text-foreground dark:hover:bg-zinc-800"
                    >
                      <ChevronDown className={`h-4 w-4 transition-transform motion-reduce:transition-none ${isCollapsed ? '-rotate-90' : ''}`} aria-hidden="true" />
                    </button>
                    {subject ? <CodeTile code={subject.code} className="h-8 w-8 text-[9px]" /> : null}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-foreground">
                        {subject?.name ?? sectionSessions[0].subjectName}
                        <span className="font-semibold text-zinc-500 dark:text-zinc-400">
                          {' · '}
                          {section ? formatSectionHeading(section) : 'Unknown section'}
                        </span>
                      </p>
                      <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                        {section?.room ? `Usually ${section.room} · ` : ''}
                        {totals
                          ? `${totals.all} class${totals.all === 1 ? '' : 'es'}, ${totals.upcoming} coming up`
                          : `${sectionSessions.length} classes`}
                      </p>
                    </div>
                    {subject ? (
                      <Link
                        href={sectionContextHref(`/faculty/subjects/${subject.id}/sessions`, '', sectionId)}
                        className="flex items-center gap-1 text-xs font-bold text-maroon hover:underline dark:text-golden"
                      >
                        All sessions <ArrowRight className="h-3 w-3" aria-hidden="true" />
                      </Link>
                    ) : null}
                  </header>
                  {isCollapsed ? null : (
                    <table className="w-full text-sm">
                      <thead className="sr-only">
                        <tr>
                          <th>Date</th>
                          <th>Time</th>
                          <th>Room</th>
                          <th>Status</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sectionSessions.map((session) => {
                          const sessionStatus = listStatusOf(session)
                          const quiet = sessionStatus === 'completed'
                          const otherRoom = session.room && session.room !== section?.room ? session.room : null
                          return (
                            <tr
                              key={session.id}
                              data-testid="session-row"
                              className="cursor-pointer border-b border-zinc-100 last:border-b-0 hover:bg-maroon/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-maroon/40 dark:border-zinc-800 dark:hover:bg-golden/[0.04] dark:focus-visible:ring-golden/40"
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
                              <td className="py-1.5 pl-3 pr-2">
                                <MiniDate date={session.date} today={session.date === today} quiet={quiet} />
                                {session.isRescheduled && session.rescheduledFromDate ? (
                                  <span className="mt-0.5 block text-[11px] font-medium text-maroon dark:text-golden">
                                    Moved from {shortDate(session.rescheduledFromDate)}
                                    {session.originalScheduleTime ? `, ${session.originalScheduleTime}` : ''}
                                  </span>
                                ) : null}
                              </td>
                              <td className={`whitespace-nowrap px-2 py-1.5 ${quiet ? 'text-zinc-500 dark:text-zinc-400' : 'text-zinc-700 dark:text-zinc-300'}`}>
                                {formatTimeRange(session.startTime, session.endTime)}
                                <ModeTag online={session.mode === 'online'} quiet={quiet} />
                              </td>
                              <td className="px-2 py-1.5 text-xs text-zinc-600 max-sm:hidden dark:text-zinc-400">
                                {otherRoom ? (
                                  <span className="font-semibold text-maroon dark:text-golden" title="Not the section's usual room">
                                    {otherRoom}
                                  </span>
                                ) : (
                                  <span className="sr-only">{session.room || 'No room'}</span>
                                )}
                              </td>
                              <td className={`px-2 py-1.5 ${quiet ? 'opacity-75' : ''}`}>
                                <SessionStatusPill status={sessionStatus} label={SESSION_STATUS_LABELS[sessionStatus]} />
                              </td>
                              <td className="py-1.5 pl-2 pr-3 text-right">
                                <div className="flex items-center justify-end gap-1.5">
                                  <Button
                                    size="sm"
                                    className="h-8"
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
                                    className="h-8 w-8"
                                  />
                                </div>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  )}
                </section>
              )
            })}
          </div>

          {upcomingView && loaded && (statusCounts.completed ?? 0) > 0 ? (
            <button
              type="button"
              onClick={() => filters.setFilter('status', 'completed')}
              className="mb-4 flex w-full items-center justify-center gap-2 border border-dashed border-zinc-300 px-4 py-2.5 text-sm font-semibold text-zinc-600 hover:border-maroon hover:text-maroon dark:border-zinc-700 dark:text-zinc-400 dark:hover:border-golden dark:hover:text-golden"
            >
              Show {statusCounts.completed} completed class{statusCounts.completed === 1 ? '' : 'es'}
            </button>
          ) : null}

          {filteredSessions.length > 0 && (
            <div className="mb-8 flex flex-wrap items-center justify-between gap-3 border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
              <PaginationBar
                page={safePage}
                totalPages={totalPages}
                totalItems={filteredSessions.length}
                pageSize={pageSize}
                itemName="classes"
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

          {!loaded || filteredSessions.length > 0 ? null : upcomingView && matching.length > 0 ? (
            <p className="py-10 text-center text-sm text-zinc-500 dark:text-zinc-400">No classes today or coming up.</p>
          ) : sessions.length === 0 ? (
            <div className="text-center py-16 text-zinc-500 dark:text-zinc-400">
              <p className="text-lg mb-2">No classes yet</p>
              <p className="text-sm">Classes appear here once a section has scheduled meetings.</p>
            </div>
          ) : (
            <NoMatches
              things="classes"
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

