'use client'

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Download, FileUp, Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import type {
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
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { FilterToolbar } from '@/components/list/FilterToolbar'
import { NoMatches, PageHeader, ResultsBar } from '@/components/list/ListParts'
import { RowMenu } from '@/components/list/RowMenu'
import { SchedulePreviewDialog } from '@/components/schedules/SchedulePreviewDialog'
import { ScheduleClassDialog } from '@/components/schedules/ScheduleClassDialog'
import { WeeklyClasses } from '@/components/schedules/WeeklyClasses'
import { useUrlFilters } from '@/lib/hooks/use-url-filters'
import { useTerms } from '@/lib/hooks/use-terms'
import { activeFilters, termOptions, termQuery, type FilterDefinition } from '@/lib/list-filters'
import { matchesQuery } from '@/lib/list-search'
import { useNotifications } from '@/lib/notifications'
import { describeMutationError } from '@/lib/run-mutation'
import { SCHEDULE_TEMPLATE_PATH, readScheduleFile, toPreviewRequest } from '@/lib/schedule-upload'

const FILTER_SCHEMA = {
  term: { defaultValue: '' },
  professorId: { defaultValue: '' },
  course: { defaultValue: '' },
  section: { defaultValue: '' },
  subjectId: { defaultValue: '' },
  day: { defaultValue: '', allowed: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] },
  room: { defaultValue: '' },
  q: { defaultValue: '' },
} as const

const meetingText = (meeting: ScheduledClass['meetings'][number]) =>
  `${meeting.day} ${formatTimeRange(meeting.startTime, meeting.endTime)}${meeting.room ? ` · ${meeting.room}` : ''}`

const distinct = (values: string[]) =>
  [...new Set(values.filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map((value) => ({ value, label: value }))

function ClassSchedulesContent() {
  const router = useRouter()
  const { addNotification } = useNotifications()
  const filters = useUrlFilters(FILTER_SCHEMA)
  const { term, professorId, course, section, subjectId, day, room, q } = filters.values
  const { terms, currentTermKey, ready: termsReady } = useTerms()

  const [user, setUser] = useState<User | null>(null)
  const [professors, setProfessors] = useState<ScheduleProfessor[] | null>(null)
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
  }, [user, termsReady, term, version])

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
    addNotification('success', editing ? 'Class updated' : 'Class added', `${professorName}’s schedule is saved.`)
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

  if (!user) return null

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
      <Sidebar user={user} onLogout={handleLogout} />
      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-6xl p-4 sm:p-6">
          <PageHeader
            title="Class Schedules"
            description="Upload each professor’s schedule. PolyCheck then monitors the classes."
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
            onClearAll={() => filters.setFilters({ term: '', professorId: '', course: '', section: '', subjectId: '', day: '', room: '', q: '' })}
          />

          {error ? (
            <p role="alert" className="mt-3 border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200">
              {error}
            </p>
          ) : null}

          {!professorId ? (
            <>
              <ResultsBar shown={shownProfessors.length} total={professors?.length} noun="professor" busy={!professors} />
              <ul className="divide-y divide-zinc-200 border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
                {shownProfessors.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => filters.setFilters({ professorId: item.id, q: '' })}
                      className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left hover:bg-zinc-50 focus-visible:bg-zinc-50 dark:hover:bg-zinc-800 dark:focus-visible:bg-zinc-800"
                    >
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-foreground">{item.fullName}</span>
                        <span className="block break-all text-xs text-zinc-500 dark:text-zinc-400">{item.email}</span>
                      </span>
                      <span className={item.classCount ? 'text-sm text-foreground' : 'text-sm font-semibold text-amber-800 dark:text-amber-300'}>
                        {item.classCount ? `${item.classCount} class${item.classCount === 1 ? '' : 'es'}` : 'No classes yet'}
                      </span>
                    </button>
                  </li>
                ))}
                {professors && shownProfessors.length === 0 ? (
                  <li className="px-4 py-8 text-center text-sm text-zinc-500">
                    {professors.length === 0 ? 'Add professor accounts in User Management first.' : 'No professor matches this search.'}
                  </li>
                ) : null}
              </ul>
            </>
          ) : (
            <>
              <ResultsBar
                shown={shown.length}
                total={classes.length}
                noun="class"
                plural="classes"
                busy={!schedule}
                actions={
                  canEdit ? (
                    <Button variant="outline" size="sm" onClick={() => setClassForm({ editing: null })}>
                      <Plus className="h-4 w-4" />
                      Add class
                    </Button>
                  ) : null
                }
              />
              {schedule && classes.length === 0 ? (
                <div className="border border-dashed border-zinc-300 px-4 py-10 text-center dark:border-zinc-700">
                  <p className="font-heading text-lg font-bold">No classes{termLabel ? ` in ${termLabel}` : ''}</p>
                  <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                    Download the template, fill in {professorName || 'the professor'}’s classes, then upload it.
                  </p>
                </div>
              ) : schedule && shown.length === 0 ? (
                <NoMatches things="classes" active={chips.filter((chip) => !['schedule-term', 'schedule-professor'].includes(chip.key))} search={q} onClearAll={clearFilters} />
              ) : (
                <>
                  <WeeklyClasses classes={shown} />
                  <ul className="mt-3 divide-y divide-zinc-200 border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
                    {shown.map((item) => (
                      <li key={item.sectionId} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                        <div className="min-w-0 flex-1 basis-64">
                          <p className="text-sm font-bold text-foreground">
                            {item.subjectCode} · {item.course} {item.section}
                          </p>
                          <p className="text-sm text-zinc-700 dark:text-zinc-300">{item.subjectName}</p>
                          <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                            {item.meetings.map(meetingText).join(' · ') || 'No meeting times'}
                          </p>
                          <p className="text-xs text-zinc-500">
                            {item.studentCount} student{item.studentCount === 1 ? '' : 's'}
                            {term === 'all' ? ` · ${item.semester}` : ''}
                          </p>
                        </div>
                        {canEdit ? (
                          <div className="flex gap-2">
                            <Button variant="outline" size="sm" onClick={() => setClassForm({ editing: item })}>
                              <Pencil className="h-3.5 w-3.5" />
                              Edit
                            </Button>
                            <RowMenu
                              label={`More actions for ${item.subjectCode} ${item.course} ${item.section}`}
                              actions={[
                                {
                                  label: 'Remove class',
                                  icon: <Trash2 />,
                                  destructive: true,
                                  disabled: item.hasHistory,
                                  title: item.hasHistory ? 'A class with meetings or attendance on record is kept' : undefined,
                                  onSelect: () => void removeClass(item),
                                },
                              ]}
                            />
                          </div>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </>
              )}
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
    <Suspense fallback={null}>
      <ClassSchedulesContent />
    </Suspense>
  )
}
