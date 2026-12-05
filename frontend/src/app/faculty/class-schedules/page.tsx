'use client'

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, BookOpen, ChevronRight, Clock, DoorOpen, Download, FileUp, Loader2, Plus, Users } from 'lucide-react'
import { formatCampusDate } from '@polycheck/shared'
import type {
  CalendarEvent,
  ProfessorSchedule,
  ScheduleClassInput,
  SchedulePreview,
  SchedulePreviewRequest,
  ScheduleProfessor,
  ScheduledClass,
  Subject,
  User,
} from '@polycheck/shared'
import { formatTimeRange } from '@polycheck/shared/utils'
import { api, ApiHttpError, requestUserLogout } from '@/lib/api-client'
import { isInstitutionAdmin } from '@/lib/admin-users'
import { Sidebar } from '@/components/layout/sidebar'
import { Monogram } from '@/components/visual/visual'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { FilterToolbar } from '@/components/list/FilterToolbar'
import { NoMatches, PageHeader, ResultsBar, StatusTabs, SummaryStrip } from '@/components/list/ListParts'
import { PaginationBar } from '@/components/ui/pagination-bar'
import { MonthCalendar } from '@/components/schedules/MonthCalendar'
import { WeekTimetable } from '@/components/schedules/WeekTimetable'
import { ScheduledClassTable } from '@/components/schedules/ScheduledClassTable'
import { findClashes, monthRange, weeklyHours } from '@/lib/schedule-calendar'
import { SchedulePreviewDialog } from '@/components/schedules/SchedulePreviewDialog'
import { ScheduleClassDialog } from '@/components/schedules/ScheduleClassDialog'
import { useUrlFilters } from '@/lib/hooks/use-url-filters'
import { useTerms } from '@/lib/hooks/use-terms'
import { activeFilters, termOptions, termQuery, type FilterDefinition } from '@/lib/list-filters'
import { matchesQuery } from '@/lib/list-search'
import { useNotifications } from '@/lib/notifications'
import { describeMutationError } from '@/lib/run-mutation'
import { SCHEDULE_TEMPLATE_PATH, readScheduleFile, toPreviewRequest } from '@/lib/schedule-upload'
import { signedInAs, isSuperAdmin } from '@/lib/signed-in'
import { PageLoading } from '@/components/layout/PageLoading'
import { useRemembered } from '@/lib/remembered'
import { RowsSkeleton } from '@/components/visual/visual'

const FILTER_SCHEMA = {
  term: { defaultValue: '' },
  professorId: { defaultValue: '' },
  course: { defaultValue: '' },
  section: { defaultValue: '' },
  subjectId: { defaultValue: '' },
  day: { defaultValue: '', allowed: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] },
  room: { defaultValue: '' },
  q: { defaultValue: '' },
  view: { defaultValue: '', allowed: ['week', 'classes'] },
} as const

const PROFESSORS_PER_PAGE = 12
const CLASHES_SHOWN = 4

