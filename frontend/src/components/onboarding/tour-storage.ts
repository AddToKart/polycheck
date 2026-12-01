import { APP_TOUR_VERSION, type TourRole } from './tour-content'

export type TourOutcome = 'completed' | 'skipped'

interface StoredTourProgress {
  version: number
  outcome: TourOutcome
}

export interface TourStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export const tourStorageKey = (userId: string, role: TourRole) =>
  `polycheck-app-tour:v${APP_TOUR_VERSION}:${role}:${userId}`

export const readTourOutcome = (
  storage: TourStorage,
  userId: string,
  role: TourRole,
): TourOutcome | null => {
  const raw = storage.getItem(tourStorageKey(userId, role))
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<StoredTourProgress>
    if (
      parsed.version === APP_TOUR_VERSION &&
      (parsed.outcome === 'completed' || parsed.outcome === 'skipped')
    ) {
      return parsed.outcome
    }
  } catch (error) {
    console.warn('Ignoring unreadable PolyCheck tour progress.', error)
  }
  return null
}

export const writeTourOutcome = (
  storage: TourStorage,
  userId: string,
  role: TourRole,
  outcome: TourOutcome,
) => {
  const value: StoredTourProgress = { version: APP_TOUR_VERSION, outcome }
  storage.setItem(tourStorageKey(userId, role), JSON.stringify(value))
}
