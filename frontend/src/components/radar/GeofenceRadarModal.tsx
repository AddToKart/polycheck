'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { io, type Socket } from 'socket.io-client'
import { Radar, RefreshCw, Loader2, LocateFixed, Ban, Users } from 'lucide-react'
import {
  ATTENDANCE_ANOMALY_EVENT,
  type AttendanceAnomalyEvent,
  type AttendanceRecord,
  type ScanAttemptView,
  type Session,
  type Student,
} from '@polycheck/shared'
import { Map as RadarMap } from '@/components/ui/map'
import GeofenceCircle from '@/components/GeofenceCircle'
import { API_BASE } from '@/lib/api-config'
import { api } from '@/lib/api-client'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { denialReasonText } from '@/lib/map-copy'
import { formatTimeOfDay } from '@polycheck/shared/utils'

export {
  dropRepresentedAnomalies,
  pinStateOf,
  radarDistanceCopy,
  shapeRadarData,
  type RadarData,
  type RadarNoGpsEntry,
  type RadarPin,
  type RadarPinState,
} from './radar-data'
import { shapeRadarData } from './radar-data'
import { RadarLegend, RadarPinMarker } from './RadarPin'

// ── Live session-room socket (mirrors lib/realtime.ts's subscribeToSession —
// safe to replicate here because realtime.ts is outside this task's ownership
// and the helper there has no anomaly wiring). ───────────────────────────────

function realtimeRoomOrigin(): string {
  if (API_BASE.startsWith('/')) return `${window.location.origin}/attendance`
  return `${new URL(API_BASE).origin}/attendance`
}

interface RadarSocketHandlers {
  onCheckIn: () => void
  onAnomaly: (event: AttendanceAnomalyEvent) => void
  onConnectionChange?: (connected: boolean) => void
}

export function createRadarSocket(sessionId: string, handlers: RadarSocketHandlers): () => void {
  if (typeof window === 'undefined') return () => undefined
  const socket: Socket = io(realtimeRoomOrigin(), {
    withCredentials: true,
    reconnection: true,
    reconnectionAttempts: 8,
    reconnectionDelay: 1_000,
    timeout: 8_000,
    transports: ['websocket'],
  })

  socket.on('connect', () => {
    // A transport connect is not the room join; wait for session:joined.
    handlers.onConnectionChange?.(false)
    socket.emit('session:join', { sessionId })
  })
  socket.on('session:joined', (payload: { sessionId?: string }) => {
    if (payload?.sessionId === sessionId) handlers.onConnectionChange?.(true)
  })
  socket.on('disconnect', () => handlers.onConnectionChange?.(false))
  socket.on('connect_error', () => handlers.onConnectionChange?.(false))
  socket.on('attendance:updated', () => handlers.onCheckIn())
  socket.on(ATTENDANCE_ANOMALY_EVENT, (event: AttendanceAnomalyEvent) => {
    if (event?.sessionId === sessionId) handlers.onAnomaly(event)
  })

  return () => {
    socket.emit('session:leave', { sessionId })
    socket.removeAllListeners()
    socket.disconnect()
  }
}

// ── Modal chrome ────────────────────────────────────────────────────────────

function humanizeReason(reason?: string | null): string | null {
  return reason ? denialReasonText(reason) : null
}

export interface GeofenceRadarModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  session: Session
  records: AttendanceRecord[]
  students: Student[]
}