const distinct = (values: string[]) =>
  [...new Set(values.filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map((value) => ({ value, label: value }))

function ClassSchedulesContent() {
  const router = useRouter()
  const { addNotification } = useNotifications()
  const filters = useUrlFilters(FILTER_SCHEMA)
  const { term, professorId, course, section, subjectId, day, room, q, view } = filters.values
  const { terms, currentTermKey, ready: termsReady } = useTerms()

  const [user, setUser] = useState<User | null>(signedInAs<User>(isSuperAdmin))
  const [professors, setProfessors] = useRemembered<ScheduleProfessor[] | null>('class-schedules:professors', null)
  const [schedule, setSchedule] = useState<ProfessorSchedule | null>(null)
  const [subjects, setSubjects] = useState<Subject[]>([])
  const [roomNames, setRoomNames] = useState<string[]>([])
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)

  const [managed, setManaged] = useState<boolean | null>(null)
  const [switching, setSwitching] = useState(false)

  const fileInput = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState(false)
  const [upload, setUpload] = useState<{ request: SchedulePreviewRequest; preview: SchedulePreview; fileName: string } | null>(null)
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const [classForm, setClassForm] = useState<{ editing: ScheduledClass | null } | null>(null)

  const today = formatCampusDate()
  const [month, setMonth] = useState(() => today.slice(0, 7))
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [eventsLoading, setEventsLoading] = useState(false)
  const [professorPage, setProfessorPage] = useState(1)
  const [allClashes, setAllClashes] = useState(false)

  useEffect(() => {
    const current = api.getCurrentUser()
    if (!current || current.role !== 'super_admin') {
      router.replace('/faculty')
      return
    }
    setUser(current)
  }, [router])

  // Department administrators may look; only the institution administrator changes schedules.
  const canEdit = user
    ? isInstitutionAdmin({ role: user.role, scope: (user as User & { scope?: string | null }).scope })
    : false

  useEffect(() => {
    if (!user) return
    void Promise.resolve()
      .then(() => api.getScheduleMode())
      .then((mode) => setManaged(mode.adminManaged))
      .catch(() => setManaged(null))
    void Promise.resolve()
      .then(() => api.getSubjects())
      .then(setSubjects)
      .catch(() => undefined)
    void Promise.resolve()
      .then(() => api.getRooms())
      .then((rooms) => setRoomNames(rooms.map((item) => item.code)))
      .catch(() => undefined)
  }, [user, version])

  useEffect(() => {
    if (!user || !termsReady) return
    let active = true
    setError('')
    api
      .getScheduleProfessors(termQuery(term))
      .then((result) => active && setProfessors(result))
      .catch((cause) => active && setError(describeMutationError(cause, 'Professors could not load.')))
    return () => {
      active = false
    }
  }, [user, termsReady, term, version, setProfessors])

  useEffect(() => {
    setSchedule(null)
    if (!user || !professorId) return
    let active = true
    api
      .getProfessorSchedule(professorId, termQuery(term))
      .then((result) => active && setSchedule(result))
      .catch((cause) => active && setError(describeMutationError(cause, 'The schedule could not load.')))
    return () => {
      active = false
    }
  }, [user, professorId, term, version])

  // What really happened in the month on screen, to lay over the weekly classes.
  useEffect(() => {
    setEvents([])
    if (!user || !professorId) return
    let active = true
    setEventsLoading(true)
    const { startDate, endDate } = monthRange(month)
    Promise.resolve()
      .then(() => api.getProfessorCalendar(professorId, startDate, endDate))
      .then((result) => active && setEvents(result))
      .catch((cause) => active && setError(describeMutationError(cause, 'The class meetings could not load.')))
      .finally(() => active && setEventsLoading(false))
    return () => {
      active = false
    }
  }, [user, professorId, month, version])

  useEffect(() => setProfessorPage(1), [q, term])
  useEffect(() => setAllClashes(false), [professorId, term])

  const reload = useCallback(() => setVersion((value) => value + 1), [])
  const selected = professors?.find((item) => item.id === professorId)
  const professorName = schedule?.professor.fullName ?? selected?.fullName ?? ''
  const termLabel = terms.find((item) => item.key === (term && term !== 'all' ? term : currentTermKey))?.label ?? ''

  const classes = useMemo(() => schedule?.classes ?? [], [schedule])
  const shown = useMemo(
    () =>
      classes.filter(
        (item) =>
          (!course || item.course === course) &&
          (!section || item.section === section) &&
          (!subjectId || item.subjectId === subjectId) &&
          (!day || item.meetings.some((meeting) => meeting.day === day)) &&
          (!room || item.meetings.some((meeting) => meeting.room === room)) &&
          matchesQuery(q, [item.subjectCode, item.subjectName, `${item.course} ${item.section}`, ...item.meetings.map((m) => m.room)]),
      ),
    [classes, course, section, subjectId, day, room, q],
  )
  const shownProfessors = useMemo(
    () => (professors ?? []).filter((item) => matchesQuery(q, [item.fullName, item.email])),
    [professors, q],
  )
  const professorPages = Math.max(1, Math.ceil(shownProfessors.length / PROFESSORS_PER_PAGE))
  const professorsOnPage = shownProfessors.slice(
    (Math.min(professorPage, professorPages) - 1) * PROFESSORS_PER_PAGE,
    Math.min(professorPage, professorPages) * PROFESSORS_PER_PAGE,
  )
  const clashes = useMemo(() => findClashes(classes), [classes])
  const clashing = useMemo(
    () => new Set(clashes.flatMap((clash) => [clash.first.sectionId, clash.second.sectionId])),
    [clashes],
  )
  const roomsUsed = useMemo(
    () => new Set(classes.flatMap((item) => item.meetings.map((meeting) => meeting.room)).filter(Boolean)).size,
    [classes],
  )

  const definitions: FilterDefinition[] = [
    {
      kind: 'select',
      id: 'schedule-term',
      label: 'Term',
      main: true,
      value: term,
      options: termOptions(terms, currentTermKey),
      onChange: (value) => filters.setFilter('term', value),
    },
    {
      kind: 'select',
      id: 'schedule-professor',
      label: 'Professor',
      main: true,
      value: professorId,
      allLabel: 'All professors',
      options: (professors ?? []).map((item) => ({ value: item.id, label: item.fullName })),
      onChange: (value) => filters.setFilters({ professorId: value, course: '', section: '', subjectId: '', day: '', room: '', q: '' }),
    },
    ...(professorId
      ? ([
          { kind: 'select', id: 'schedule-course', label: 'Course', main: true, value: course, allLabel: 'All courses', options: distinct(classes.map((c) => c.course)), onChange: (value) => filters.setFilter('course', value) },
          { kind: 'select', id: 'schedule-section', label: 'Section', value: section, allLabel: 'All sections', options: distinct(classes.map((c) => c.section)), onChange: (value) => filters.setFilter('section', value) },
          {
            kind: 'select', id: 'schedule-subject', label: 'Subject', value: subjectId, allLabel: 'All subjects',
            options: [...new Map(classes.map((c) => [c.subjectId, { value: c.subjectId, label: `${c.subjectCode} · ${c.subjectName}` }])).values()],
            onChange: (value) => filters.setFilter('subjectId', value),
          },
          { kind: 'select', id: 'schedule-day', label: 'Day', value: day, allLabel: 'Any day', options: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((value) => ({ value, label: value })), onChange: (value) => filters.setFilter('day', value) },
          { kind: 'select', id: 'schedule-room', label: 'Room', value: room, allLabel: 'Any room', options: distinct(classes.flatMap((c) => c.meetings.map((m) => m.room))), onChange: (value) => filters.setFilter('room', value) },
        ] satisfies FilterDefinition[])
      : []),
  ]
  const chips = activeFilters(definitions)
  const clearFilters = () => filters.setFilters({ term: '', course: '', section: '', subjectId: '', day: '', room: '', q: '' })

  const pickFile = async (file: File | undefined) => {
    if (!file || !professorId) return
    setReading(true)
    setError('')
    setNotice('')
    try {
      const request = toPreviewRequest(professorId, await readScheduleFile(file))
      const preview = await api.previewClassSchedule(request)
      setUpload({ request, preview, fileName: file.name })
    } catch (cause) {
      setError(describeMutationError(cause, 'The file could not be checked.'))
    } finally {
      setReading(false)
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  const showTerm = (key: string) => filters.setFilter('term', key && key !== currentTermKey ? key : '')

  const saveUpload = async () => {
    if (!upload || saving) return
    setSaving(true)
    setNotice('')
    try {
      const result = await api.saveClassSchedule({ ...upload.request, checksum: upload.preview.checksum })
      addNotification(
        'success',
        'Class schedule saved',
        `${result.added} added, ${result.changed} changed. ${professorName} can see them now.`,
      )
      showTerm(upload.preview.term.key)
      setUpload(null)
      reload()
    } catch (cause) {
      if (cause instanceof ApiHttpError && cause.code === 'schedule_preview_changed') {
        // Show what saving would do now, and let the administrator decide again.
        try {
          const preview = await api.previewClassSchedule(upload.request)
          setUpload({ ...upload, preview })
          setNotice(cause.message)
        } catch (again) {
          setNotice(describeMutationError(again))
        }
      } else {
        setNotice(describeMutationError(cause, 'The schedule could not be saved.'))
      }
    } finally {
      setSaving(false)
    }
  }

  const submitClass = async (input: ScheduleClassInput) => {
    const editing = classForm?.editing
    await (editing ? api.editScheduledClass(editing.sectionId, input) : api.addScheduledClass(input))
    const owner = professorName || professors?.find((item) => item.id === input.teacherId)?.fullName || 'The professor'
    addNotification('success', editing ? 'Class updated' : 'Class added', `${owner}’s schedule is saved.`)
    setClassForm(null)
    reload()
  }

  const removeClass = async (item: ScheduledClass) => {
    const students = item.studentCount
      ? ` Its list of ${item.studentCount} student${item.studentCount === 1 ? '' : 's'} is removed too.`
      : ''
    if (!window.confirm(`Remove ${item.subjectCode} ${item.course} ${item.section} from ${professorName}?${students}`)) return
    try {
      await api.removeScheduledClass(item.sectionId)
      addNotification('success', 'Class removed', `${item.subjectCode} ${item.course} ${item.section} was removed.`)
      reload()
    } catch (cause) {
      addNotification('error', 'Not removed', describeMutationError(cause))
    }
  }

  const changeMode = async (next: boolean) => {
    const message = next
      ? 'Turn on? Professors will see classes read-only: they can no longer add subjects or create, edit or delete sections, on the website or the app.'
      : 'Turn off? Professors will be able to add subjects and create, edit and delete their own sections again.'
    if (!window.confirm(message)) return
    setSwitching(true)
    try {
      await api.setSetting('admin_managed_schedules', next ? 'true' : 'false')
      setManaged(next)
      addNotification('success', 'Saved', next ? 'The office now manages class schedules.' : 'Professors can manage their own classes again.')
    } catch (cause) {
      addNotification('error', 'Not saved', describeMutationError(cause))
    } finally {
      setSwitching(false)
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
            title={professorId && professorName ? professorName : 'Class Schedules'}
            description={
              professorId
                ? [schedule?.professor.email ?? selected?.email, termLabel || 'All terms'].filter(Boolean).join(' · ')
                : 'Upload each professor’s schedule. PolyCheck then monitors the classes.'
            }
            back={professorId ? { href: '/faculty/class-schedules', label: 'All professors' } : undefined}
            actions={
              <>
                <Button variant="outline" asChild>
                  <a href={SCHEDULE_TEMPLATE_PATH} download="class-schedule-template.xlsx">
                    <Download className="h-4 w-4" />
                    Download template
                  </a>
                </Button>
                {canEdit ? (
                  <>
                    <Button variant="outline" onClick={() => setClassForm({ editing: null })}>
                      <Plus className="h-4 w-4" />
                      Add class
                    </Button>
                    <input
                      ref={fileInput}
                      type="file"
                      accept=".xlsx"
                      className="sr-only"
                      aria-label="Schedule file"
                      tabIndex={-1}
                      onChange={(event) => void pickFile(event.target.files?.[0])}
                    />
                    <Button
                      onClick={() => fileInput.current?.click()}
                      disabled={!professorId || reading}
                      title={professorId ? undefined : 'Choose a professor first'}
                    >
                      {reading ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" /> : <FileUp className="h-4 w-4" />}
                      {reading ? 'Checking…' : 'Upload schedule'}
                    </Button>
                  </>
                ) : null}
              </>
            }
          />

          {managed !== null ? (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border border-zinc-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="min-w-0 flex-1">
                <p id="schedule-mode-label" className="text-sm font-bold text-foreground">
                  {managed ? 'The office manages class schedules' : 'Professors can still manage their own classes'}
                </p>
                <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                  {managed
                    ? 'Professors see their classes read-only. Class lists, class codes, officers and attendance stay with them.'
                    : 'Upload and check the schedules first, then turn this on so professors see them read-only.'}
                </p>
              </div>
              <Switch
                checked={managed}
                disabled={!canEdit || switching}
                onCheckedChange={(next) => void changeMode(next)}
                aria-labelledby="schedule-mode-label"
              />
            </div>
          ) : null}

          <FilterToolbar
            label="Schedule filters"
            search={{
              id: 'schedule-search',
              value: q,
              onChange: (value) => filters.setFilter('q', value),
              placeholder: professorId ? 'Subject, section or room' : 'Professor name or email',
            }}
            filters={definitions}
            onClearAll={professorId ? clearFilters : () => filters.setFilters({ term: '', q: '' })}
          />

          {error ? (
            <p role="alert" className="mt-3 border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200">
              {error}
            </p>
          ) : null}

          {!professorId ? (
            <>
              <ResultsBar shown={shownProfessors.length} total={professors?.length} noun="professor" busy={!professors} />
              {!professors ? (
                error ? null : <RowsSkeleton rows={4} />
              ) : shownProfessors.length === 0 ? (
                <p className="border border-dashed border-zinc-300 px-4 py-10 text-center text-sm text-zinc-500 dark:border-zinc-700">
                  {professors.length === 0 ? 'Add professor accounts in User Management first.' : 'No professor matches this search.'}
                </p>
              ) : (
                <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                  {professorsOnPage.map((item) => (
                    <li key={item.id} className="min-w-0">
                      <button
                        type="button"
                        onClick={() => filters.setFilters({ professorId: item.id, q: '' })}
                        className="lift-card group flex h-full w-full items-center gap-3 border border-zinc-200 border-t-[3px] border-t-maroon bg-white bg-[linear-gradient(180deg,rgba(123,17,19,0.04),rgba(123,17,19,0)_60%)] p-3 text-left dark:border-zinc-800 dark:border-t-golden/60 dark:bg-zinc-900"
                      >
                        <Monogram name={item.fullName} className="h-12 w-12" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-bold text-foreground">{item.fullName}</span>
                          <span className="block truncate text-xs text-zinc-500 dark:text-zinc-400">{item.email}</span>
                          <span
                            className={`mt-1 inline-block px-1.5 py-0.5 text-xs font-bold ${
                              item.classCount
                                ? 'bg-maroon text-white dark:bg-golden dark:text-maroon-dark'
                                : 'border border-amber-600/50 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {item.classCount ? `${item.classCount} class${item.classCount === 1 ? '' : 'es'}` : 'No classes yet'}
                          </span>
                        </span>
                        <ChevronRight className="h-4 w-4 shrink-0 text-zinc-300 transition-all group-hover:translate-x-0.5 group-hover:text-maroon dark:text-zinc-600 dark:group-hover:text-golden" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {shownProfessors.length > PROFESSORS_PER_PAGE ? (
                <PaginationBar
                  className="mt-3"
                  page={Math.min(professorPage, professorPages)}
                  totalPages={professorPages}
                  totalItems={shownProfessors.length}
                  pageSize={PROFESSORS_PER_PAGE}
                  itemName="professors"
                  onPageChange={setProfessorPage}
                  showNumbers
                />
              ) : null}
            </>
          ) : (
            <>
              <div className="mt-3">
                <SummaryStrip
                  label="This professor’s week"
                  figures={[
                    { label: 'Classes', value: schedule ? classes.length : '—', caption: 'One subject for one section', icon: <BookOpen />, hero: true },
                    { label: 'Hours a week', value: schedule ? weeklyHours(classes) : '—', caption: `${classes.reduce((sum, item) => sum + item.meetings.length, 0)} weekly meetings`, icon: <Clock /> },
                    { label: 'Students', value: schedule ? classes.reduce((sum, item) => sum + item.studentCount, 0) : '—', caption: 'Across all sections', icon: <Users /> },
                    { label: 'Rooms used', value: schedule ? roomsUsed : '—', icon: <DoorOpen /> },
                    {
                      label: 'Time overlaps',
                      value: schedule ? clashes.length : '—',
                      caption: clashes.length ? 'Check these classes' : 'No class overlaps another',
                      tone: clashes.length ? 'text-amber-700 dark:text-amber-400' : undefined,
                      icon: <AlertTriangle />,
                    },
                  ]}
                />
              </div>

              {clashes.length > 0 ? (
                <div role="note" className="mt-3 border border-amber-400 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-100">
                  <p className="flex items-center gap-2 font-bold">
                    <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {clashes.length} time {clashes.length === 1 ? 'overlap' : 'overlaps'}: this professor is scheduled in two classes at once.
                  </p>
                  <ul className="mt-1.5 grid gap-x-6 gap-y-1 xl:grid-cols-2">
                    {(allClashes ? clashes : clashes.slice(0, CLASHES_SHOWN)).map((clash) => (
                      <li key={`${clash.day}-${clash.first.sectionId}-${clash.second.sectionId}-${clash.first.startTime}`}>
                        <b>{clash.day}</b> {clash.first.label} ({formatTimeRange(clash.first.startTime, clash.first.endTime)}) and {clash.second.label} (
                        {formatTimeRange(clash.second.startTime, clash.second.endTime)})
                      </li>
                    ))}
                  </ul>
                  {clashes.length > CLASHES_SHOWN ? (
                    <button type="button" onClick={() => setAllClashes((value) => !value)} className="mt-1.5 text-xs font-bold underline underline-offset-2">
                      {allClashes ? 'Show fewer' : `Show all ${clashes.length}`}
                    </button>
                  ) : null}
                </div>
              ) : null}

              <div className="mt-4 flex flex-wrap items-end justify-between gap-2">
                <StatusTabs
                  label="Schedule view"
                  value={view}
                  onChange={(value) => filters.setFilter('view', value)}
                  tabs={[
                    { value: '', label: 'Month' },
                    { value: 'week', label: 'Week' },
                    { value: 'classes', label: 'Classes', count: shown.length },
                  ]}
                />
              </div>

              <div className="mt-3">
                {!schedule ? (
                  <div role="status">
                    <span className="sr-only">Loading the schedule…</span>
                    <RowsSkeleton rows={4} />
                  </div>
                ) : classes.length === 0 ? (
                  <div className="border border-dashed border-zinc-300 px-4 py-10 text-center dark:border-zinc-700">
                    <p className="font-heading text-lg font-bold">No classes{termLabel ? ` in ${termLabel}` : ''}</p>
                    <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                      Download the template, fill in {professorName || 'the professor'}’s classes, then upload it.
                    </p>
                  </div>
                ) : shown.length === 0 ? (
                  <NoMatches things="classes" active={chips.filter((chip) => !['schedule-term', 'schedule-professor'].includes(chip.key))} search={q} onClearAll={clearFilters} />
                ) : view === 'week' ? (
                  <WeekTimetable classes={shown} />
                ) : view === 'classes' ? (
                  <ScheduledClassTable
                    classes={shown}
                    clashing={clashing}
                    canEdit={canEdit}
                    showTerm={term === 'all'}
                    onEdit={(item) => setClassForm({ editing: item })}
                    onRemove={(item) => void removeClass(item)}
                  />
                ) : (
                  <MonthCalendar classes={shown} events={events} month={month} today={today} onMonth={setMonth} loading={eventsLoading} />
                )}
              </div>
            </>
          )}
        </div>
      </main>

      <SchedulePreviewDialog
        preview={upload?.preview ?? null}
        fileName={upload?.fileName ?? ''}
        saving={saving}
        notice={notice}
        onSave={() => void saveUpload()}
        onClose={() => {
          setUpload(null)
          setNotice('')
        }}
      />
      {classForm ? (
        <ScheduleClassDialog
          teacherId={professorId}
          professorName={professorName}
          professors={professors}
          editing={classForm.editing}
          termLabel={termLabel}
          subjects={subjects}
          rooms={roomNames}
          onSubmit={submitClass}
          onClose={() => setClassForm(null)}
        />
      ) : null}
    </div>
  )
}

export default function ClassSchedulesPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <ClassSchedulesContent />
    </Suspense>
  )
}
