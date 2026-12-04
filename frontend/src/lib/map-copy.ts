import type { AttendanceStatus } from '@polycheck/shared'

/**
 * The words the campus map uses for professors. No codes, no device names: only what a person needs to decide
 * whether a check-in looks right.
 */

/** Why a scan was turned away, in a sentence fragment that follows "Blocked: ". */
export function denialReasonText(reason?: string | null): string {
  switch (reason) {
    case 'outside_geofence':
      return 'the student was outside the class area'
    case 'poor_accuracy':
    case 'poor_location_accuracy':
    case 'missing_accuracy':
      return 'the phone’s location was not accurate enough'
    case 'stale_location':
    case 'missing_location_timestamp':
      return 'the phone’s location was old'
    case 'missing_location':
      return 'no location came from the phone'
    case 'mocked_location':
      return 'the phone was running a fake-location app (mock GPS)'
    case 'mock_status_unavailable':
      return 'the phone could not say whether its location was faked'
    case 'qr_expired':
    case 'expired_offline_activation':
      return 'the QR code had already expired'
    case 'invalid_signature':
      return 'the QR code is not from this class'
    case 'not_enrolled':
      return 'the student is not in this class'
    case 'pin_incorrect':
    case 'pin_mismatch':
    case 'pin_locked':
    case 'pin_required':
      return 'the meeting PIN was missing or wrong'
    case 'duplicate':
      return 'already scanned'
    case 'rate_limited':
      return 'too many tries in a short time'
    default:
      return reason ? reason.replaceAll('_', ' ') : 'the check-in was not accepted'
  }
}

/** How the student sent the check-in. */
export function scanMethodText(channel?: string | null): string | null {
  switch (channel) {
    case 'camera':
      return 'Scanned the QR code'
    case 'image':
      return 'Uploaded a QR photo'
    case 'manual':
      return 'Typed the class code'
    default:
      return null
  }
}

/** The status in plain words, with the colour the dot uses. */
export function statusText(status: AttendanceStatus): string {
  switch (status) {
    case 'present':
      return 'On time'
    case 'late':
      return 'Late'
    case 'absent':
      return 'Absent'
    case 'excused':
      return 'Excused'
    case 'incomplete':
      return 'Left early or missed a scan'
    case 'disputed':
      return 'Under review'
    default:
      return 'Not checked in yet'
  }
}

/** How far from the middle of the class area a student was, as one clear sentence. */
export function distanceText(distanceMeters: number | null, radiusMeters: number | null): string {
  if (distanceMeters === null || !Number.isFinite(distanceMeters)) return 'Distance not known'
  const rounded = Math.round(distanceMeters)
  if (radiusMeters === null) return `${rounded} m from the class area`
  if (rounded <= radiusMeters) return `${rounded} m from the center — inside the class area`
  return `${rounded} m from the center — ${rounded - radiusMeters} m outside the class area`
}
