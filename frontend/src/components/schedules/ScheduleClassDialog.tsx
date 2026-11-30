'use client'

import { useState, type FormEvent } from 'react'
import { Loader2 } from 'lucide-react'
import {
  CAMPUS_COURSES,
  type DayOfWeek,
  type ScheduleClassInput,
  type ScheduledClass,
  type Subject,
} from '@polycheck/shared'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { SEMESTERS, termInputFrom } from '@/lib/schedule-upload'

const DAYS: DayOfWeek[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

interface MeetingForm {
  day: string
  startTime: string
  endTime: string
  room: string
}

const EMPTY_MEETING: MeetingForm = { day: '', startTime: '', endTime: '', room: '' }
const isBlank = (meeting: MeetingForm) => Object.values(meeting).every((value) => !value)

const selectClass =
  'h-10 w-full border border-zinc-300 bg-white px-2 text-sm text-foreground dark:border-zinc-700 dark:bg-zinc-900'
const labelClass = 'mb-1 block text-xs font-semibold text-zinc-600 dark:text-zinc-400'

interface Props {
  teacherId: string
  professorName: string
  /** The class being edited, or null to add one. */
  editing: ScheduledClass | null
  termLabel: string
  subjects: Subject[]
  rooms: string[]
  onSubmit: (input: ScheduleClassInput) => Promise<void>
  onClose: () => void
}

/** Adds or edits one class by hand. The server applies the same checks as an upload. */
export function ScheduleClassDialog({ teacherId, professorName, editing, termLabel, subjects, rooms, onSubmit, onClose }: Props) {
  const [term, setTerm] = useState(() => termInputFrom(editing?.semester ?? termLabel))
  const [subjectCode, setSubjectCode] = useState(editing?.subjectCode ?? '')
  const [subjectTitle, setSubjectTitle] = useState(editing?.subjectName ?? '')
  const [course, setCourse] = useState(editing?.course ?? '')
  const [section, setSection] = useState(editing?.section ?? '')
  const [meetings, setMeetings] = useState<MeetingForm[]>(() => {
    const current = (editing?.meetings ?? []).slice(0, 2).map((meeting) => ({ ...meeting }))
    return [current[0] ?? { ...EMPTY_MEETING }, current[1] ?? { ...EMPTY_MEETING }]
  })
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState('')

  const known = subjects.find((subject) => subject.code.toLowerCase() === subjectCode.trim().toLowerCase())
  const locked = Boolean(editing?.hasHistory)
  const termFixed = Boolean(editing)

  const setMeeting = (index: number, patch: Partial<MeetingForm>) =>
    setMeetings((current) => current.map((meeting, at) => (at === index ? { ...meeting, ...patch } : meeting)))

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const filled = meetings.filter((meeting, index) => index === 0 || !isBlank(meeting))
    setSaving(true)
    setProblem('')
    try {
      await onSubmit({
        teacherId,
        term,
        row: {
          row: 1,
          subjectCode: subjectCode.trim(),
          subjectTitle: (known?.name ?? subjectTitle).trim(),
          courseSection: `${course} ${section.trim()}`.trim(),
          meetings: filled,
        },
      })
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The class could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-h-[92vh] w-[95vw] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? 'Edit class' : 'Add class'}</DialogTitle>
          <DialogDescription>{professorName}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className={labelClass} htmlFor="class-semester">Semester</label>
              <select id="class-semester" className={selectClass} value={term.semester} disabled={termFixed} required onChange={(e) => setTerm({ ...term, semester: e.target.value })}>
                <option value="">Choose</option>
                {SEMESTERS.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </div>
            <div>
              <label className={labelClass} htmlFor="class-year">School year</label>
              <Input id="class-year" value={term.schoolYear} disabled={termFixed} required pattern="\d{4}-\d{4}" placeholder="2026-2027" onChange={(e) => setTerm({ ...term, schoolYear: e.target.value })} />
            </div>
            <div>
              <label className={labelClass} htmlFor="class-code">Subject code</label>
              <Input id="class-code" list="class-code-list" value={subjectCode} disabled={Boolean(editing)} required maxLength={30} onChange={(e) => setSubjectCode(e.target.value)} />
              <datalist id="class-code-list">
                {subjects.map((subject) => <option key={subject.id} value={subject.code}>{subject.name}</option>)}
              </datalist>
            </div>
            <div>
              <label className={labelClass} htmlFor="class-title">Subject title</label>
              <Input id="class-title" value={known?.name ?? subjectTitle} disabled={Boolean(known) || Boolean(editing)} required maxLength={200} onChange={(e) => setSubjectTitle(e.target.value)} />
              {subjectCode.trim() && !known && !editing ? <p className="mt-1 text-xs text-zinc-500">This adds a new subject to the catalog.</p> : null}
            </div>
            <div>
              <label className={labelClass} htmlFor="class-course">Course</label>
              <select id="class-course" className={selectClass} value={course} disabled={locked && Boolean(editing?.course)} required onChange={(e) => setCourse(e.target.value)}>
                <option value="">Choose</option>
                {CAMPUS_COURSES.map((item) => <option key={item.code} value={item.code}>{item.code} — {item.name}</option>)}
              </select>
            </div>
            <div>
              <label className={labelClass} htmlFor="class-section">Section</label>
              <Input id="class-section" value={section} disabled={locked} required maxLength={30} placeholder="4-1" onChange={(e) => setSection(e.target.value)} />
            </div>
          </div>
          {locked ? <p className="text-xs text-zinc-600 dark:text-zinc-400">This class has meetings on record, so its section cannot be changed.</p> : null}

          <datalist id="class-room-list">
            {rooms.map((room) => <option key={room} value={room} />)}
          </datalist>
          {meetings.map((meeting, index) => (
            <fieldset key={index} className="border border-zinc-200 p-3 dark:border-zinc-800">
              <legend className="px-1 text-sm font-semibold">
                {index === 0 ? 'First meeting' : 'Second meeting (leave blank if the class meets once)'}
              </legend>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label className={labelClass} htmlFor={`meeting-${index}-day`}>Day</label>
                  <select id={`meeting-${index}-day`} className={selectClass} value={meeting.day} required={index === 0} onChange={(e) => setMeeting(index, { day: e.target.value })}>
                    <option value="">—</option>
                    {DAYS.map((day) => <option key={day} value={day}>{day}</option>)}
                  </select>
                </div>
                <div>
                  <label className={labelClass} htmlFor={`meeting-${index}-start`}>Start</label>
                  <Input id={`meeting-${index}-start`} type="time" value={meeting.startTime} required={index === 0} onChange={(e) => setMeeting(index, { startTime: e.target.value })} />
                </div>
                <div>
                  <label className={labelClass} htmlFor={`meeting-${index}-end`}>End</label>
                  <Input id={`meeting-${index}-end`} type="time" value={meeting.endTime} required={index === 0} onChange={(e) => setMeeting(index, { endTime: e.target.value })} />
                </div>
                <div>
                  <label className={labelClass} htmlFor={`meeting-${index}-room`}>Room (optional)</label>
                  <Input id={`meeting-${index}-room`} list="class-room-list" value={meeting.room} maxLength={100} onChange={(e) => setMeeting(index, { room: e.target.value })} />
                </div>
              </div>
            </fieldset>
          ))}

          {problem ? (
            <p role="alert" className="border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200">
              {problem}
            </p>
          ) : null}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" /> : null}
              {saving ? 'Saving…' : editing ? 'Save changes' : 'Add class'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
