'use client'

import { AlertTriangle, MapPinOff, ShieldAlert } from 'lucide-react'
import { REFUSED_LOCATION_NOTE, formatTimeOfDay } from '@polycheck/shared/utils'
import { MapMarker, MarkerContent, MarkerPopup } from '@/components/ui/map'
import { denialReasonText, scanMethodText } from '@/lib/map-copy'
import { cn } from '@/lib/utils'
import { radarDistanceCopy, type RadarPin, type RadarPinState } from './radar-data'

/** Colour, words and how loud each kind of dot is. Accepted dots are calm; refused ones blink. */
export const PIN_STYLES: Record<RadarPinState, { label: string; dot: string; text: string; refused: boolean }> = {
  on_time: { label: 'On time', dot: 'bg-emerald-600 text-white ring-emerald-200', text: 'text-emerald-700 dark:text-emerald-400', refused: false },
  late: { label: 'Late', dot: 'bg-golden text-maroon-dark ring-yellow-100', text: 'text-yellow-700 dark:text-yellow-300', refused: false },
  checked_in: { label: 'Checked in', dot: 'bg-emerald-600 text-white ring-emerald-200', text: 'text-emerald-700 dark:text-emerald-400', refused: false },
  outside: { label: 'Outside the class area', dot: 'bg-red-600 text-white ring-red-300', text: 'text-red-600 dark:text-red-400', refused: true },
  fake_gps: { label: 'Fake GPS', dot: 'bg-red-800 text-white ring-red-400', text: 'text-red-700 dark:text-red-400', refused: true },
  refused: { label: 'Not accepted', dot: 'bg-red-600 text-white ring-red-300', text: 'text-red-600 dark:text-red-400', refused: true },
}

const initials = (name: string) => {
  const parts = name
    .replace(/,/g, ' ')
    .split(/\s+/)
    .filter((part) => /^[A-Za-zÀ-ÿ]/.test(part))
  // "Reyes, Ana" and "Ana Reyes" both read AR.
  const ordered = name.includes(',') ? [...parts.slice(1), parts[0]] : parts
  return ((ordered[0]?.[0] ?? '') + (ordered.length > 1 ? (ordered.at(-1)?.[0] ?? '') : '')).toUpperCase() || '?'
}

/** "Reyes, Ana M." → Ana; "Ana Reyes" → Ana. */
function firstName(name: string): string {
  const [last, rest] = name.split(',')
  return ((rest ?? last).trim().split(/\s+/)[0] ?? name).trim()
}

/** The words under a refused dot, so the map reads without tapping. */
function badgeOf(pin: RadarPin): string | null {
  if (pin.state === 'fake_gps') return `Fake GPS · ${firstName(pin.studentName)}`
  if (pin.state === 'outside') return pin.outsideMeters !== null ? `${Math.round(pin.outsideMeters)} m out` : 'Outside'
  if (pin.state === 'refused') return 'Refused'
  return null
}

/**
 * One student on the check-in map: initials in a square marker, coloured by what happened. Refused check-ins blink
 * and carry a short label (how far outside, Fake GPS); tapping any of them gives the full story.
 */
