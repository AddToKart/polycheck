'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import { ArrowLeft, ArrowUpRight, SearchX } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PageEmblem } from '@/components/visual/page-emblem'
import { CountUp, EmptyState, FinderMark, LiveDot, RateMeter } from '@/components/visual/visual'
import type { ActiveFilter, Option } from '@/lib/list-filters'
import { cn } from '@/lib/utils'

// ── Page header ──

interface PageHeaderProps {
  title: string
  /** One short line that says what the page is for. */
  description?: ReactNode
  /** The main button of the page, with any quieter ones beside it. */
  actions?: ReactNode
  back?: { href: string; label: string }
  /** Short facts about the thing on the page, shown under the title. */
  facts?: Array<{ label: string; value: ReactNode }>
  /** A few words above the title, such as a greeting or a subject code. */
  eyebrow?: ReactNode
  /** Says the page keeps itself up to date, with a pulse beside the words. */
  live?: ReactNode
}

/** Every page starts the same way: its emblem and name, one line and one main button. */
export function PageHeader({ title, description, actions, back, facts, eyebrow, live }: PageHeaderProps) {
  return (
    <header className="masthead mb-5 border-b-[3px] border-golden px-4 py-4 text-white sm:px-6 sm:py-6">
      <FinderMark pulse={Boolean(live)} className="-right-16 -top-24 -z-10 h-72 w-72 max-sm:-right-24 max-sm:opacity-70" />
      {back ? (
        <Link href={back.href} className="group mb-3 inline-flex items-center gap-1.5 text-xs font-semibold text-golden hover:underline">
          <ArrowLeft className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5" aria-hidden="true" />
          {back.label}
        </Link>
      ) : null}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-1 basis-64 items-center gap-4">
          <PageEmblem />
          <div className="min-w-0">
            {eyebrow ? <p className="mb-0.5 text-xs font-bold uppercase tracking-[0.18em] text-golden">{eyebrow}</p> : null}
            <h1 className="break-words font-heading text-2xl font-bold sm:text-3xl">{title}</h1>
            {description ? <p className="mt-1 text-sm text-white/80">{description}</p> : null}
            {live ? (
              <p className="mt-2 inline-flex items-center gap-2 border border-white/20 bg-black/20 px-2.5 py-1 text-xs font-semibold text-white/90">
                <LiveDot className="text-golden dark:text-golden" />
                {live}
              </p>
            ) : null}
          </div>
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {facts && facts.length > 0 ? (
        <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-3 border-t border-white/15 pt-3">
          {facts.map((fact) => (
            <div key={fact.label} className="min-w-0 border-l-2 border-golden/60 pl-2.5">
              <dt className="text-xs text-white/65">{fact.label}</dt>
              <dd className="break-words text-sm font-semibold">{fact.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </header>
  )
}

// ── Status tabs ──

export interface StatusTab {
  value: string
  label: string
  count?: number
}

interface StatusTabsProps {
  label: string
  value: string
  tabs: StatusTab[]
  onChange: (value: string) => void
  className?: string
}

/** One line of status tabs with counts. On a phone the line scrolls, and fades to show it does. */
export function StatusTabs({ label, value, tabs, onChange, className }: StatusTabsProps) {
  return (
    <div className={cn('relative', className)}>
      <div
        role="group"
        aria-label={label}
        className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-zinc-200 max-sm:[mask-image:linear-gradient(to_right,black_85%,transparent)] dark:border-zinc-800"
      >
        {tabs.map((tab) => (
          <button
            key={tab.value}
            type="button"
            aria-pressed={value === tab.value}
            onClick={() => onChange(tab.value)}
            className={cn(
              '-mb-px inline-flex min-h-10 shrink-0 items-center gap-2 whitespace-nowrap border-b-[3px] px-3.5 py-2 text-sm font-semibold transition-colors max-sm:min-h-11',
              value === tab.value
                ? 'border-maroon bg-maroon/[0.07] text-maroon dark:border-golden dark:bg-golden/10 dark:text-golden'
                : 'border-transparent text-zinc-600 hover:border-maroon/30 hover:bg-maroon/[0.04] hover:text-foreground dark:text-zinc-400 dark:hover:border-golden/40 dark:hover:bg-golden/5',
            )}
          >
            {tab.label}{' '}
            {tab.count !== undefined ? (
              <span
                className={cn(
                  'min-w-6 px-1.5 text-center text-xs tabular-nums',
                  value === tab.value
                    ? 'bg-maroon text-white dark:bg-golden dark:text-maroon-dark'
                    : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300',
                )}
              >
                {tab.count}
              </span>
            ) : null}
          </button>
        ))}
      </div>
    </div>
  )
}

// ── Results line ──

interface ResultsBarProps {
  /** Matches found. */
  shown: number
  /** Everything there is, when it is known and different. */
  total?: number
  noun: string
  plural?: string
  sort?: { id: string; value: string; options: ReadonlyArray<Option>; onChange: (value: string) => void }
  /** Export and similar buttons; they act on every matching result. */
  actions?: ReactNode
  busy?: boolean
}

export function countLabel(shown: number, total: number | undefined, noun: string, plural = `${noun}s`) {
  const word = (count: number) => (count === 1 ? noun : plural)
  return total !== undefined && total !== shown ? `${shown} of ${total} ${word(total)}` : `${shown} ${word(shown)}`
}

export function ResultsBar({ shown, total, noun, plural, sort, actions, busy }: ResultsBarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 py-3">
      <p className="text-sm font-semibold text-foreground" role="status" aria-live="polite">
        {/* Never "0" while the answer is still on its way. */}
        {busy && shown === 0 ? (
          <span className="font-normal text-zinc-500">Loading {plural ?? `${noun}s`}…</span>
        ) : (
          <>
            {countLabel(shown, total, noun, plural)}
            {busy ? <span className="ml-2 font-normal text-zinc-500">Updating…</span> : null}
          </>
        )}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {sort ? (
          <label className="flex items-center gap-2 text-xs font-semibold text-zinc-600 dark:text-zinc-400" htmlFor={sort.id}>
            Sort by
            <select
              id={sort.id}
              value={sort.value}
              onChange={(event) => sort.onChange(event.target.value)}
              className="h-9 cursor-pointer border border-zinc-300 bg-white px-2 text-sm font-normal text-foreground dark:border-zinc-700 dark:bg-zinc-900"
            >
              {sort.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {actions}
      </div>
    </div>
  )
}

// ── Nothing found ──

interface NoMatchesProps {
  /** Plural of what was searched, such as "sessions". */
  things: string
  active: ActiveFilter[]
  search?: string
  /** The term being shown, which narrows the list even when no label says so. */
  term?: string | null
  onClearAll: () => void
  onAllTerms?: () => void
}

/** Says which filters hid the results; "no records yet" is a different message. */
export function NoMatches({ things, active, search, term, onClearAll, onAllTerms }: NoMatchesProps) {
  const reasons = [...active.map((chip) => chip.label), ...(search ? [`Search: “${search}”`] : []), ...(term ? [`Term: ${term}`] : [])]
  return (
    <EmptyState
      icon={<SearchX />}
      title={`No ${things} match`}
      message={reasons.length > 0 ? reasons.join(' · ') : undefined}
      className="border border-dashed border-zinc-300 bg-white dark:border-zinc-700 dark:bg-zinc-900"
    >
      {active.length > 0 || search ? (
        <Button type="button" variant="outline" onClick={onClearAll}>
          Clear filters
        </Button>
      ) : null}
      {term && onAllTerms ? (
        <Button type="button" variant="outline" onClick={onAllTerms}>
          Show all terms
        </Button>
      ) : null}
    </EmptyState>
  )
}

// ── Summary figures ──

export interface SummaryFigure {
  label: string
  value: ReactNode
  /** One short line under the figure that says what it counts. */
  caption?: ReactNode
  icon?: ReactNode
  /** The figure the page is about, printed gold on deep maroon. Use it once. */
  hero?: boolean
  /** Tailwind classes for the figure, such as `text-present`. */
  tone?: string
  /** Makes the figure a filter button. */
  onSelect?: () => void
  /** Makes the figure a link to its list. */
  href?: string
  selected?: boolean
  /**
   * A bar under the figure, from 0 to 100. A percentage or an "x/y" figure draws one by itself;
   * pass `false` to leave it out.
   */
  meter?: number | false
  /** The required value, marked on the bar. */
  target?: number
}

/** The bar a figure earns from its own value: "67%" or "3/8". */
export function meterOf(figure: Pick<SummaryFigure, 'value' | 'meter'>): number | null {
  if (figure.meter === false) return null
  if (typeof figure.meter === 'number') return figure.meter
  if (typeof figure.value !== 'string') return null
  const percent = /^(\d+(?:\.\d+)?)%$/.exec(figure.value)
  if (percent) return Number(percent[1])
  const share = /^(\d+)\s*\/\s*(\d+)$/.exec(figure.value)
  if (share) return Number(share[2]) === 0 ? 0 : (Number(share[1]) / Number(share[2])) * 100
  return null
}

/** A compact row of totals that fits on one line and never leaves one figure alone on a row. */
export function SummaryStrip({ figures, label }: { figures: SummaryFigure[]; label: string }) {
  return (
    <dl aria-label={label} className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3 lg:flex">
      {figures.map((figure, index) => {
        const lonely = figures.length % 2 === 1 && index === figures.length - 1
        const meter = meterOf(figure)
        const opens = Boolean(figure.href || figure.onSelect)
        const body = (
          <>
            {figure.hero ? <FinderMark className="-bottom-14 -right-12 h-36 w-36" /> : null}
            <dt
              className={cn(
                'relative flex min-h-8 items-start justify-between gap-2 text-xs font-semibold',
                figure.hero ? 'text-white/80' : 'text-zinc-600 dark:text-zinc-400',
              )}
            >
              <span className="min-w-0 pt-1">{figure.label}</span>
              {figure.icon ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    'flex h-8 w-8 shrink-0 items-center justify-center transition-colors [&_svg]:h-4 [&_svg]:w-4',
                    figure.hero
                      ? 'bg-golden text-maroon-dark'
                      : 'bg-maroon/[0.07] text-maroon group-hover:bg-maroon group-hover:text-golden dark:bg-golden/10 dark:text-golden dark:group-hover:bg-golden dark:group-hover:text-maroon-dark',
                  )}
                >
                  {figure.icon}
                </span>
              ) : null}
            </dt>
            <dd
              className={cn(
                'relative mt-0.5 font-heading text-3xl font-bold sm:text-[2.1rem] sm:leading-tight',
                figure.hero ? 'text-golden' : cn('text-foreground', figure.tone),
              )}
            >
              <CountUp value={figure.value} />
            </dd>
            {figure.caption ? (
              <dd className={cn('relative mt-1 text-xs', opens && 'pr-5', figure.hero ? 'text-white/75' : 'text-zinc-500 dark:text-zinc-400')}>
                {figure.caption}
              </dd>
            ) : null}
            {meter !== null ? (
              <dd aria-hidden="true" className="relative mt-auto pt-2.5">
                <RateMeter
                  rate={meter}
                  target={figure.target}
                  className={figure.hero ? 'bg-white/20 dark:bg-white/20' : undefined}
                  fillClassName={figure.hero ? 'bg-golden dark:bg-golden' : undefined}
                  tickClassName={figure.hero ? 'bg-white' : undefined}
                />
              </dd>
            ) : null}
            {opens ? (
              <ArrowUpRight
                aria-hidden="true"
                className={cn(
                  'absolute right-2 top-12 h-4 w-4 -translate-x-1 translate-y-1 opacity-0 transition-all group-hover:translate-x-0 group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:opacity-100',
                  figure.hero ? 'text-golden' : 'text-maroon dark:text-golden',
                )}
              />
            ) : null}
          </>
        )
        const shared = cn(
          'group relative flex min-w-0 flex-col overflow-hidden border border-t-[3px] px-3.5 py-3 text-left sm:px-4 lg:flex-1',
          figure.hero
            ? 'border-maroon-dark border-t-golden bg-[linear-gradient(135deg,#4A0A0B_55%,#6A0E10)] lg:flex-[1.35]'
            : 'border-zinc-200 border-t-maroon bg-white bg-[linear-gradient(180deg,rgba(123,17,19,0.04),rgba(123,17,19,0)_60%)] dark:border-zinc-800 dark:border-t-golden/60 dark:bg-zinc-900',
          lonely && 'max-lg:col-span-2',
          opens && 'lift-card cursor-pointer',
          figure.selected && 'bg-maroon/10 shadow-[inset_0_-3px_0_#7B1113] dark:bg-golden/10 dark:shadow-[inset_0_-3px_0_#FFDF00]',
        )
        return figure.href ? (
          <Link key={figure.label} href={figure.href} className={shared}>
            {body}
          </Link>
        ) : figure.onSelect ? (
          <button key={figure.label} type="button" onClick={figure.onSelect} aria-pressed={figure.selected} className={shared}>
            {body}
          </button>
        ) : (
          <div key={figure.label} className={shared}>
            {body}
          </div>
        )
      })}
    </dl>
  )
}
