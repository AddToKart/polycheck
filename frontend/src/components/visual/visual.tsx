'use client'

/**
 * The small visual pieces that give lists and figures something to hold on to. Each one carries
 * information (who, when, how well, happening now); none is there only to decorate.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** The nested squares of the attendance QR code, used as a watermark. */
export function FinderMark({ className, pulse = false }: { className?: string; pulse?: boolean }) {
  return (
    <>
      <span aria-hidden="true" className={cn('finder', className)} />
      {pulse ? <span aria-hidden="true" className={cn('finder finder-pulse opacity-0', className)} /> : null}
    </>
  )
}

/** A square dot that sends out a ripple: something is happening right now. */
export function LiveDot({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cn('relative inline-flex h-2 w-2 shrink-0 text-emerald-600 dark:text-emerald-400', className)}>
      <span className="live-ping absolute inset-0 bg-current" />
      <span className="relative h-2 w-2 bg-current" />
    </span>
  )
}

const TITLES = /^(prof|dr|engr|atty|mr|mrs|ms|sir)\.?$/i

export function initialsOf(name: string) {
  const words = name.trim().split(/\s+/).filter((word) => word && !TITLES.test(word))
  return words.slice(0, 2).map((word) => word[0]?.toUpperCase() ?? '').join('') || '?'
}

/** The same name or code always gets the same tone, so people and subjects become recognisable. */
export function toneIndex(key: string, tones: number) {
  let hash = 0
  for (let index = 0; index < key.length; index += 1) hash = (hash * 31 + key.charCodeAt(index)) >>> 0
  return hash % tones
}

const TONES = [
  'bg-maroon text-golden',
  'bg-maroon-dark text-golden',
  'bg-golden text-maroon-dark',
  'bg-[#9B2C2E] text-white',
  'bg-[#2B1214] text-golden',
]

const MONOGRAM_SIZES = { sm: 'h-8 w-8 text-xs', md: 'h-10 w-10 text-sm', lg: 'h-14 w-14 text-lg' }

/** A person's initials in a square. */
export function Monogram({ name, size = 'md', className }: { name: string; size?: keyof typeof MONOGRAM_SIZES; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center font-heading font-bold shadow-[inset_0_0_0_1px_rgba(255,223,0,0.35)]',
        MONOGRAM_SIZES[size],
        TONES[toneIndex(name, TONES.length)],
        className,
      )}
    >
      {initialsOf(name)}
    </span>
  )
}

/** A subject's code stacked in a square, such as CCIS over 3104. */
export function CodeTile({ code, size = 'md', className }: { code: string; size?: 'md' | 'lg'; className?: string }) {
  const parts = code.trim().split(/[\s-]+/)
  const top = parts.length > 1 ? parts.slice(0, -1).join(' ') : ''
  const bottom = parts[parts.length - 1] ?? code
  return (
    <span
      aria-hidden="true"
      className={cn(
        'relative inline-flex shrink-0 flex-col items-center justify-center overflow-hidden text-center leading-none shadow-[inset_0_0_0_1px_rgba(255,223,0,0.35)]',
        size === 'lg' ? 'h-16 w-16' : 'h-12 w-12',
        TONES[toneIndex(code, 2)],
        className,
      )}
    >
      {top ? <span className="max-w-full truncate px-0.5 text-[10px] font-bold uppercase tracking-wider opacity-80">{top.slice(0, 6)}</span> : null}
      <span className={cn('max-w-full truncate px-0.5 font-heading font-bold', size === 'lg' ? 'text-lg' : 'text-sm')}>{bottom.slice(0, 6)}</span>
    </span>
  )
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']

export function dateParts(date: string) {
  const [year, month, day] = date.slice(0, 10).split('-').map(Number)
  if (!year || !month || !day) return null
  return { month: MONTHS[month - 1] ?? '', day, weekday: WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()] ?? '' }
}

/**
 * A torn-off calendar page. It repeats a date that is written beside it, so screen readers skip it.
 * `today` fills it gold.
 */
export function DateTile({ date, today = false, className }: { date: string; today?: boolean; className?: string }) {
  const parts = dateParts(date)
  if (!parts) return null
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex w-12 shrink-0 flex-col border text-center leading-none',
        today ? 'border-maroon bg-golden text-maroon-dark' : 'border-zinc-200 bg-white text-foreground dark:border-zinc-700 dark:bg-zinc-950',
        className,
      )}
    >
      <span className={cn('py-1 text-[10px] font-bold tracking-widest', today ? 'bg-maroon-dark text-golden' : 'bg-maroon text-white')}>{parts.month}</span>
      <span className="pt-1 font-heading text-lg font-bold">{parts.day}</span>
      <span className="pb-1 text-[10px] font-semibold tracking-wider opacity-60">{parts.weekday}</span>
    </span>
  )
}

/**
 * How well something is attended, against the required rate. Below the requirement the bar turns
 * amber; the tick marks where the requirement is.
 */
export function RateMeter({
  rate,
  target,
  className,
  fillClassName,
  tickClassName,
  label,
}: {
  rate: number
  target?: number
  className?: string
  fillClassName?: string
  tickClassName?: string
  label?: string
}) {
  const clamped = Math.max(0, Math.min(100, rate))
  const below = target !== undefined && rate < target
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn('relative block h-1.5 w-full bg-zinc-200/80 dark:bg-zinc-700/70', className)}
    >
      <span
        className={cn('grow-x absolute inset-y-0 left-0', below ? 'bg-golden-dark' : 'bg-maroon dark:bg-golden', fillClassName)}
        style={{ width: `${clamped}%` }}
      />
      {target !== undefined ? (
        <span className={cn('absolute -inset-y-0.5 w-0.5 bg-foreground/70', tickClassName)} style={{ left: `calc(${Math.min(target, 99.4)}% - 1px)` }} />
      ) : null}
    </span>
  )
}

