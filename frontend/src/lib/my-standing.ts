import type { AttendanceStanding } from '@polycheck/shared'
import { api } from '@/lib/api-client'
import { recall, remember } from '@/lib/remembered'

/** Long enough for one screen's parts to share an answer, short enough that a visit is fresh. */
const SHARED_FOR_MS = 5_000
const SLOT = 'standing-request'

interface Shared {
  at: number
  request: Promise<AttendanceStanding[]>
}

/**
 * The student's standing, asked for once however many parts of a screen need it. The notice at
 * the top asks as the page opens, and the panel below, which appears later, gets the same answer.
 */
export function loadMyStanding(): Promise<AttendanceStanding[]> {
  const earlier = recall<Shared | null>(SLOT)?.value
  if (earlier && Date.now() - earlier.at < SHARED_FOR_MS) return earlier.request
  const request = Promise.resolve().then(() => api.getMyStanding())
  remember<Shared | null>(SLOT, { at: Date.now(), request })
  // A failed answer is not shared: the next one to ask tries again.
  request.catch(() => remember<Shared | null>(SLOT, null))
  return request
}
