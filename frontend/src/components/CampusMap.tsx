'use client'

import { useEffect, useId } from 'react'
import { Map, useMap, MapMarker, MarkerContent, MarkerPopup } from '@/components/ui/map'
import GeofenceCircle from '@/components/GeofenceCircle'
import { defaultCampus, type CampusConfig } from '@polycheck/shared/map'
import { hasCheckedIn, haversineDistance, type Session, type AttendanceRecord, type AttendanceStatus } from '@polycheck/shared'
import { MapPin } from 'lucide-react'
import { brandColors } from '@/lib/colors'
import { formatTimeOfDay } from '@polycheck/shared/utils'
import { distanceText, scanMethodText, statusText } from '@/lib/map-copy'

const STATUS_MARKER_COLORS: Record<string, string> = {
  present: brandColors.present,
  late: brandColors.golden,
  absent: brandColors.absent,
  excused: brandColors.goldenDark,
  pending: brandColors.pending,
  disputed: brandColors.disputed,
}

const STATUS_TEXT_CLASSES: Record<string, string> = {
  present: 'text-green-600 dark:text-green-400',
  late: 'text-yellow-600 dark:text-yellow-300',
  absent: 'text-red-600 dark:text-red-400',
  excused: 'text-maroon dark:text-golden',
  pending: 'text-zinc-500 dark:text-zinc-400',
  disputed: 'text-amber-500 dark:text-amber-300',
}

