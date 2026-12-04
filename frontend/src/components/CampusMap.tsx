'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { MapPin, ShieldAlert } from 'lucide-react'
import { hasCheckedIn, type AttendanceRecord, type ScanAttemptView, type Session, type Student } from '@polycheck/shared'
import { formatTimeOfDay } from '@polycheck/shared/utils'
import { Map } from '@/components/ui/map'
import GeofenceCircle from '@/components/GeofenceCircle'
import { api } from '@/lib/api-client'
import { denialReasonText } from '@/lib/map-copy'
import { shapeRadarData } from '@/components/radar/radar-data'
import { PIN_STYLES, RadarLegend, RadarPinMarker } from '@/components/radar/RadarPin'
import { cn } from '@/lib/utils'

interface CampusMapProps {
  session: Session
  records: AttendanceRecord[]
  isActive: boolean
  refreshLabel: string
  /** The class list, for student numbers in the popups. */
  students?: Student[]
}

const ATTEMPT_REFRESH_MS = 30_000

/**
 * The class area and every student who tried to check in: accepted check-ins in green (on time) or gold (late),
 * refused ones in red with why, and phones faking their location called out. Only the class area is drawn, not the
 * campus buildings, so the dots are what you see.
 */
export default function CampusMap({ session, records, isActive, refreshLabel, students = [] }: CampusMapProps) {
  const online = session.mode === 'online'
  const [attempts, setAttempts] = useState<ScanAttemptView[]>([])
  const [attemptsFailed, setAttemptsFailed] = useState(false)

  const loadAttempts = useCallback(async () => {
    try {
      setAttempts(await api.getScanAttempts(session.id))
      setAttemptsFailed(false)
    } catch {
      // Offline or refused: the accepted check-ins in `records` are still shown.
      setAttemptsFailed(true)
    }
  }, [session.id])

  // Read the attempts again whenever another student checks in, and every 30 s while the class runs.
  const checkedIn = records.filter((record) => hasCheckedIn(record, online)).length
  useEffect(() => {
    if (online || !session.geofence) return
    void loadAttempts()
  }, [loadAttempts, checkedIn, online, session.geofence])
  useEffect(() => {
    if (online || !isActive) return
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadAttempts()
    }, ATTEMPT_REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [loadAttempts, isActive, online])

  // Only real check-ins and attempts: the placeholder row each student gets when a class starts carries the class
  // area's center and would pile "ghost" dots in the middle.
  const shown = useMemo(() => records.filter((record) => hasCheckedIn(record, online)), [records, online])
  const data = useMemo(() => shapeRadarData(session.geofence, attempts, shown, students), [session.geofence, attempts, shown, students])
  const waiting = records.length - checkedIn

  const counts = useMemo(() => {
    const count = (state: string) => data.pins.filter((pin) => pin.state === state).length
    return {
      onTime: count('on_time') + count('checked_in'),
      late: count('late'),
      outside: count('outside'),
      fakeGps: count('fake_gps'),
      refused: count('refused') + data.noGps.filter((entry) => entry.denied).length,
    }
  }, [data])
  const refusedList = useMemo(
    () => [
      ...data.pins
        .filter((pin) => PIN_STYLES[pin.state].refused)
        .map((pin) => ({ key: pin.key, name: pin.studentName, state: pin.state, reason: pin.reason, at: pin.timestamp, outside: pin.outsideMeters })),
      ...data.noGps
        .filter((entry) => entry.denied)
        .map((entry) => ({ key: entry.key, name: entry.studentName, state: 'refused' as const, reason: entry.reason, at: null, outside: null })),
    ],
    [data],
  )

  const heading = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        <MapPin className="h-5 w-5 text-maroon dark:text-golden" />
        <h2 className="text-base font-bold dark:text-white">Check-in map</h2>
      </div>
      {isActive ? <span className="text-xs font-medium text-green-600 dark:text-green-400">{refreshLabel}</span> : null}
    </div>
  )

  if (!session.geofence) {
    return (
      <div className="space-y-3">
        {heading}
        <div className="flex flex-col items-start gap-2 border border-dashed border-maroon/40 bg-zinc-50 p-6 dark:border-golden/30 dark:bg-zinc-900">
          <p className="text-xs font-bold uppercase tracking-widest text-maroon dark:text-golden">Online session · No class area</p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Location is not collected for online sessions (RA 10173 data minimization). Attendance is verified through
            start/end QR checkpoints{session.pinRequired ? ' and the announced meeting PIN' : ''}.
          </p>
        </div>
      </div>
    )
  }

  const geofence = session.geofence
  const figures = [
    { label: 'On time', value: counts.onTime, tone: 'border-t-emerald-600' },
    { label: 'Late', value: counts.late, tone: 'border-t-golden' },
    { label: 'Outside the area', value: counts.outside, tone: 'border-t-red-600', alert: counts.outside > 0 },
    { label: 'Fake GPS', value: counts.fakeGps, tone: 'border-t-red-800', alert: counts.fakeGps > 0 },
    { label: 'Other refusals', value: counts.refused, tone: 'border-t-zinc-500', alert: counts.refused > 0 },
  ]

  return (
    <div className="space-y-3">
      {heading}

      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5" aria-label="Check-in counts" data-testid="map-counts">
        {figures.map((figure) => (
          <div key={figure.label} className={cn('border border-t-[3px] border-zinc-200 px-2.5 py-1.5 dark:border-zinc-800', figure.tone)}>
            <dt className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">{figure.label}</dt>
            <dd className={cn('font-heading text-xl font-bold tabular-nums', figure.alert ? 'text-red-600 dark:text-red-400' : 'text-foreground')}>
              {figure.value}
            </dd>
          </div>
        ))}
      </dl>

      <div className="relative h-[420px] overflow-hidden border border-gray-200 dark:border-golden/15">
        <Map center={[geofence.longitude, geofence.latitude]} zoom={18} className="h-full w-full">
          <GeofenceCircle latitude={geofence.latitude} longitude={geofence.longitude} radiusMeters={geofence.radiusMeters} />
          {/* Refused dots last, so they sit on top. */}
          {[...data.pins]
            .sort((a, b) => Number(PIN_STYLES[a.state].refused) - Number(PIN_STYLES[b.state].refused))
            .map((pin) => (
              <RadarPinMarker key={pin.key} pin={pin} />
            ))}
        </Map>
        {data.pins.length === 0 ? (
          <span className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 border border-zinc-300 bg-white/90 px-2 py-1 text-xs font-semibold text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900/90 dark:text-zinc-300">
            Nobody has tried to check in yet
          </span>
        ) : null}
      </div>

      <RadarLegend />
      <p className="text-xs text-zinc-600 dark:text-zinc-300">
        Each square is a student, shown where their phone was, with their initials. Red ones were refused; tap any of
        them for the reason and the distance.
        {waiting > 0 ? ` ${waiting} student${waiting === 1 ? ' has' : 's have'} not checked in yet.` : ''}
        {attemptsFailed ? ' Refused attempts could not be loaded right now; accepted check-ins are still shown.' : ''}
      </p>

      {refusedList.length > 0 ? (
        <section aria-label="Refused check-ins" data-testid="map-refused-list" className="border border-red-200 bg-red-50/60 p-3 dark:border-red-900 dark:bg-red-950/20">
          <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-red-700 dark:text-red-300">
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" /> Refused check-ins ({refusedList.length})
          </h3>
          <ul className="space-y-1">
            {refusedList.map((item) => (
              <li key={item.key} className="flex flex-wrap items-baseline gap-x-2 text-sm">
                <span className="font-semibold text-foreground">{item.name}</span>
                <span className={cn('text-xs font-bold uppercase', PIN_STYLES[item.state].text)}>{PIN_STYLES[item.state].label}</span>
                <span className="text-xs text-zinc-600 dark:text-zinc-400">
                  {denialReasonText(item.reason)}
                  {item.outside !== null ? ` (${Math.round(item.outside)} m outside)` : ''}
                  {item.at ? ` · ${formatTimeOfDay(item.at)}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}
