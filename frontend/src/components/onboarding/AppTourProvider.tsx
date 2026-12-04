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
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowRight, Check, Compass } from 'lucide-react'
import type { User } from '@polycheck/shared'
import { Button } from '@/components/ui/button'
import {
  tourHomeFor,
  tourStepsFor,
  whatsNewFor,
  type TourRole,
  type TourStep,
} from './tour-content'
import { hasSeenWhatsNew, markWhatsNewSeen, readTourOutcome, writeTourOutcome, type TourOutcome } from './tour-storage'
import styles from './tour-motion.module.css'

interface TourContextValue {
  replay: () => void
}

const TourContext = createContext<TourContextValue | null>(null)

export const useAppTour = () => useContext(TourContext)

const isTourRole = (role: User['role']): role is TourRole =>
  role === 'student' || role === 'teacher' || role === 'super_admin'

const replayHash = '#guided-tour'

const WHATS_NEW_INTRO = {
  id: 'whats-new-intro',
  title: 'What’s new in PolyCheck',
  description: 'A few things changed since your tour. This takes a minute; you can skip it, and replay the full tour from your profile.',
}
const loadingSelector = '[data-tour-loading]'
const maxStepWait = 2800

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

const cardPosition = (rect: SpotlightRect | null, cardHeight: number, waiting: boolean): CSSProperties => {
  const viewportWidth = window.innerWidth
  const viewportHeight = window.innerHeight
  const width = Math.min(380, viewportWidth - 24)
  if (!rect) {
    return {
      width,
      left: Math.max(12, (viewportWidth - width) / 2),
      top: waiting ? Math.max(12, viewportHeight - cardHeight - 12) : Math.max(12, (viewportHeight - cardHeight) / 2),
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
  const [resolution, setResolution] = useState<{ stepId: string; rect: SpotlightRect | null } | null>(null)
  const nextButtonRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLElement>(null)
  const direction = useRef(1)
  const requestedRoute = useRef<string | null>(null)
  const [cardHeight, setCardHeight] = useState(FALLBACK_CARD_HEIGHT)
  const step = steps[index]
  const result = resolution?.stepId === step.id ? resolution : null
  const rect = result?.rect ?? null
  const destination = step.route ?? home
  const waiting = !result && (pathname !== destination || Boolean(step.target))
  const unavailable = Boolean(result && !rect && step.target)
  let statusText = `Step ${index + 1} of ${steps.length}`
  if (waiting) statusText = pathname !== destination ? 'Opening the next page…' : 'Finding this control…'
  if (unavailable) statusText = 'This control isn’t available right now. You can continue the tour.'

  useLayoutEffect(() => {
    const card = dialogRef.current
    if (!card) return
    const measure = () => {
      if (card.offsetHeight) setCardHeight(card.offsetHeight)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(card)
    return () => observer.disconnect()
  }, [index, waiting, unavailable])

  useEffect(() => {
    if (pathname !== destination && requestedRoute.current !== step.id) {
      requestedRoute.current = step.id
      router.replace(destination, { scroll: false })
    }
    if (pathname === destination) requestedRoute.current = null
  }, [destination, pathname, router, step.id])

  useLayoutEffect(() => {
    const setUnavailable = () => setResolution({ stepId: step.id, rect: null })
    if (pathname !== destination) {
      const timeout = window.setTimeout(setUnavailable, maxStepWait)
      return () => window.clearTimeout(timeout)
    }
    const targetId = step.target
    if (!targetId) {
      closeMobileNavigation()
      return
    }

    const useDrawer = needsNavigationMenu(targetId)
    if (!useDrawer) closeMobileNavigation()
    let target: HTMLElement | null = null
    let frame = 0
    let missingTimer: number | undefined
    let timeout: number | undefined
    let expired = false
    const startWait = () => {
      if (expired || timeout !== undefined) return
      timeout = window.setTimeout(() => {
        timeout = undefined
        expired = true
        setUnavailable()
      }, maxStepWait)
    }
    const queue = () => {
      if (!frame) frame = window.requestAnimationFrame(update)
    }
    const sizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(queue)
    const update = () => {
      frame = 0
      const drawer = document.querySelector<HTMLElement>('[data-tour-drawer]')
      if (useDrawer && window.innerWidth < 768 && !drawer) {
        document.querySelector<HTMLButtonElement>('[aria-label="Open navigation menu"]')?.click()
      }
      const element = visibleTarget(targetId)
      const loading = document.querySelector(loadingSelector)
      if (!element || (loading && !useDrawer)) {
        if (target) {
          sizeObserver?.unobserve(target)
          target = null
          setResolution(null)
        }
        startWait()
        // A settled page can omit controls based on the user's role or setup.
        if (!loading && !expired && missingTimer === undefined) {
          missingTimer = window.setTimeout(() => {
            missingTimer = undefined
            if (!expired && !visibleTarget(targetId) && !document.querySelector(loadingSelector)) {
              if (step.optional) {
                setResolution(null)
                setIndex((current) => current + direction.current)
              } else {
                window.clearTimeout(timeout)
                timeout = undefined
                expired = true
                setUnavailable()
              }
            }
          }, 450)
        }
        return
      }
      // The drawer reports a bounding box while it is still sliding in.
      if (drawer?.contains(element) && drawer.getAnimations?.().some((animation) => animation.playState === 'running')) {
        startWait()
        queue()
        return
      }
      if (target !== element) {
        if (target) sizeObserver?.unobserve(target)
        target = element
        sizeObserver?.observe(target)
        element.scrollIntoView?.({ block: 'center', inline: 'nearest', behavior: 'instant' })
        makeRoomForCard(element, dialogRef.current?.offsetHeight ?? 0)
      }
      const bounds = paddedRect(element)
      if (!bounds.width || !bounds.height) {
        startWait()
        return
      }
      window.clearTimeout(missingTimer)
      missingTimer = undefined
      window.clearTimeout(timeout)
      timeout = undefined
      expired = false
      setResolution((previous) => (
        previous?.stepId === step.id && previous.rect?.top === bounds.top &&
        previous.rect.left === bounds.left && previous.rect.width === bounds.width &&
        previous.rect.height === bounds.height
      ) ? previous : { stepId: step.id, rect: bounds })
    }

    const surface = document.querySelector('[data-tour-surface]')
    const observer = new MutationObserver(queue)
    if (surface) observer.observe(surface, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class', 'data-tour-loading'] })
    if (surface instanceof HTMLElement && surface.firstElementChild) sizeObserver?.observe(surface.firstElementChild)
    window.addEventListener('resize', queue)
    window.addEventListener('scroll', queue, { capture: true, passive: true })
    update()
    return () => {
      observer.disconnect()
      sizeObserver?.disconnect()
      window.cancelAnimationFrame(frame)
      window.clearTimeout(missingTimer)
      window.clearTimeout(timeout)
      window.removeEventListener('resize', queue)
      window.removeEventListener('scroll', queue, true)
    }
  }, [destination, pathname, step])

  useEffect(() => {
    if (nextButtonRef.current?.disabled) dialogRef.current?.focus({ preventScroll: true })
    else nextButtonRef.current?.focus({ preventScroll: true })
  }, [index])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onExit('skipped')
      }
      if (event.key !== 'Tab') return
      const controls = dialogRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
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
  }, [onExit])

  const finishOrAdvance = () => {
    if (waiting) return
    if (index === steps.length - 1) {
      onExit('completed')
      return
    }
    direction.current = 1
    setResolution(null)
    setIndex((current) => current + 1)
  }

  return createPortal(
    <div className="fixed inset-0 z-[80]" data-tour-phase={waiting ? 'waiting' : unavailable ? 'unavailable' : 'ready'}>
      <svg className={`absolute inset-0 size-full ${styles.scrim}`} aria-hidden="true">
        <defs>
          <mask id={maskId}>
            <rect width="100%" height="100%" fill="white" />
            {rect ? (
              <rect
                className={styles.aperture}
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
          className={`pointer-events-none fixed border-2 border-golden shadow-[0_8px_32px_rgba(0,0,0,0.38)] ${styles.aperture}`}
          data-tour-spotlight
          style={rect}
          aria-hidden="true"
        />
      ) : null}

      <section
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby="polycheck-tour-title"
        aria-describedby="polycheck-tour-description"
        className={`fixed flex max-h-[calc(100dvh-24px)] flex-col border border-golden bg-white shadow-[0_18px_50px_rgba(0,0,0,0.32)] outline-none dark:bg-zinc-950 ${styles.card}`}
        style={cardPosition(rect, cardHeight, waiting)}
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
        <div className="h-0.5 shrink-0 bg-maroon/10 dark:bg-golden/15" aria-hidden="true">
          <div className={`h-full origin-left bg-golden ${styles.progress}`} style={{ transform: `scaleX(${(index + 1) / steps.length})` }} />
        </div>
        <div className="min-h-0 overflow-y-auto px-4 pt-4 sm:px-5 sm:pt-5">
          <div key={step.id} className={styles.copy}>
            <h2 id="polycheck-tour-title" className="font-heading text-xl font-bold text-foreground">
              {step.title}
            </h2>
            <p id="polycheck-tour-description" className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-300">
              {step.description}
            </p>
          </div>
          <p role="status" className={waiting || unavailable ? 'mt-2 text-xs leading-5 text-zinc-600 dark:text-zinc-300' : 'sr-only'}>
            {statusText}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 p-4 sm:px-5">
          <Button type="button" variant="ghost" size="sm" onClick={() => onExit('skipped')}>
            Skip tour
          </Button>
          <div className="flex items-center gap-2">
            {index > 0 ? (
              <Button type="button" variant="outline" size="sm" onClick={() => {
                direction.current = -1
                setResolution(null)
                setIndex((current) => current - 1)
              }}>
                <ArrowLeft aria-hidden="true" />
                Back
              </Button>
            ) : null}
            <Button ref={nextButtonRef} type="button" size="sm" disabled={waiting} onClick={finishOrAdvance}>
              {index === steps.length - 1 ? <Check aria-hidden="true" /> : null}
              {index === steps.length - 1 ? 'Finish' : 'Next'}
              {index === steps.length - 1 ? null : <ArrowRight aria-hidden="true" />}
            </Button>
          </div>
        </div>
      </section>
    </div>,
    document.body,
  )
}

export function AppTourProvider({ user, children }: { user: User; children: ReactNode }) {
  const router = useRouter()
  const pathname = usePathname() ?? ''
  const role = isTourRole(user.role) ? user.role : null
  const [active, setActive] = useState(false)
  /** `whats-new`: only the steps that changed, for someone who already finished the main tour. */
  const [mode, setMode] = useState<'tour' | 'whats-new'>('tour')
  const checkedAccountRef = useRef<string | null>(null)
  const itCoordinator = Boolean(user.isItCoordinator)

  const home = role ? tourHomeFor(role) : null
  const steps = useMemo(() => role ? tourStepsFor(role, { itCoordinator }) : [], [role, itCoordinator])
  const whatsNew = useMemo(() => role ? whatsNewFor(role, { itCoordinator }) : [], [role, itCoordinator])

  const requestStart = useCallback(() => {
    if (!role || !home) return
    if (pathname !== home) {
      router.push(`${home}${replayHash}`)
      return
    }
    setMode('tour')
    setActive(true)
  }, [home, pathname, role, router])

  useEffect(() => {
    if (!role || pathname !== home || user.mustChangePassword || active) return
    const accountKey = `${role}:${user.id}`
    if (checkedAccountRef.current === accountKey && window.location.hash !== replayHash) return
    const consider = () => {
      if (document.getElementById('privacy-consent-title') || document.querySelector(loadingSelector)) return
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
        else if (whatsNew.length > 0 && !hasSeenWhatsNew(window.localStorage, user.id, role)) {
          setMode('whats-new')
          setActive(true)
        }
      } catch (error) {
        console.warn('PolyCheck could not read tour progress; showing it for this session.', error)
        requestStart()
      }
    }
    const observer = new MutationObserver(consider)
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-tour-loading'] })
    const frame = window.requestAnimationFrame(consider)
    return () => {
      window.cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [active, home, pathname, requestStart, role, user.id, user.mustChangePassword, whatsNew.length])

  const exit = useCallback((outcome: TourOutcome) => {
    if (role) {
      try {
        if (mode === 'tour') writeTourOutcome(window.localStorage, user.id, role, outcome)
        // The main tour already shows everything new, so either one marks "What's new" as seen.
        markWhatsNewSeen(window.localStorage, user.id, role)
      } catch (error) {
        console.warn('PolyCheck could not save tour progress on this browser.', error)
      }
    }
    closeMobileNavigation()
    setActive(false)
  }, [mode, role, user.id])

  const value = useMemo<TourContextValue>(() => ({ replay: requestStart }), [requestStart])

  return (
    <TourContext.Provider value={value}>
      <div className="contents" data-tour-surface inert={active}>{children}</div>
      {active && home ? (
        <GuidedTour
          key={mode}
          steps={mode === 'whats-new' ? [WHATS_NEW_INTRO, ...whatsNew] : steps}
          home={home}
          onExit={exit}
        />
      ) : null}
    </TourContext.Provider>
  )
}
