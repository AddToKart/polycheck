'use client'

import { useEffect, useRef, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { CalendarCheck, MapPin } from 'lucide-react'
import { api, ApiHttpError, requestUserLogout, type RoomOverlapConflict } from '@/lib/api-client'
import { describeMutationError } from '@/lib/run-mutation'
import { ErrorDisplay } from '@/lib/hooks'
import { formatCampusDate, formatSectionHeading, type User, type Section, type Subject } from '@polycheck/shared'
import { PageHeader } from '@/components/list/ListParts'
import { Sidebar } from '@/components/layout/sidebar'
import MapPicker from '@/components/MapPicker'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { signedInAs, isStudent } from '@/lib/signed-in'
import { PageLoading } from '@/components/layout/PageLoading'
import { RoomSharedDialog } from '@/components/rooms/RoomSharedDialog'

export default function StudentCreateSessionPage() {
  const params = useParams()
  const router = useRouter()
  const id = params.id as string
  const [user, setUser] = useState<User | null>(signedInAs<User>(isStudent))
  const [section, setSection] = useState<Section | null>(null)
  const [subject, setSubject] = useState<Subject | null>(null)

  const [date, setDate] = useState(() => formatCampusDate())
  const [startTime, setStartTime] = useState('09:00')
  const [endTime, setEndTime] = useState('10:30')
  const [room, setRoom] = useState('')
  const [latitude, setLatitude] = useState(14.8697)
  const [longitude, setLongitude] = useState(120.9991)
  const [radius, setRadius] = useState(40)
  const [formError, setFormError] = useState<string | null>(null)
  // Set when the room already has another class: the president is asked once, and the room is never refused.
  const [takenBy, setTakenBy] = useState<RoomOverlapConflict[] | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  // The load effect below initializes times from the schedule matching the date
  // that is current when the section loads. Read the latest date through a ref
  // so later date edits do not re-run the one-time load.
  const dateRef = useRef(date)
  useEffect(() => {
    dateRef.current = date
  }, [date])

  useEffect(() => {
    const cu = api.getCurrentUser()
    if (!cu || cu.role !== 'student') {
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
        const sec = await api.getSection(id)
        if (!sec) {
          throw new Error('This section could not be found.')
        }
        const subj = await api.getSubject(sec.subjectId)
        if (!active) return
        setSection(sec)
        setSubject(subj ?? null)
        setRoom(sec.room || '')
        if (sec.schedule.length > 0) {
          const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
          const currentDay = dayNames[new Date(`${dateRef.current}T00:00:00`).getDay()]
          const matchedSched = sec.schedule.find((s) => s.day === currentDay) ?? sec.schedule[0]
          if (matchedSched) {
            setStartTime(matchedSched.startTime)
            setEndTime(matchedSched.endTime)
          }
        }
      } catch (error) {
        if (active) {
          setLoadError(describeMutationError(error, 'Unable to load this section.'))
        }
      }
    }
    void fn()
    return () => {
      active = false
    }
  }, [id, reloadKey])

    const handleStartTimeChange = (newStartTime: string) => {
    setStartTime(newStartTime)
    if (formError) setFormError(null)
    if (newStartTime && endTime <= newStartTime) {
      const [h, m] = newStartTime.split(':').map(Number)
      if (!isNaN(h) && !isNaN(m)) {
        const totalMinutes = h * 60 + m + 90
        const newH = Math.min(23, Math.floor(totalMinutes / 60))
        const newM = totalMinutes % 60
        const autoEnd = `${String(newH).padStart(2, '0')}:${String(newM).padStart(2, '0')}`
        if (autoEnd > newStartTime) {
          setEndTime(autoEnd)
        }
      }
    }
  }

  const handleEndTimeChange = (newEndTime: string) => {
    setEndTime(newEndTime)
    if (formError) setFormError(null)
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    void submit(false)
  }

  // `confirmedRoom`: the president already saw who else is in the room and chose to use it anyway.
  const submit = async (confirmedRoom: boolean) => {
    if (!section || !subject || !user || submitting) return
    if (endTime <= startTime) {
      setFormError('End time must be after start time.')
      return
    }

    setSubmitting(true)
    setFormError(null)
    try {
      const hasPerm = await api.checkSessionPermission(id, user.id)
      if (!hasPerm) {
        setFormError('Your session creation permission has expired. Ask your professor to grant a new one.')
        return
      }

      const created = await api.createSession({
        sectionId: section.id,
        subjectName: subject.name,
        date,
        startTime,
        endTime,
        room: room || undefined,
        geofence: { latitude, longitude, radiusMeters: radius },
        teacherId: section.teacherId,
        ...(confirmedRoom ? { allowRoomOverlap: true } : {}),
      })
      // Straight to the session, where the president starts it.
      router.push(`/student/subjects/${id}/sessions/${created.id}`)
    } catch (err: unknown) {
      if (err instanceof ApiHttpError && err.code === 'room_conflict' && (err.conflicts?.length ?? 0) > 0) {
        setTakenBy(err.conflicts ?? [])
      } else {
        setFormError(err instanceof Error ? err.message : 'Unable to create session. Please check your inputs.')
      }
    } finally {
      setSubmitting(false)
    }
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

  if (!user || !section) return <PageLoading />

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-zinc-50 dark:bg-brand-black">
      <Sidebar user={{ ...user, email: '' } as any} onLogout={handleLogout} backHref={`/student/subjects/${id}`} backLabel="Back to Subject" />

      <main className="min-w-0 flex-1">
        <div className="page-shell">
          <PageHeader
            back={{ href: `/student/subjects/${id}`, label: 'Back' }}
            title="Create Session"
            description={`${subject?.name ?? ''} · ${formatSectionHeading(section)}`}
          />

          <form onSubmit={handleSubmit} className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <CalendarCheck className="w-5 h-5 text-maroon" />
                  Session Details
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="space-y-2">
                  <Label htmlFor="date">Date</Label>
                  <Input id="date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="startTime">Start Time</Label>
                    <Input id="startTime" type="time" value={startTime} onChange={(e) => handleStartTimeChange(e.target.value)} required />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="endTime">End Time</Label>
                    <Input id="endTime" type="time" value={endTime} onChange={(e) => handleEndTimeChange(e.target.value)} required />
                  </div>
                </div>
                {endTime <= startTime && (
                  <p className="text-xs text-red-600 dark:text-red-400 font-medium">
                    End time must be after start time.
                  </p>
                )}

                <div className="space-y-2">
                  <Label htmlFor="room">Room</Label>
                  <Input id="room" value={room} onChange={(e) => setRoom(e.target.value)} placeholder="e.g. CCIS Lab 3" />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <MapPin className="w-5 h-5 text-maroon" />
                  Geofence
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-zinc-500 dark:text-zinc-400 mb-4">
                  Set the attendance location and radius.
                </p>
                {/*
                  MapPicker is a shared component with no height/controls props.
                  Bound its map surface and let its control row wrap below md;
                  md+ keeps the component's own 350px map and single-line row.
                */}
                <div className="[&>div>div:first-child:not(.fixed)]:h-[240px] sm:[&>div>div:first-child:not(.fixed)]:h-[320px] md:[&>div>div:first-child:not(.fixed)]:h-[350px] max-md:[&>div>div:nth-child(2)]:flex-wrap">
                  <MapPicker
                    latitude={latitude}
                    longitude={longitude}
                    radius={radius}
                    onChange={(lat, lng, rad) => { setLatitude(lat); setLongitude(lng); setRadius(rad) }}
                  />
                </div>
              </CardContent>
            </Card>

            <div className="flex flex-wrap items-center gap-3 xl:col-span-2">
              <Button type="submit" className="bg-maroon hover:bg-maroon-dark text-white">
                Create Session
              </Button>
              <Button variant="ghost" asChild>
                <Link href={`/student/subjects/${id}`}>Cancel</Link>
              </Button>
            </div>
          </form>
        </div>
      </main>

      {takenBy ? (
        <RoomSharedDialog
          roomCode={room.trim() || 'This room'}
          conflicts={takenBy}
          busy={submitting}
          onClose={() => setTakenBy(null)}
          onUseAnyway={() => {
            setTakenBy(null)
            void submit(true)
          }}
        />
      ) : null}
    </div>
  )
}
