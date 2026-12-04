/**
 * The rules behind the check-in maps (the class page's map and the live check-in map): one dot per student, what
 * state it is in, and how far it was from the class area. Pure and unit-tested.
 */
import {
  haversineDistance,
  type AttendanceAnomalyEvent,
  type AttendanceRecord,
  type GeofenceConfig,
  type ScanAttemptView,
  type Student,
} from '@polycheck/shared'

// ── Pure shaping (unit-tested) ───────────────────────────────────────────────

export interface RadarPin {
  key: string
  studentId: string
  studentName: string
  studentNumber: string
  latitude: number
  longitude: number
  distanceMeters: number | null
  outsideMeters: number | null
  denied: boolean
  reason?: string | null
  timestamp: string
  channel?: string | null
  checkpoint?: string | null
  source: 'attempt' | 'record' | 'anomaly'
  /** What the dot means; decides its colour. */
  state: RadarPinState
}

/**
 * `on_time` and `late` are accepted check-ins; `checked_in` is accepted with no status known yet. The rest were
 * refused: from outside the class area, from a phone faking its location, or for another reason.
 */
export type RadarPinState = 'on_time' | 'late' | 'checked_in' | 'outside' | 'fake_gps' | 'refused'

/** The state of a dot from whether it was refused, why, and the student's attendance mark. */
export function pinStateOf(denied: boolean, reason: string | null | undefined, recordStatus?: string | null): RadarPinState {
  if (denied) {
    if (reason === 'mocked_location' || reason === 'mock_status_unavailable') return 'fake_gps'
    if (reason === 'outside_geofence') return 'outside'
    return 'refused'
  }
  if (recordStatus === 'late') return 'late'
  if (recordStatus === 'present' || recordStatus === 'excused') return 'on_time'
  return 'checked_in'
}

export interface RadarNoGpsEntry {
  key: string
  studentId: string
  studentName: string
  studentNumber: string
  denied: boolean
  reason?: string | null
}

export interface RadarData {
  pins: RadarPin[]
  noGps: RadarNoGpsEntry[]
  insideCount: number
  deniedCount: number
}

/** Attendance statuses whose coordinates represent a live/accepted check-in. */
// `pending` is left out on purpose: it is the placeholder every student gets when a class starts, not a check-in.
const ACCEPTED_RECORD_STATUSES = new Set(['present', 'late', 'incomplete'])

/**
 * One plain sentence for the popup: how far the student was from the center of the class area. (The student
 * number is shown on its own line, not repeated here.)
 */
export function radarDistanceCopy(options: {
  studentNumber: string
  distanceMeters: number | null
  denied: boolean
  outsideMeters?: number | null
}): string {
  if (options.distanceMeters === null || !Number.isFinite(options.distanceMeters)) {
    return options.denied ? 'Distance not known' : 'Checked in · distance not known'
  }
  if (options.denied) {
    const outside = Math.max(0, Math.round(options.outsideMeters ?? 0))
    return `${options.distanceMeters} m from the center — ${outside} m outside the class area`
  }
  return `${options.distanceMeters} m from the center — inside the class area`
}

function resolveDistance(
  geofence: GeofenceConfig | undefined,
  latitude: number,
  longitude: number,
  stored: number | null | undefined,
): number | null {
  if (typeof stored === 'number' && Number.isFinite(stored)) return Math.round(stored)
  if (!geofence) return null
  return Math.round(haversineDistance(latitude, longitude, geofence.latitude, geofence.longitude))
}

function plotable(latitude: number | null, longitude: number | null) {
  // Manual pins default to (0, 0) — that is the Gulf of Guinea, not a
  // classroom. Never plot the empty default.
  if (latitude === null || longitude === null) return null
  if (latitude === 0 && longitude === 0) return null
  return { latitude, longitude }
}

/**
 * WEB-05: a live anomaly and the stored denied attempt it becomes after the
 * (re)fetch are the same event. Drop anomalies already represented by a stored
 * denied attempt for the same student at/after the anomaly timestamp so a
 * refetch never doubles the pin or the `Denied` counter.
 *
 * Dedupe key: `studentId` + the anomaly's second-resolution timestamp; the
 * attempt window is [timestamp - 1s, +∞) to tolerate the store rounding
 * `receivedAt` and the live event's timestamp against each other.
 */