export default function GeofenceRadarModal({
  open,
  onOpenChange,
  session,
  records,
  students,
}: GeofenceRadarModalProps) {
  const [attempts, setAttempts] = useState<ScanAttemptView[]>([])
  const [anomalies, setAnomalies] = useState<AttendanceAnomalyEvent[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const loadEpochRef = useRef(0)

  const loadAttempts = useCallback(async () => {
    const epoch = ++loadEpochRef.current
    setLoading(true)
    setError(null)
    try {
      const recentAttempts = await api.getScanAttempts(session.id)
      if (epoch === loadEpochRef.current) setAttempts(recentAttempts)
    } catch (caught) {
      if (epoch === loadEpochRef.current) {
        setError(caught instanceof Error ? caught.message : 'Radar data unavailable')
      }
    } finally {
      if (epoch === loadEpochRef.current) setLoading(false)
    }
  }, [session.id])

  useEffect(() => {
    if (!open) return
    // Opening fresh: past this-open anomalies are already stored server-side
    // and will be refetched, so do not double-count them.
    setAnomalies([])
    void loadAttempts()
    return createRadarSocket(session.id, {
      onCheckIn: () => void loadAttempts(),
      onAnomaly: (event) => setAnomalies((previous) => [...previous.slice(-19), event]),
    })
  }, [open, session.id, loadAttempts])

  const data = useMemo(
    () => shapeRadarData(session.geofence, attempts, records, students, anomalies),
    [session.geofence, attempts, records, students, anomalies],
  )
  const fakeGpsPins = useMemo(() => data.pins.filter((pin) => pin.state === 'fake_gps'), [data.pins])
  const geofence = session.geofence

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex h-[92vh] w-[92vw] max-w-[1080px] flex-col overflow-hidden border-golden/30 bg-maroon-dark p-0 text-white"
        aria-describedby="radar-modal-desc"
      >
        <DialogHeader className="mb-0 flex-row flex-wrap items-center justify-between gap-2 border-b border-golden/25 px-5 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <Radar className="h-5 w-5 shrink-0 text-golden" aria-hidden="true" />
            <DialogTitle className="font-heading truncate text-lg font-bold text-white">
              Live check-in map
            </DialogTitle>
            <p id="radar-modal-desc" className="sr-only">
              Verification map for {session.subjectName} — accepted check-ins pulse inside the
              geofence, denied attempts blink outside it.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:gap-4">
            {loading ? <Loader2 className="h-4 w-4 animate-spin text-golden" aria-hidden="true" /> : null}
            <p
              data-testid="radar-counters"
              aria-live="polite"
              aria-atomic="true"
              className="text-sm font-bold text-white tabular-nums"
            >
              Checked in: {data.insideCount} <span className="mx-1 text-golden">·</span>
              {fakeGpsPins.length > 0 ? (
                <>
                  <span className="text-red-300">Fake GPS: {fakeGpsPins.length}</span>
                  <span className="mx-1 text-golden">·</span>
                </>
              ) : null}
              Not accepted:{' '}
              {data.deniedCount}
            </p>
            <button
              type="button"
              onClick={() => void loadAttempts()}
              className="inline-flex h-9 min-h-9 w-9 items-center justify-center p-1 hover:opacity-70"
              aria-label="Refresh radar data"
            >
              <RefreshCw className="h-4 w-4 text-golden" />
            </button>
          </div>
        </DialogHeader>

        <div className="grid min-h-0 flex-1 gap-3 p-4 md:grid-cols-[1fr_15rem]">
          <div className="relative min-h-[240px] overflow-hidden border border-golden/25">
            {error ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center" role="alert">
                <p className="text-xs font-bold uppercase tracking-widest text-golden">Radar unavailable</p>
                <p className="text-xs text-zinc-300">{error}</p>
                <button
                  type="button"
                  onClick={() => void loadAttempts()}
                  className="mt-1 inline-flex items-center gap-1.5 border border-golden/60 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-golden hover:bg-golden/10"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Retry
                </button>
              </div>
            ) : !geofence ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
                <Ban className="h-6 w-6 text-golden" aria-hidden="true" />
                <p className="text-xs font-bold uppercase tracking-widest text-golden">
                  Online session · No geofence
                </p>
                <p className="max-w-sm text-xs text-zinc-300">
                  Location is not collected for online sessions (RA 10173 data minimization), so
                  there is no geometry to plot. Denied checkpoints still surface on the roster.
                </p>
              </div>
            ) : (
              <RadarMap
                center={[geofence.longitude, geofence.latitude]}
                zoom={17}
                className="h-full w-full"
              >
                <GeofenceCircle
                  latitude={geofence.latitude}
                  longitude={geofence.longitude}
                  radiusMeters={geofence.radiusMeters}
                />
                {data.pins.map((pin) => (
                  <RadarPinMarker key={pin.key} pin={pin} />
                ))}
                {data.pins.length === 0 && !loading ? (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-10 left-1/2 -translate-x-1/2 border border-golden/40 bg-maroon-dark/80 px-2 py-1 text-xs font-bold uppercase tracking-wider text-golden"
                  >
                    Nobody has scanned yet
                  </span>
                ) : null}
              </RadarMap>
            )}

            {/* Legend */}
            <div className="absolute bottom-2 left-2 z-[5] border border-golden/25 bg-maroon-dark/90 px-2.5 py-1.5 text-white">
              <RadarLegend dark />
            </div>
          </div>

          <aside
            data-testid="radar-nogps-list"
            aria-label="Students without check-in coordinates"
            className="flex min-h-0 flex-col overflow-y-auto border border-golden/25 bg-maroon p-3"
          >
            {fakeGpsPins.length > 0 ? (
              <section data-testid="radar-fake-gps" aria-label="Fake GPS attempts" className="mb-3 border border-red-400 bg-red-900/60 p-2">
                <p className="text-xs font-bold uppercase tracking-wider text-red-200">
                  Fake GPS attempts ({fakeGpsPins.length})
                </p>
                <p className="mt-1 text-xs text-red-100">
                  These students checked in from a phone running a fake-location app. The attempts were refused and
                  are in the administrator&apos;s audit log.
                </p>
                <ul className="mt-2 space-y-1.5">
                  {fakeGpsPins.map((pin) => (
                    <li key={pin.key} className="border-l-4 border-red-400 px-2 py-1">
                      <p className="text-xs font-semibold text-white">{pin.studentName}</p>
                      <p className="text-xs text-red-100 tabular-nums">
                        {pin.studentNumber ? `${pin.studentNumber} · ` : ''}
                        {formatTimeOfDay(pin.timestamp)}
                      </p>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-golden">
              <Users className="h-3.5 w-3.5" aria-hidden="true" /> Without coordinates ({data.noGps.length})
            </p>
            {data.noGps.length === 0 ? (
              <p className="mt-2 text-xs text-zinc-300">Every tracked attempt carried coordinates.</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {data.noGps.map((entry) => (
                  <li
                    key={entry.key}
                    data-testid="radar-nogps-entry"
                    className={`border-l-4 px-2 py-1.5 ${entry.denied ? 'border-red-500' : 'border-zinc-400'}`}
                  >
                    <p className="text-xs font-semibold text-white">{entry.studentName}</p>
                    <p className="text-xs text-zinc-300 tabular-nums">
                      {entry.studentNumber || entry.studentId}
                      {entry.denied ? ' · denied' : ' · accepted'}
                    </p>
                    {entry.denied && humanizeReason(entry.reason) ? (
                      <p className="text-xs font-semibold text-red-300">{humanizeReason(entry.reason)}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-auto flex items-center gap-1.5 pt-3 text-xs text-zinc-400">
              <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" /> Manual pins and offline
              check-ins without GPS are listed here instead of the map.
            </p>
          </aside>
        </div>
      </DialogContent>
    </Dialog>
  )
}

