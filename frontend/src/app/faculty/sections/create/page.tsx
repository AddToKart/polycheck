'use client'

import { Suspense, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { BookOpen, GraduationCap, MapPin, CalendarDays, Plus, X, Search, Repeat } from 'lucide-react'
import { api, requestUserLogout } from '@/lib/api-client'
import { describeMutationError, useRunMutation } from '@/lib/run-mutation'
import { ErrorDisplay } from '@/lib/hooks'
import { CAMPUS_COURSES, campusCourseName, weeklyScheduleIssue } from '@polycheck/shared'
import { formatTimeRange } from '@polycheck/shared/utils'
import type { User, Subject } from '@polycheck/shared'
import { PageHeader } from '@/components/list/ListParts'
import { Sidebar } from '@/components/layout/sidebar'
import { useScheduleMode } from '@/lib/hooks/use-schedule-mode'
import { ManagedByOffice } from '@/components/schedules/ManagedByOffice'
import { SubjectCatalogBrowser, useSubjectCatalog } from '@/components/subjects/SubjectCatalogBrowser'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RoomSelect, type RoomValue } from '@/components/rooms/RoomSelect'
import { nextOccurrenceDate } from '@/lib/session-slots'
import { signedInAs, isTeacher } from '@/lib/signed-in'
import { PageLoading } from '@/components/layout/PageLoading'

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const
const SEMESTERS = [
  '1st Semester',
  '2nd Semester',
  'Summer',
] as const

/** Sentinel option that swaps the catalog select for a free-text course code. */
const CUSTOM_COURSE_OPTION = '__custom__'
const SELECT_CLASS =
  'flex h-10 w-full rounded-none border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/30 focus-visible:border-maroon'

function getCurrentAY() {
  const now = new Date()
  const y = now.getFullYear()
  const m = now.getMonth()
  return m >= 6 ? `${y}-${y + 1}` : `${y - 1}-${y}`
}

interface ScheduleEntry {
  day: string
  startTime: string
  endTime: string
  room?: string
  roomId?: string
}

/** Searchable subject catalog for teachers who arrived without a deep link. */
function SubjectPicker({ onPick }: { onPick: (subject: Subject) => void }) {
  const catalog = useSubjectCatalog()

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-zinc-800 dark:text-zinc-100">
          <Search className="w-5 h-5 text-maroon dark:text-golden" />
          Pick a subject
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Subjects come from the institution catalog. Not in the list?{' '}
          <Link href="/faculty/subjects/create" className="font-bold text-maroon underline-offset-2 hover:underline dark:text-golden">
            Create it
          </Link>
          . You can use it right away.
        </p>
        <SubjectCatalogBrowser
          idPrefix="subject-picker"
          subjects={catalog.subjects}
          state={catalog.state}
          onRetry={catalog.retry}
          renderAction={(subject) => (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-11 rounded-none sm:min-h-9"
              aria-label={`Use this subject: ${subject.code} ${subject.name}`}
              onClick={() => onPick(subject)}
            >
              Use this subject
            </Button>
          )}
        />
      </CardContent>
    </Card>
  )
}

function CreateSectionForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const subjectIdParam = searchParams.get('subjectId')
  const [user, setUser] = useState<User | null>(signedInAs<User>(isTeacher))
  const adminManaged = useScheduleMode()
  const [subject, setSubject] = useState<Subject | null>(null)
  // Teachers arriving without a deep link start at the catalog picker.
  const [pickerOpen, setPickerOpen] = useState(!subjectIdParam)
  const [section, setSection] = useState('')
  const [roomValue, setRoomValue] = useState<RoomValue>({})
  const [courseSelection, setCourseSelection] = useState('')
  const [customCourse, setCustomCourse] = useState('')
  // Continue straight into the class-list import once the section exists.
  const [importRoster, setImportRoster] = useState(false)
  const [semester, setSemester] = useState(`1st Semester AY ${getCurrentAY()}`)
  const [schedule, setSchedule] = useState<ScheduleEntry[]>([])
  const [currentDay, setCurrentDay] = useState('Mon')
  const [currentStartTime, setCurrentStartTime] = useState('09:00')
  const [currentEndTime, setCurrentEndTime] = useState('10:30')
  const [currentScheduleRoom, setCurrentScheduleRoom] = useState<RoomValue>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const { run, isPending } = useRunMutation()
  const submitting = isPending('create')

  useEffect(() => {
    const cu = api.getCurrentUser()
    if (!cu || cu.role !== 'teacher') {
      router.push(cu?.role === 'super_admin' ? '/faculty/subjects' : '/')
      return
    }
    setUser(cu)
  }, [router])

  // Deep links (`?subjectId=`) keep loading the subject exactly as before.
  useEffect(() => {
    if (!subjectIdParam) {
      setLoadError(null)
      return
    }
    let active = true
    const fn = async () => {
      setLoadError(null)
      try {
        const subj = await api.getSubject(subjectIdParam)
        if (!subj) {
          router.push('/faculty/subjects')
          return
        }
        if (active) setSubject(subj)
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
  }, [subjectIdParam, router, reloadKey])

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

  if (!user) return <PageLoading />

  const isCustomCourse = courseSelection === CUSTOM_COURSE_OPTION
  const resolvedCourse = (isCustomCourse ? customCourse : courseSelection).trim()
  const selectedCourseName = campusCourseName(resolvedCourse)
  const defaultRoom = roomValue.room?.trim() ?? ''

  const handleAddSchedule = () => {
    if (!currentDay || !currentStartTime || !currentEndTime) return
    // A meeting that is not a real class time, or overlaps one already added, is refused here, before the server.
    const issue = weeklyScheduleIssue([
      ...schedule,
      { day: currentDay, startTime: currentStartTime, endTime: currentEndTime },
    ])
    if (issue) {
      setFormError(issue)
      return
    }
    setFormError(null)
    const entryRoom = currentScheduleRoom.room?.trim()
    setSchedule([
      ...schedule,
      {
        day: currentDay,
        startTime: currentStartTime,
        endTime: currentEndTime,
        ...(currentScheduleRoom.roomId
          ? { roomId: currentScheduleRoom.roomId, room: entryRoom || undefined }
          : entryRoom
            ? { room: entryRoom }
            : {}),
      },
    ])
    setCurrentScheduleRoom({})
  }

  const handleRemoveSchedule = (index: number) => {
    setSchedule(schedule.filter((_, i) => i !== index))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!subject || !section || !defaultRoom || !semester || schedule.length === 0 || !resolvedCourse) return
    setFormError(null)
    await run(
      'create',
      () =>
        api.createSection({
          subjectId: subject.id,
          section,
          course: resolvedCourse,
          room: defaultRoom,
          ...(roomValue.roomId ? { roomId: roomValue.roomId } : {}),
          schedule: schedule.map((s) => ({
            day: s.day,
            startTime: s.startTime,
            endTime: s.endTime,
            room: s.room || undefined,
            ...(s.roomId ? { roomId: s.roomId } : {}),
          })),
          semester,
        }),
      {
        errorTitle: 'Could not create section',
        onError: (error) => {
          setFormError(describeMutationError(error, 'Unable to create the section. Please check the details.'))
        },
        onSuccess: (created) => {
          // Optionally continue straight into the class-list import for the new section.
          router.push(
            importRoster && created?.id
              ? `/faculty/sections/${created.id}?importRoster=1`
              : '/faculty/subjects/' + subject.id,
          )
        },
      },
    )
  }

  const handleLogout = () => {
    void requestUserLogout().then((outcome) => {
      if (outcome.loggedOut) router.push('/')
    })
  }

  if (adminManaged) {
    return (
      <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
        <Sidebar user={user} onLogout={handleLogout} backHref="/faculty/subjects" backLabel="Back to Subjects" />
        <main className="min-w-0 flex-1 p-4 sm:p-8">
          <div className="mx-auto max-w-2xl">
            <ManagedByOffice />
          </div>
        </main>
      </div>
    )
  }

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
      <Sidebar
        user={user}
        onLogout={handleLogout}
        backHref={subject ? `/faculty/subjects/${subject.id}` : '/faculty/subjects'}
        backLabel={subject ? 'Back to Subject' : 'Back to Subjects'}
      />

      <main className="min-w-0 flex-1">
        <div className="page-shell">
          <PageHeader
            back={{ href: subject ? `/faculty/subjects/${subject.id}` : '/faculty/subjects', label: 'Back to subjects' }}
            title="Create Section"
            description="One class of a subject: its course, where it meets and when."
          />

          <form onSubmit={handleSubmit} className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2 [&>.span-all]:xl:col-span-2">
            {/* Parent Subject: catalog picker, or the deep-linked subject. */}
            {pickerOpen || !subject ? (
              <div className="span-all">
              <SubjectPicker
                onPick={(picked) => {
                  setSubject(picked)
                  setPickerOpen(false)
                  setLoadError(null)
                }}
              />
              </div>
            ) : (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-zinc-800 dark:text-zinc-100">
                    <BookOpen className="w-5 h-5 text-maroon" />
                    Subject
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-sm font-bold text-zinc-800 dark:text-zinc-200">
                    {subject.name}{' '}
                    <span className="font-mono text-zinc-500 dark:text-zinc-400">({subject.code})</span>
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setPickerOpen(true)
                      setSubject(null)
                    }}
                    className="text-xs font-medium text-maroon underline-offset-2 hover:underline dark:text-golden"
                  >
                    Choose a different subject
                  </button>
                </CardContent>
              </Card>
            )}

            {subject ? (
              <>
                {/* Course */}
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-zinc-800 dark:text-zinc-100">
                      <GraduationCap className="w-5 h-5 text-maroon" />
                      Course
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      Two sections can share a subject while belonging to different programs, so the
                      course is shown anywhere the section is identified.
                    </p>
                    <div className="space-y-2">
                      <Label htmlFor="course">Course</Label>
                      <select
                        id="course"
                        value={courseSelection}
                        onChange={(e) => setCourseSelection(e.target.value)}
                        className={SELECT_CLASS}
                        required
                      >
                        <option value="">Select a course...</option>
                        {CAMPUS_COURSES.map((course) => (
                          <option key={course.code} value={course.code}>
                            {course.code} — {course.name}
                          </option>
                        ))}
                        <option value={CUSTOM_COURSE_OPTION}>Other — specify manually</option>
                      </select>
                    </div>

                    {isCustomCourse ? (
                      <div className="space-y-2">
                        <Label htmlFor="custom-course">Custom course code</Label>
                        <Input
                          id="custom-course"
                          value={customCourse}
                          onChange={(e) => setCustomCourse(e.target.value)}
                          placeholder="e.g. BSIT"
                          maxLength={30}
                          required
                        />
                        <p className="text-xs text-zinc-500 dark:text-zinc-400">
                          Stored exactly as typed (trimmed), up to 30 characters. Course heads cannot be
                          assigned to a course that is not in the list above.
                        </p>
                      </div>
                    ) : courseSelection ? (
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        {courseSelection} · {selectedCourseName}
                      </p>
                    ) : null}
                  </CardContent>
                </Card>

                {/* Section Details */}
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-zinc-800 dark:text-zinc-100">
                      <MapPin className="w-5 h-5 text-maroon" />
                      Section Details
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-5">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label htmlFor="section">Section</Label>
                        <Input
                          id="section"
                          value={section}
                          onChange={(e) => setSection(e.target.value)}
                          placeholder="e.g. A"
                          required
                        />
                      </div>
                      <RoomSelect
                        id="room"
                        label="Room"
                        value={roomValue}
                        onChange={setRoomValue}
                        required
                        hint="Pick a catalog room to see when it is free; free text is stored exactly as typed."
                      />
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="semester">Semester</Label>
                      <select
                        id="semester"
                        value={semester}
                        onChange={(e) => setSemester(e.target.value)}
                        className="flex h-10 w-full rounded-none border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/30 focus-visible:border-maroon"
                        required
                      >
                        {SEMESTERS.map((sem) => (
                          <option key={sem} value={`${sem} AY ${getCurrentAY()}`}>
                            {sem} AY {getCurrentAY()}
                          </option>
                        ))}
                      </select>
                    </div>
                  </CardContent>
                </Card>

                {/* Schedule Builder */}
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-zinc-800 dark:text-zinc-100">
                      <CalendarDays className="w-5 h-5 text-maroon" />
                      Schedule
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-5">
                    {/* Schedule Entry Form */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
                      <div className="space-y-2">
                        <Label>Day</Label>
                        <select
                          value={currentDay}
                          onChange={(e) => setCurrentDay(e.target.value)}
                          className="flex h-10 w-full rounded-none border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/30 focus-visible:border-maroon"
                        >
                          {DAYS.map((d) => (
                            <option key={d} value={d}>{d}</option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-2">
                        <Label>Start</Label>
                        <Input type="time" value={currentStartTime} onChange={(e) => setCurrentStartTime(e.target.value)} />
                      </div>
                      <div className="space-y-2">
                        <Label>End</Label>
                        <Input type="time" value={currentEndTime} onChange={(e) => setCurrentEndTime(e.target.value)} />
                      </div>
                      <Button type="button" variant="default" size="sm" className="rounded-none h-10 w-full col-span-2 sm:col-span-1" onClick={handleAddSchedule}>
                        <Plus className="w-4 h-4 mr-1" /> Add
                      </Button>
                    </div>

                    <div className="border border-zinc-200 dark:border-zinc-700 p-4">
                      <p className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-zinc-500 dark:text-zinc-400">
                        <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
                        Room for this meeting (optional)
                      </p>
                      <RoomSelect
                        id="schedule-room"
                        label={`Room on ${currentDay} (${nextOccurrenceDate(currentDay)})`}
                        value={currentScheduleRoom}
                        onChange={setCurrentScheduleRoom}
                        date={nextOccurrenceDate(currentDay)}
                        startTime={currentStartTime}
                        endTime={currentEndTime}
                      />
                    </div>

                    {/* Schedule List */}
                    {schedule.length > 0 ? (
                      <div className="space-y-2">
                        {schedule.map((entry, i) => (
                          <div
                            key={`${entry.day}-${entry.startTime}-${entry.endTime}-${i}`}
                            className="flex flex-wrap items-center justify-between gap-2 border border-zinc-200 dark:border-zinc-700 px-4 py-3 bg-white dark:bg-zinc-800/50"
                          >
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                              <span className="font-bold text-maroon dark:text-golden uppercase w-10">{entry.day}</span>
                              <span className="text-zinc-700 dark:text-zinc-300">
                                {formatTimeRange(entry.startTime, entry.endTime)}
                              </span>
                              {entry.room && (
                                <span className="text-zinc-500 dark:text-zinc-400 text-xs">({entry.room})</span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRemoveSchedule(i)}
                              className="inline-flex min-h-11 min-w-11 items-center justify-center p-1 text-zinc-400 hover:text-red-500 transition-colors md:min-h-0 md:min-w-0"
                            >
                              <X className="w-4 h-5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs uppercase tracking-widest text-zinc-400 text-center py-4">
                        No schedule entries added yet
                      </p>
                    )}
                  </CardContent>
                </Card>

                <div className="span-all space-y-4">
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  A secure enrollment code will be generated by the server and shown on the new section page.
                </p>

                <label className="flex items-start gap-2 text-sm text-zinc-700 dark:text-zinc-300">
                  <input
                    type="checkbox"
                    className="mt-1 h-4 w-4 accent-maroon"
                    checked={importRoster}
                    onChange={(event) => setImportRoster(event.target.checked)}
                  />
                  <span>
                    Import the class list next
                    <span className="block text-xs text-zinc-500 dark:text-zinc-400">
                      Upload the master list (Excel or CSV) for this section right after it is created. Students need an
                      account first — your administrator imports those.
                    </span>
                  </span>
                </label>

                {formError ? (
                  <div role="alert" className="border-l-4 border-red-500 bg-red-50 px-4 py-3 text-sm text-red-800 dark:bg-red-950/30 dark:text-red-300">
                    {formError}
                  </div>
                ) : null}

                {/* Actions */}
                <div className="flex flex-wrap items-center gap-3">
                  <Button type="submit" disabled={!section || !defaultRoom || schedule.length === 0 || !resolvedCourse || submitting}>
                    {submitting ? 'Creating…' : 'Create Section'}
                  </Button>
                  <Button variant="ghost" asChild>
                    <Link href={subject ? `/faculty/subjects/${subject.id}` : '/faculty/subjects'}>Cancel</Link>
                  </Button>
                </div>
                </div>
              </>
            ) : null}
          </form>
        </div>
      </main>
    </div>
  )
}

export default function CreateSectionPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <CreateSectionForm />
    </Suspense>
  )
}
