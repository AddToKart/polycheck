/**
 * Where a refused check-in is drawn on a check-in map.
 *
 * A refused scan (outside the class area, fake GPS, or another reason) only needs to show how far the student was
 * and roughly which side of the class area. The exact spot is more than that purpose needs (RA 10173, proportionality),
 * so the server never sends it: the dot sits at the true distance from the center of the class area, in one of eight
 * compass directions. The exact reading stays in the database for at most REFUSED_LOCATION_EXACT_DAYS, then is erased.
 */
import { haversineDistance } from './haversine'

/** Days the exact position of a refused check-in is kept before the nightly job erases it. */
export const REFUSED_LOCATION_EXACT_DAYS = 7

/** One line shown with a refused dot. */
export const REFUSED_LOCATION_NOTE =
  'Approximate position. For a refused check-in PolyCheck keeps only the distance and a rough direction.'

const EARTH_RADIUS_METERS = 6371000
const DIRECTION_STEP_DEGREES = 45
const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const

export type CompassDirection = (typeof COMPASS)[number]

export interface MapPoint {
  latitude: number
  longitude: number
}

const toRadians = (degrees: number) => (degrees * Math.PI) / 180
const toDegrees = (radians: number) => (radians * 180) / Math.PI

function isPoint(latitude: number | null | undefined, longitude: number | null | undefined): boolean {
  return typeof latitude === 'number' && typeof longitude === 'number' && Number.isFinite(latitude) && Number.isFinite(longitude)
}

/** Initial bearing from one point to another, 0-360 degrees clockwise from north. */
function bearingDegrees(from: MapPoint, to: MapPoint): number {
  const lat1 = toRadians(from.latitude)
  const lat2 = toRadians(to.latitude)
  const dLon = toRadians(to.longitude - from.longitude)
  const y = Math.sin(dLon) * Math.cos(lat2)
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon)
  return (toDegrees(Math.atan2(y, x)) + 360) % 360
}

/** The point `distanceMeters` from `from` along `bearing` degrees. */
function destination(from: MapPoint, bearing: number, distanceMeters: number): MapPoint {
  const angular = distanceMeters / EARTH_RADIUS_METERS
  const theta = toRadians(bearing)
  const lat1 = toRadians(from.latitude)
  const lon1 = toRadians(from.longitude)
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(angular) + Math.cos(lat1) * Math.sin(angular) * Math.cos(theta))
  const lon2 =
    lon1 + Math.atan2(Math.sin(theta) * Math.sin(angular) * Math.cos(lat1), Math.cos(angular) - Math.sin(lat1) * Math.sin(lat2))
  return { latitude: toDegrees(lat2), longitude: ((toDegrees(lon2) + 540) % 360) - 180 }
}

/** The nearest of eight compass directions from the center of the class area to a point. */
export function compassDirection(center: MapPoint, point: MapPoint): CompassDirection {
  const step = Math.round(bearingDegrees(center, point) / DIRECTION_STEP_DEGREES) % COMPASS.length
  return COMPASS[step]
}

/**
 * The position to show for a refused check-in: the true distance from the center of the class area, along the
 * nearest of eight compass directions. Returns nulls when there is no class area or no reading (nothing is drawn).
 */
export function approximateRefusedPosition(
  center: { latitude: number | null; longitude: number | null } | null | undefined,
  point: { latitude: number | null; longitude: number | null },
  distanceMeters?: number | null,
): { latitude: number | null; longitude: number | null } {
  if (!center || !isPoint(center.latitude, center.longitude) || !isPoint(point.latitude, point.longitude)) {
    return { latitude: null, longitude: null }
  }
  const from = { latitude: center.latitude as number, longitude: center.longitude as number }
  const to = { latitude: point.latitude as number, longitude: point.longitude as number }
  const distance =
    typeof distanceMeters === 'number' && Number.isFinite(distanceMeters) && distanceMeters >= 0
      ? distanceMeters
      : haversineDistance(from.latitude, from.longitude, to.latitude, to.longitude)
  if (distance < 1) return from
  const bearing = COMPASS.indexOf(compassDirection(from, to)) * DIRECTION_STEP_DEGREES
  return destination(from, bearing, distance)
}
