'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { ArrowLeft, ArrowRight, Check, Compass } from 'lucide-react'
import type { User } from '@polycheck/shared'
import { Button } from '@/components/ui/button'
import {
  tourHomeFor,
  tourStepsFor,
  type TourRole,
  type TourStep,
} from './tour-content'
import { readTourOutcome, writeTourOutcome, type TourOutcome } from './tour-storage'

interface TourContextValue {
  replay: () => void
}

const TourContext = createContext<TourContextValue | null>(null)

export const useAppTour = () => useContext(TourContext)

const isTourRole = (role: User['role']): role is TourRole =>
  role === 'student' || role === 'teacher'

const wait = (milliseconds: number) =>
  new Promise<void>((resolve) => window.setTimeout(resolve, milliseconds))

const replayHash = '#guided-tour'

const visibleTarget = (targetId: string): HTMLElement | null => {
  const candidates = document.querySelectorAll<HTMLElement>(`[data-tour="${targetId}"]`)
  for (const candidate of candidates) {
    const style = window.getComputedStyle(candidate)
    const rect = candidate.getBoundingClientRect()
    if (
      style.display !== 'none' &&
      style.visibility !== 'hidden' &&
      rect.width > 0 &&
      rect.height > 0
    ) {
      return candidate
    }
  }
  return null
}

const needsNavigationMenu = (targetId: string) =>
  targetId.startsWith('nav-') || targetId === 'account-profile' || targetId === 'report-issue'

const openMobileNavigation = async (targetId: string) => {
  if (window.innerWidth >= 768 || !needsNavigationMenu(targetId) || visibleTarget(targetId)) return
  const trigger = document.querySelector<HTMLButtonElement>('[aria-label="Open navigation menu"]')
  trigger?.click()
  await wait(240)
}

const closeMobileNavigation = () => {
  const trigger = document.querySelector<HTMLButtonElement>('[aria-label="Close menu"]')
  if (trigger && trigger.getBoundingClientRect().width > 0) trigger.click()
}

interface SpotlightRect {
  top: number
  left: number
  width: number
  height: number
}

const paddedRect = (element: HTMLElement): SpotlightRect => {
  const rect = element.getBoundingClientRect()
  const padding = 7
  const left = Math.max(6, rect.left - padding)
  const top = Math.max(6, rect.top - padding)
  return {
    top,
    left,
    width: Math.max(0, Math.min(window.innerWidth - 6, rect.right + padding) - left),
    height: Math.max(0, Math.min(window.innerHeight - 6, rect.bottom + padding) - top),
  }
}

/** Used until the card has been measured. */
const FALLBACK_CARD_HEIGHT = 260

const cardPosition = (rect: SpotlightRect | null, cardHeight: number): CSSProperties => {
  const viewportWidth = window.innerWidth
  const viewportHeight = window.innerHeight
  const width = Math.min(380, viewportWidth - 24)
  if (!rect) {
    return {
      width,
      left: Math.max(12, (viewportWidth - width) / 2),
      top: '50%',
      transform: 'translateY(-50%)',
    }
  }

  // The whole card, and so its buttons, must stay on screen whatever the target needs.
  const lowestTop = Math.max(12, viewportHeight - cardHeight - 12)
  const onScreen = (top: number) => Math.max(12, Math.min(top, lowestTop))

  if (rect.left + rect.width + width + 26 <= viewportWidth) {
    return { width, left: rect.left + rect.width + 14, top: onScreen(rect.top) }
  }
  const left = Math.min(
    viewportWidth - width - 12,
    Math.max(12, rect.left + rect.width / 2 - width / 2),
  )
  const below = rect.top + rect.height + 14
  const above = rect.top - cardHeight - 14
  if (below <= lowestTop) return { width, left, top: below }
  if (above >= 12) return { width, left, top: above }
  // Neither side has room: use the end of the screen farther from the target.
  const targetIsLow = rect.top + rect.height / 2 > viewportHeight / 2
  return { width, left, top: targetIsLow ? 12 : lowestTop }
}

/** On a short phone, lift a centred target so the card fits underneath it. */
const makeRoomForCard = (element: HTMLElement, cardHeight: number) => {
  if (window.innerWidth >= 768 || cardHeight <= 0) return
  const bounds = element.getBoundingClientRect()
  const fitsBelow = bounds.bottom + cardHeight + 33 <= window.innerHeight
  const fitsAbove = bounds.top >= cardHeight + 33
  // 84px keeps the target clear of the fixed phone header.
  if (!fitsBelow && !fitsAbove && bounds.top > 84) {
    window.scrollBy?.({ top: bounds.top - 84, behavior: 'instant' })
  }
}