function CampusBuildingsLayer({ campus }: { campus: CampusConfig }) {
  const { map, isLoaded } = useMap()
  const id = useId()
  const polygonSourceId = `campus-polygons-${id}`
  const labelSourceId = `campus-labels-${id}`
  const fillLayerId = `campus-fill-${id}`
  const outlineLayerId = `campus-outline-${id}`
  const labelLayerId = `campus-labels-layer-${id}`

  const polygonGeoJSON: GeoJSON.FeatureCollection<GeoJSON.Polygon> = {
    type: 'FeatureCollection',
    features: campus.buildings.map((b) => ({
      type: 'Feature',
      properties: { name: b.name, abbr: b.abbreviation },
      geometry: { type: 'Polygon', coordinates: [b.polygon] },
    })),
  }

  const labelGeoJSON: GeoJSON.FeatureCollection<GeoJSON.Point> = {
    type: 'FeatureCollection',
    features: campus.buildings.map((b) => ({
      type: 'Feature',
      properties: { name: b.name, abbr: b.abbreviation },
      geometry: { type: 'Point', coordinates: b.center },
    })),
  }

  useEffect(() => {
    if (!isLoaded || !map) return

    map.addSource(polygonSourceId, { type: 'geojson', data: polygonGeoJSON })
    map.addSource(labelSourceId, { type: 'geojson', data: labelGeoJSON })

    map.addLayer({
      id: fillLayerId,
      type: 'fill',
      source: polygonSourceId,
      paint: {
        'fill-color': brandColors.maroon,
        'fill-opacity': 0.08,
      },
    })

    map.addLayer({
      id: outlineLayerId,
      type: 'line',
      source: polygonSourceId,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': brandColors.maroon,
        'line-width': 1.5,
        'line-opacity': 0.4,
      },
    })

    map.addLayer({
      id: labelLayerId,
      type: 'symbol',
      source: labelSourceId,
      layout: {
        'text-field': ['get', 'abbr'],
        'text-font': ['Open Sans Semibold', 'Open Sans Bold', 'Arial Unicode MS Bold'],
        'text-size': 11,
        'text-offset': [0, -1.2],
        'text-anchor': 'bottom',
        'text-allow-overlap': false,
      },
      paint: {
        'text-color': brandColors.maroon,
        'text-halo-color': brandColors.white,
        'text-halo-width': 2,
        'text-opacity': 0.85,
      },
    })

    return () => {
      try {
        if (map.getLayer(labelLayerId)) map.removeLayer(labelLayerId)
        if (map.getLayer(outlineLayerId)) map.removeLayer(outlineLayerId)
        if (map.getLayer(fillLayerId)) map.removeLayer(fillLayerId)
        if (map.getSource(labelSourceId)) map.removeSource(labelSourceId)
        if (map.getSource(polygonSourceId)) map.removeSource(polygonSourceId)
      } catch {
        /* ignore */
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoaded, map])

  return null
}

interface StudentPopoverCardProps {
  studentName: string
  studentId: string
  studentProgram?: string
  status: AttendanceStatus
  timestamp: string
  distanceMeters: number | null
  radiusMeters: number | null
  channel?: string | null
}

/** What a professor sees when they tap a dot: who, how it went, when, and how far from the class area. */
function StudentPopoverCard({
  studentName,
  studentId,
  studentProgram,
  status,
  timestamp,
  distanceMeters,
  radiusMeters,
  channel,
}: StudentPopoverCardProps) {
  const method = scanMethodText(channel)
  return (
    <div className="min-w-[210px] max-w-[260px]">
      <p className="text-sm font-bold text-maroon-dark dark:text-white">{studentName}</p>
      <p className="text-xs text-zinc-500 dark:text-zinc-400">
        {studentId}
        {studentProgram ? ` · ${studentProgram}` : ''}
      </p>
      <p className={`mt-2 text-sm font-bold ${STATUS_TEXT_CLASSES[status] || ''}`}>{statusText(status)}</p>
      <dl className="mt-1 space-y-0.5 text-xs text-zinc-600 dark:text-zinc-300">
        <div className="flex gap-1.5">
          <dt className="font-semibold">Checked in at</dt>
          <dd>{formatTimeOfDay(timestamp)}</dd>
        </div>
        <div>{distanceText(distanceMeters, radiusMeters)}</div>
        {method ? <div>{method}</div> : null}
      </dl>
    </div>
  )
}

function getMarkerColor(status: AttendanceStatus): string {
  return STATUS_MARKER_COLORS[status] || STATUS_MARKER_COLORS.pending
}

interface CampusMapProps {
  session: Session
  records: AttendanceRecord[]
  isActive: boolean
  refreshLabel: string
}

export default function CampusMap({ session, records, isActive, refreshLabel }: CampusMapProps) {
  // Only students who actually checked in are shown. Starting a class gives every student a placeholder row with
  // the class area's center as its position; plotting those piled "ghost" students in the middle of the map.
  const online = session.mode === 'online'
  const recordsWithCoords = records
    .filter((r) => hasCheckedIn(r, online))
    .filter((r) => r.coordinates.latitude !== null && r.coordinates.longitude !== null)
    .filter((r) => r.coordinates.latitude !== 0 || r.coordinates.longitude !== 0)
  const waiting = records.filter((r) => !hasCheckedIn(r, online)).length

  if (!session.geofence) {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <MapPin className="w-5 h-5 text-maroon dark:text-golden" />
            <h2 className="text-base font-bold dark:text-white">Campus Map</h2>
          </div>
          {isActive && (
            <span className="text-xs text-green-600 dark:text-green-400 font-medium">{refreshLabel}</span>
          )}
        </div>
        <div className="flex flex-col items-start gap-2 border border-dashed border-maroon/40 bg-zinc-50 p-6 dark:border-golden/30 dark:bg-zinc-900">
          <p className="text-xs font-bold uppercase tracking-widest text-maroon dark:text-golden">
            Online session · No geofence
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Location is not collected for online sessions (RA 10173 data minimization). Attendance is
            verified through start/end QR checkpoints{ session.pinRequired ? ' and the announced meeting PIN' : '' }.
          </p>
        </div>
      </div>
    )
  }

  const geofence = session.geofence

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <MapPin className="w-5 h-5 text-maroon dark:text-golden" />
          <h2 className="text-base font-bold dark:text-white">Campus Map</h2>
        </div>
        {isActive && (
          <span className="text-xs text-green-600 dark:text-green-400 font-medium">{refreshLabel}</span>
        )}
      </div>

      <div className="h-[420px] overflow-hidden border border-gray-200 dark:border-golden/15">
        <Map
          center={[geofence.longitude, geofence.latitude]}
          zoom={17}
          className="w-full h-full"
        >
          <CampusBuildingsLayer campus={defaultCampus} />
          <GeofenceCircle
            latitude={geofence.latitude}
            longitude={geofence.longitude}
            radiusMeters={geofence.radiusMeters}
          />

          {recordsWithCoords.map((record) => {
            const color = getMarkerColor(record.status)
            const latitude = record.coordinates.latitude as number
            const longitude = record.coordinates.longitude as number
            return (
              <MapMarker
                key={record.id}
                latitude={latitude}
                longitude={longitude}
              >
                <MarkerContent>
                  <div
                    className="w-4 h-4 rounded-full border-2 border-white shadow-lg cursor-pointer"
                    style={{ backgroundColor: color }}
                  />
                </MarkerContent>
                <MarkerPopup closeButton>
                  <StudentPopoverCard
                    studentName={record.studentName}
                    studentId={record.studentId}
                    studentProgram={record.studentProgram}
                    status={record.status}
                    timestamp={record.checkInTime ?? record.timestamp}
                    distanceMeters={Math.round(haversineDistance(latitude, longitude, geofence.latitude, geofence.longitude))}
                    radiusMeters={geofence.radiusMeters}
                    channel={record.deviceId === 'manual' ? 'manual' : null}
                  />
                </MarkerPopup>
              </MapMarker>
            )
          })}
        </Map>
      </div>

      <p className="text-xs text-zinc-600 dark:text-zinc-300">
        Each dot is a student who checked in, shown where their phone was. Tap a dot to see who it is and how far
        from the class area they were.
        {waiting > 0 ? ` ${waiting} student${waiting === 1 ? ' has' : 's have'} not checked in yet, so ${waiting === 1 ? 'is' : 'are'} not on the map.` : ''}
      </p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: STATUS_MARKER_COLORS.present }} />
          On time
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: STATUS_MARKER_COLORS.late }} />
          Late
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: STATUS_MARKER_COLORS.disputed }} />
          Under review
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: STATUS_MARKER_COLORS.excused }} />
          Excused
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-4 h-0 border-t-2 border-dashed border-maroon" aria-hidden="true" />
          Class area
        </span>
      </div>
    </div>
  )
}