/** A square dial for the one rate a block is about. The figure is real text in the middle. */
export function SquareGauge({
  rate,
  target,
  size = 112,
  caption,
  onDark = false,
  className,
}: {
  rate: number | null
  target?: number
  size?: number
  caption?: ReactNode
  /** For use on a maroon background. */
  onDark?: boolean
  className?: string
}) {
  const clamped = rate === null ? 0 : Math.max(0, Math.min(100, rate))
  const below = rate !== null && target !== undefined && rate < target
  return (
    <span className={cn('relative inline-flex shrink-0 items-center justify-center', className)} style={{ width: size, height: size }}>
      <svg aria-hidden="true" viewBox="0 0 100 100" className="absolute inset-0 h-full w-full">
        <rect x="5" y="5" width="90" height="90" fill="none" strokeWidth="8" className={onDark ? 'stroke-white/15' : 'stroke-zinc-200 dark:stroke-zinc-700'} />
        {rate !== null && clamped > 0 ? (
          <rect
            x="5"
            y="5"
            width="90"
            height="90"
            fill="none"
            strokeWidth="8"
            pathLength={100}
            strokeDasharray="100 100"
            className={cn('draw-gauge', below ? 'stroke-golden-dark' : onDark ? 'stroke-golden' : 'stroke-maroon dark:stroke-golden')}
            style={{ strokeDashoffset: 100 - clamped }}
          />
        ) : null}
      </svg>
      <span className="relative flex flex-col items-center leading-tight">
        <span className={cn('font-heading text-2xl font-bold', onDark ? 'text-golden' : 'text-foreground')}>
          {rate === null ? '—' : `${rate}%`}
        </span>
        {caption ? <span className={cn('max-w-[5.5rem] text-center text-[11px]', onDark ? 'text-white/75' : 'text-zinc-500 dark:text-zinc-400')}>{caption}</span> : null}
      </span>
    </span>
  )
}

const NUMBER = /^(\d{1,7})(\.\d+)?(%?)$/

/** Figures already counted up on a page, so going back to it shows them at once. */
const counted = new Set<string>()

function mayAnimate() {
  if (process.env.NODE_ENV === 'test') return false
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

/** A figure that counts up to its value, and from the old value to the new one after a refresh. */
export function CountUp({ value, duration = 700 }: { value: ReactNode; duration?: number }) {
  const text = typeof value === 'number' || typeof value === 'string' ? String(value) : null
  const [shown, setShown] = useState<string | null>(null)
  const previous = useRef(0)

  useIsoLayoutEffect(() => {
    const match = text === null ? null : NUMBER.exec(text)
    if (!match) return
    const target = Number(`${match[1]}${match[2] ?? ''}`)
    const start = previous.current
    previous.current = target
    const seen = `${window.location.pathname}|${text}`
    const replay = start === 0 && counted.has(seen)
    counted.add(seen)
    if (replay || start === target || !mayAnimate()) return
    const decimals = match[2] ? match[2].length - 1 : 0
    const format = (current: number) => `${current.toFixed(decimals)}${match[3]}`
    const began = performance.now()
    let frame = 0
    const step = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - began) / duration))
      if (progress >= 1) {
        setShown(null)
        return
      }
      setShown(format(start + (target - start) * (1 - (1 - progress) ** 3)))
      frame = requestAnimationFrame(step)
    }
    setShown(format(start))
    frame = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(frame)
      setShown(null)
    }
  }, [text, duration])

  return <>{shown ?? value}</>
}

/** Nothing to show yet: what that means, and what to do next. */
export function EmptyState({
  icon,
  title,
  message,
  children,
  className,
}: {
  icon: ReactNode
  title: string
  message?: ReactNode
  /** The buttons that lead somewhere useful. */
  children?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('relative overflow-hidden px-4 py-10 text-center', className)}>
      <div className="relative mx-auto flex h-20 w-20 items-center justify-center">
        <FinderMark className="inset-0 m-auto h-14 w-14 [--finder-color:#7B1113] dark:[--finder-color:#FFDF00]" />
        <span aria-hidden="true" className="relative flex h-11 w-11 items-center justify-center bg-maroon text-golden [&_svg]:h-5 [&_svg]:w-5">
          {icon}
        </span>
      </div>
      <p className="mt-3 font-heading text-lg font-bold text-foreground">{title}</p>
      {message ? <p className="mx-auto mt-1 max-w-md text-sm text-zinc-600 dark:text-zinc-400">{message}</p> : null}
      {children ? <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div> : null}
    </div>
  )
}

const bar = (width: string, height = 'h-3'): ReactNode => <span className={cn('skeleton block', height)} style={{ width } as CSSProperties} />

/** The outline of a list while it loads, so the page does not jump when it arrives. */
export function RowsSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="divide-y divide-zinc-100 border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-center gap-3 px-4 py-3">
          <span className="skeleton block h-10 w-10 shrink-0" />
          <span className="min-w-0 flex-1 space-y-2">
            {bar(`${52 - (index % 3) * 9}%`, 'h-3.5')}
            {bar(`${34 - (index % 2) * 8}%`)}
          </span>
          <span className="skeleton block h-6 w-20 shrink-0 max-sm:hidden" />
        </div>
      ))}
    </div>
  )
}

export function FiguresSkeleton({ figures = 4 }: { figures?: number }) {
  return (
    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
      {Array.from({ length: figures }, (_, index) => (
        <div key={index} className="space-y-3 border border-t-[3px] border-zinc-200 border-t-maroon/40 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
          {bar('60%')}
          {bar('38%', 'h-7')}
          {bar('78%', 'h-2')}
        </div>
      ))}
    </div>
  )
}