export function RadarPinMarker({ pin, showLabel = true }: { pin: RadarPin; showLabel?: boolean }) {
  const style = PIN_STYLES[pin.state]
  const badge = showLabel ? badgeOf(pin) : null
  return (
    <MapMarker latitude={pin.latitude} longitude={pin.longitude}>
      <MarkerContent>
        <span
          data-testid="radar-pin"
          data-denied={style.refused ? 'true' : 'false'}
          data-state={pin.state}
          data-fake-gps={pin.state === 'fake_gps' ? 'true' : undefined}
          title={`${pin.studentName} · ${style.label}`}
          className="group relative flex cursor-pointer flex-col items-center"
        >
          {style.refused ? (
            <span
              aria-hidden="true"
              className="absolute top-0 h-7 w-7 animate-ping bg-red-500/50 motion-reduce:hidden"
              style={{ animationDuration: pin.state === 'fake_gps' ? '0.9s' : '1.4s' }}
            />
          ) : null}
          <span
            aria-hidden="true"
            className={cn(
              'relative flex h-7 w-7 items-center justify-center border-2 border-white text-[10px] font-bold shadow-[0_2px_6px_rgba(0,0,0,0.45)] ring-2 transition-transform group-hover:scale-110 motion-reduce:transition-none',
              style.dot,
            )}
          >
            {pin.state === 'fake_gps' ? <ShieldAlert className="h-3.5 w-3.5" /> : initials(pin.studentName)}
            {pin.state === 'refused' ? (
              <span className="absolute -right-1.5 -top-1.5 flex h-3.5 w-3.5 items-center justify-center border border-white bg-zinc-900 text-[9px] text-white">
                !
              </span>
            ) : null}
          </span>
          {badge ? (
            <span
              className={cn(
                'mt-0.5 whitespace-nowrap border border-white/70 px-1 text-[10px] font-bold uppercase tracking-wide text-white shadow',
                pin.state === 'fake_gps' ? 'bg-red-800' : 'bg-red-600',
              )}
            >
              {badge}
            </span>
          ) : null}
        </span>
      </MarkerContent>
      <MarkerPopup closeButton>
        <PinStory pin={pin} />
      </MarkerPopup>
    </MapMarker>
  )
}

/** What a professor reads after tapping a dot. */
export function PinStory({ pin }: { pin: RadarPin }) {
  const style = PIN_STYLES[pin.state]
  const method = scanMethodText(pin.channel)
  return (
    <div className="min-w-[210px] max-w-[260px]">
      <p className="text-sm font-bold text-maroon-dark dark:text-white">{pin.studentName}</p>
      {pin.studentNumber ? <p className="text-xs text-zinc-500 dark:text-zinc-400">{pin.studentNumber}</p> : null}
      <p className={cn('mt-1.5 flex items-center gap-1 text-sm font-bold', style.text)}>
        {pin.state === 'fake_gps' ? <ShieldAlert className="h-4 w-4" aria-hidden="true" /> : null}
        {pin.state === 'outside' ? <MapPinOff className="h-4 w-4" aria-hidden="true" /> : null}
        {pin.state === 'refused' ? <AlertTriangle className="h-4 w-4" aria-hidden="true" /> : null}
        {pin.state === 'fake_gps' ? 'Fake GPS (mock location): refused' : style.refused ? 'Not accepted' : style.label}
      </p>
      <p data-testid="radar-distance-copy" className="text-xs font-semibold text-zinc-700 tabular-nums dark:text-zinc-200">
        {radarDistanceCopy({
          studentNumber: pin.studentNumber,
          distanceMeters: pin.distanceMeters,
          denied: style.refused,
          outsideMeters: pin.outsideMeters,
        })}
      </p>
      <div className="mt-1 space-y-0.5 text-xs text-zinc-600 dark:text-zinc-300">
        <p>
          {style.refused ? 'Tried at' : 'Checked in at'} {formatTimeOfDay(pin.timestamp)}
        </p>
        {method ? <p>{method}</p> : null}
      </div>
      {style.refused ? (
        <p className="mt-1 text-xs font-semibold text-red-600 dark:text-red-400">Why: {denialReasonText(pin.reason)}</p>
      ) : null}
      {style.refused ? (
        <p data-testid="radar-approximate-note" className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
          {REFUSED_LOCATION_NOTE}
        </p>
      ) : null}
    </div>
  )
}

/** The key under a check-in map. */
export function RadarLegend({ className, dark = false }: { className?: string; dark?: boolean }) {
  const states: RadarPinState[] = ['on_time', 'late', 'outside', 'fake_gps', 'refused']
  return (
    <ul className={cn('flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs font-semibold', className)} aria-label="Map key">
      {states.map((state) => (
        <li key={state} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={cn('flex h-3.5 w-3.5 items-center justify-center border border-white ring-1', PIN_STYLES[state].dot)} />
          {PIN_STYLES[state].label}
        </li>
      ))}
      <li className="flex items-center gap-1.5">
        <span aria-hidden="true" className={cn('h-0 w-4 border-t-2 border-dashed', dark ? 'border-golden' : 'border-maroon dark:border-golden')} />
        Class area
      </li>
      <li className="basis-full font-normal opacity-80">Refused dots show the distance and a rough direction, not the exact spot.</li>
    </ul>
  )
}