function GuidedTour({
  steps,
  home,
  onExit,
}: {
  steps: TourStep[]
  home: string
  onExit: (outcome: TourOutcome) => void
}) {
  const maskId = useId().replaceAll(':', '')
  const router = useRouter()
  const pathname = usePathname()
  const [index, setIndex] = useState(0)
  const [spotlight, setSpotlight] = useState<{ stepId: string; rect: SpotlightRect } | null>(null)
  const nextButtonRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLElement>(null)
  const direction = useRef(1)
  const [cardHeight, setCardHeight] = useState(FALLBACK_CARD_HEIGHT)
  // Each step has different text and a resize moves the spotlight, so measure again for both.
  useLayoutEffect(() => {
    const height = dialogRef.current?.offsetHeight
    if (height) setCardHeight(height)
  }, [index, spotlight])
  const step = steps[index]
  const rect = spotlight?.stepId === step.id ? spotlight.rect : null
  const destination = step.route ?? home

  useEffect(() => {
    if (pathname !== destination) {
      router.replace(destination, { scroll: false })
      return
    }
    let cancelled = false
    let observer: ResizeObserver | undefined
    let refresh: (() => void) | undefined

    const prepare = async () => {
      if (!step.target) return
      if (!needsNavigationMenu(step.target)) closeMobileNavigation()
      await openMobileNavigation(step.target)
      if (cancelled) return
      let element = visibleTarget(step.target)
      for (let attempt = 0; !element && attempt < 8 && !cancelled; attempt += 1) {
        await wait(100)
        element = visibleTarget(step.target)
      }
      if (cancelled) return
      if (!element) {
        if (step.optional) setIndex((current) => current + direction.current)
        return
      }
      element.scrollIntoView?.({ block: 'center', inline: 'nearest', behavior: 'instant' })
      makeRoomForCard(element, dialogRef.current?.offsetHeight ?? 0)
      const target = element
      refresh = () => {
        const current = visibleTarget(step.target!)
        const bounds = current ? paddedRect(current) : null
        setSpotlight(bounds?.width && bounds.height ? { stepId: step.id, rect: bounds } : null)
      }
      refresh()
      window.addEventListener('resize', refresh)
      window.addEventListener('scroll', refresh, true)
      if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(refresh)
        observer.observe(target)
      }
    }

    void prepare()
    return () => {
      cancelled = true
      observer?.disconnect()
      if (refresh) {
        window.removeEventListener('resize', refresh)
        window.removeEventListener('scroll', refresh, true)
      }
    }
  }, [destination, pathname, router, step])

  useEffect(() => {
    nextButtonRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onExit('skipped')
      if (event.key !== 'Tab') return
      const controls = dialogRef.current?.querySelectorAll<HTMLButtonElement>('button')
      if (!controls?.length) return
      const first = controls[0]
      const last = controls[controls.length - 1]
      if (!dialogRef.current?.contains(document.activeElement) ||
          (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
        event.preventDefault()
        const destination = event.shiftKey ? last : first
        destination.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [index, onExit])

  const finishOrAdvance = () => {
    if (index === steps.length - 1) {
      onExit('completed')
      return
    }
    direction.current = 1
    setIndex((current) => current + 1)
  }

  return (
    <div className="fixed inset-0 z-[80]" aria-live="polite">
      <svg className="absolute inset-0 size-full" aria-hidden="true">
        <defs>
          <mask id={maskId}>
            <rect width="100%" height="100%" fill="white" />
            {rect ? (
              <rect
                x={rect.left}
                y={rect.top}
                width={rect.width}
                height={rect.height}
                fill="black"
              />
            ) : null}
          </mask>
        </defs>
        <rect width="100%" height="100%" fill="rgba(10, 10, 10, 0.76)" mask={`url(#${maskId})`} />
      </svg>

      {rect ? (
        <div
          className="pointer-events-none fixed border-2 border-golden shadow-[0_8px_32px_rgba(0,0,0,0.38)] transition-[top,left,width,height] duration-200 motion-reduce:transition-none"
          style={rect}
          aria-hidden="true"
        />
      ) : null}

      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="polycheck-tour-title"
        aria-describedby="polycheck-tour-description"
        className="fixed max-h-[calc(100dvh-24px)] overflow-y-auto border border-golden bg-white shadow-[0_18px_50px_rgba(0,0,0,0.32)] dark:bg-zinc-950"
        style={cardPosition(rect, cardHeight)}
      >
        <div className="flex items-center justify-between border-b border-zinc-200 bg-maroon px-4 py-3 text-white dark:border-zinc-800 dark:bg-golden dark:text-maroon-dark">
          <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider">
            <Compass className="size-4" aria-hidden="true" />
            Guided tour
          </span>
          <span className="text-xs font-semibold tabular-nums opacity-80">
            {index + 1} / {steps.length}
          </span>
        </div>
        <div className="p-4 sm:p-5">
          <h2 id="polycheck-tour-title" className="font-heading text-xl font-bold text-foreground">
            {step.title}
          </h2>
          <p id="polycheck-tour-description" className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-300">
            {step.description}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => onExit('skipped')}>
              Skip tour
            </Button>
            <div className="flex items-center gap-2">
              {index > 0 ? (
                <Button type="button" variant="outline" size="sm" onClick={() => {
                  direction.current = -1
                  setIndex((current) => current - 1)
                }}>
                  <ArrowLeft aria-hidden="true" />
                  Back
                </Button>
              ) : null}
              <Button ref={nextButtonRef} type="button" size="sm" onClick={finishOrAdvance}>
                {index === steps.length - 1 ? <Check aria-hidden="true" /> : null}
                {index === steps.length - 1 ? 'Finish' : 'Next'}
                {index === steps.length - 1 ? null : <ArrowRight aria-hidden="true" />}
              </Button>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}

export function AppTourProvider({ user, children }: { user: User; children: ReactNode }) {
  const router = useRouter()
  const pathname = usePathname() ?? ''
  const role = isTourRole(user.role) ? user.role : null
  const [active, setActive] = useState(false)
  const checkedAccountRef = useRef<string | null>(null)

  const home = role ? tourHomeFor(role) : null
  const steps = useMemo(() => role ? tourStepsFor(role) : [], [role])

  const requestStart = useCallback(() => {
    if (!role || !home) return
    if (pathname !== home) {
      router.push(`${home}${replayHash}`)
      return
    }
    setActive(true)
  }, [home, pathname, role, router])

  useEffect(() => {
    if (!role || pathname !== home || user.mustChangePassword || active) return
    const accountKey = `${role}:${user.id}`
    if (checkedAccountRef.current === accountKey && window.location.hash !== replayHash) return
    const consider = () => {
      if (document.getElementById('privacy-consent-title')) return
      const replay = window.location.hash === replayHash
      const tab = new URLSearchParams(window.location.search).get('tab')
      if (!replay && tab && tab !== 'dashboard') return
      if (!replay && checkedAccountRef.current === accountKey) return
      checkedAccountRef.current = accountKey
      observer.disconnect()
      if (replay) {
        window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
        requestStart()
        return
      }
      try {
        if (!readTourOutcome(window.localStorage, user.id, role)) requestStart()
      } catch (error) {
        console.warn('PolyCheck could not read tour progress; showing it for this session.', error)
        requestStart()
      }
    }
    const observer = new MutationObserver(consider)
    const timer = window.setTimeout(() => {
      observer.observe(document.body, { childList: true, subtree: true })
      consider()
    }, 360)
    return () => {
      window.clearTimeout(timer)
      observer.disconnect()
    }
  }, [active, home, pathname, requestStart, role, user.id, user.mustChangePassword])

  const exit = useCallback((outcome: TourOutcome) => {
    if (role) {
      try {
        writeTourOutcome(window.localStorage, user.id, role, outcome)
      } catch (error) {
        console.warn('PolyCheck could not save tour progress on this browser.', error)
      }
    }
    closeMobileNavigation()
    setActive(false)
  }, [role, user.id])

  const value = useMemo<TourContextValue>(() => ({ replay: requestStart }), [requestStart])

  return (
    <TourContext.Provider value={value}>
      <div className="contents" inert={active}>{children}</div>
      {active && home ? <GuidedTour steps={steps} home={home} onExit={exit} /> : null}
    </TourContext.Provider>
  )
}