export function dropRepresentedAnomalies(
  anomalies: AttendanceAnomalyEvent[],
  attempts: ScanAttemptView[],
): AttendanceAnomalyEvent[] {
  const deniedByStudent = new Map<string, number[]>()
  for (const attempt of attempts) {
    if (attempt.outcome !== 'denied') continue
    const at = Date.parse(attempt.timestamp)
    if (!Number.isFinite(at)) continue
    const list = deniedByStudent.get(attempt.studentId) ?? []
    list.push(at)
    deniedByStudent.set(attempt.studentId, list)
  }
  return anomalies.filter((anomaly) => {
    const stored = deniedByStudent.get(anomaly.studentId)
    if (!stored || stored.length === 0) return true
    const at = Date.parse(anomaly.timestamp)
    if (!Number.isFinite(at)) return true
    return !stored.some((storedAt) => storedAt >= at - 1_000)
  })
}

/**
 * Merges stored scan attempts, the cockpit's roster records, and live anomaly
 * events into pins + a no-GPS side legend. One pin per student — the latest
 * event wins (anomalies are newest by definition) — while the denied counter
 * counts every denial attempt, so a retried cheat is visible in the number.
 */
export function shapeRadarData(
  geofence: GeofenceConfig | undefined,
  attempts: ScanAttemptView[],
  records: AttendanceRecord[],
  students: Student[],
  anomalies: AttendanceAnomalyEvent[] = [],
): RadarData {
  const numberFor = (studentId: string, explicit?: string | null): string => {
    if (typeof explicit === 'string' && explicit.trim()) return explicit.trim()
    return students.find((student) => student.id === studentId)?.studentId ?? ''
  }

  const liveAnomalies = dropRepresentedAnomalies(anomalies, attempts)
  const latestPerStudent = new Map<string, ScanAttemptView>()
  for (const attempt of attempts) {
    const existing = latestPerStudent.get(attempt.studentId)
    if (!existing || new Date(attempt.timestamp).getTime() >= new Date(existing.timestamp).getTime()) {
      latestPerStudent.set(attempt.studentId, attempt)
    }
  }

  const statusByStudent = new Map(records.map((record) => [record.studentId, record.status as string]))
  const pins: RadarPin[] = []
  const noGps: RadarNoGpsEntry[] = []
  const coveredStudents = new Set<string>()

  let deniedCount = 0
  for (const attempt of attempts) {
    if (attempt.outcome === 'denied') deniedCount += 1
  }

  for (const [studentId, latest] of latestPerStudent) {
    coveredStudents.add(studentId)
    const coords = plotable(latest.coordinates?.latitude ?? null, latest.coordinates?.longitude ?? null)
    const denied = latest.outcome === 'denied'
    if (!coords) {
      noGps.push({
        key: `attempt:${latest.id}`,
        studentId,
        studentName: latest.studentName,
        studentNumber: numberFor(studentId, latest.studentNumber),
        denied,
        reason: latest.denialReason ?? null,
      })
      continue
    }
    const distance = resolveDistance(geofence, coords.latitude, coords.longitude, latest.distanceMeters)
    pins.push({
      key: `attempt:${latest.id}`,
      studentId,
      studentName: latest.studentName,
      studentNumber: numberFor(studentId, latest.studentNumber),
      latitude: coords.latitude,
      longitude: coords.longitude,
      distanceMeters: distance,
      outsideMeters: denied && distance !== null && geofence ? Math.max(0, distance - geofence.radiusMeters) : null,
      denied,
      reason: latest.denialReason ?? null,
      timestamp: latest.timestamp,
      channel: latest.inputChannel ?? null,
      checkpoint: latest.checkpoint ?? null,
      source: 'attempt',
      state: pinStateOf(denied, latest.denialReason, statusByStudent.get(studentId)),
    })
  }

  // A scan from outside stays on the map after the student walks in and checks
  // in: it is evidence of where they first scanned from.
  const outsideByStudent = new Map<string, ScanAttemptView>()
  for (const attempt of attempts) {
    if (attempt.outcome !== 'denied' || attempt.denialReason !== 'outside_geofence') continue
    if (latestPerStudent.get(attempt.studentId)?.outcome === 'denied') continue
    const existing = outsideByStudent.get(attempt.studentId)
    if (!existing || new Date(attempt.timestamp).getTime() >= new Date(existing.timestamp).getTime()) {
      outsideByStudent.set(attempt.studentId, attempt)
    }
  }
  for (const [studentId, attempt] of outsideByStudent) {
    const coords = plotable(attempt.coordinates?.latitude ?? null, attempt.coordinates?.longitude ?? null)
    if (!coords) continue
    const distance = resolveDistance(geofence, coords.latitude, coords.longitude, attempt.distanceMeters)
    pins.push({
      key: `attempt:${attempt.id}`,
      studentId,
      studentName: attempt.studentName,
      studentNumber: numberFor(studentId, attempt.studentNumber),
      latitude: coords.latitude,
      longitude: coords.longitude,
      distanceMeters: distance,
      outsideMeters: distance !== null && geofence ? Math.max(0, distance - geofence.radiusMeters) : null,
      denied: true,
      reason: attempt.denialReason,
      timestamp: attempt.timestamp,
      channel: attempt.inputChannel ?? null,
      checkpoint: attempt.checkpoint ?? null,
      source: 'attempt',
      state: 'outside',
    })
  }

  // Roster fallback: manual overrides / offline rows that never became an
  // attempt for this student still carry classroom geometry — plot them.
  for (const record of records) {
    if (coveredStudents.has(record.studentId)) continue
    if (!ACCEPTED_RECORD_STATUSES.has(record.status)) continue
    const coords = plotable(
      record.coordinates?.latitude ?? null,
      record.coordinates?.longitude ?? null,
    )
    if (!coords) continue
    coveredStudents.add(record.studentId)
    const distance = resolveDistance(geofence, coords.latitude, coords.longitude, null)
    pins.push({
      key: `record:${record.id}`,
      studentId: record.studentId,
      studentName: record.studentName,
      studentNumber: students.find((student) => student.id === record.studentId)?.studentId ?? '',
      latitude: coords.latitude,
      longitude: coords.longitude,
      distanceMeters: distance,
      outsideMeters: null,
      denied: false,
      reason: null,
      timestamp: record.timestamp,
      channel: 'manual',
      checkpoint: null,
      source: 'record',
      state: pinStateOf(false, null, record.status),
    })
  }

  // Live denials arrive while the modal is open — they are the newest truth
  // for that student, so their pin wins. Ones already stored server-side are
  // filtered out first (WEB-05) so a refetch never double-counts them.
  liveAnomalies.forEach((anomaly, index) => {
    deniedCount += 1
    const studentNumber = numberFor(anomaly.studentId, anomaly.studentNumber)
    const coords = plotable(anomaly.latitude ?? null, anomaly.longitude ?? null)
    if (!coords) {
      noGps.push({
        key: `anomaly:${index}`,
        studentId: anomaly.studentId,
        studentName: anomaly.studentName ?? studentNumber,
        studentNumber,
        denied: true,
        reason: anomaly.reason,
      })
      return
    }
    const distance = resolveDistance(geofence, coords.latitude, coords.longitude, anomaly.distanceMeters)
    pins.push({
      key: `anomaly:${anomaly.studentId}:${index}`,
      studentId: anomaly.studentId,
      studentName: anomaly.studentName ?? studentNumber,
      studentNumber,
      latitude: coords.latitude,
      longitude: coords.longitude,
      distanceMeters: distance,
      outsideMeters: distance !== null && geofence ? Math.max(0, distance - geofence.radiusMeters) : null,
      denied: true,
      reason: anomaly.reason,
      timestamp: anomaly.timestamp,
      channel: null,
      checkpoint: null,
      source: 'anomaly',
      state: pinStateOf(true, anomaly.reason),
    })
  })

  return {
    pins,
    noGps,
    insideCount: pins.filter((pin) => !pin.denied).length,
    deniedCount,
  }
}

