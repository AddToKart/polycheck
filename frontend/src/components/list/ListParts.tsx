'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import { ArrowLeft, SearchX } from 'lucide-react'
import { Button } from '@/components/ui/button'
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
}

/** Every page starts the same way: its name, one line and one main button. */
export function PageHeader({ title, description, actions, back, facts }: PageHeaderProps) {
  return (
    <header className="masthead mb-5 border-b-[3px] border-golden px-4 py-4 text-white sm:px-6 sm:py-5">
      {back ? (
        <Link href={back.href} className="mb-2 inline-flex items-center gap-1.5 text-xs font-semibold text-golden hover:underline">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          {back.label}
        </Link>
      ) : null}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-64">
          <h1 className="break-words font-heading text-2xl font-bold sm:text-3xl">{title}</h1>
          {description ? <p className="mt-1 text-sm text-white/80">{description}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {facts && facts.length > 0 ? (
        <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-3 border-t border-white/15 pt-3">
          {facts.map((fact) => (
            <div key={fact.label} className="min-w-0">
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
        className="flex gap-1 overflow-x-auto border-b border-zinc-200 max-sm:[mask-image:linear-gradient(to_right,black_85%,transparent)] dark:border-zinc-800"
      >
        {tabs.map((tab) => (
          <button
            key={tab.value}
            type="button"
            aria-pressed={value === tab.value}
            onClick={() => onChange(tab.value)}
            className={cn(
              '-mb-px inline-flex min-h-10 shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-semibold transition-colors max-sm:min-h-11',
              value === tab.value
                ? 'border-maroon text-maroon dark:border-golden dark:text-golden'
                : 'border-transparent text-zinc-600 hover:text-foreground dark:text-zinc-400',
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
        {countLabel(shown, total, noun, plural)}
        {busy ? <span className="ml-2 font-normal text-zinc-500">Updating…</span> : null}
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
    <div className="border border-dashed border-zinc-300 px-4 py-12 text-center dark:border-zinc-700">
      <SearchX className="mx-auto h-8 w-8 text-zinc-400" aria-hidden="true" />
      <p className="mt-3 font-heading text-lg font-bold text-foreground">No {things} match</p>
      {reasons.length > 0 ? (
        <p className="mx-auto mt-1 max-w-xl text-sm text-zinc-600 dark:text-zinc-400">{reasons.join(' · ')}</p>
      ) : null}
      <div className="mt-4 flex flex-wrap justify-center gap-2">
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
      </div>
    </div>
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
}

/** A compact row of totals that fits on one line and never leaves one figure alone on a row. */
export function SummaryStrip({ figures, label }: { figures: SummaryFigure[]; label: string }) {
  return (
    <dl aria-label={label} className="grid grid-cols-2 gap-px border border-zinc-200 bg-zinc-200 sm:grid-cols-4 lg:flex dark:border-zinc-800 dark:bg-zinc-800">
      {figures.map((figure, index) => {
        const lonely = figures.length % 2 === 1 && index === figures.length - 1
        const body = (
          <>
            <dt className={cn('flex items-center justify-between gap-2 text-xs font-semibold', figure.hero ? 'text-white/75' : 'text-zinc-600 dark:text-zinc-400')}>
              <span className="min-w-0">{figure.label}</span>
              {figure.icon ? (
                <span aria-hidden="true" className={cn('shrink-0 [&_svg]:h-4 [&_svg]:w-4', figure.hero ? 'text-golden' : 'text-maroon dark:text-golden')}>
                  {figure.icon}
                </span>
              ) : null}
            </dt>
            <dd className={cn('mt-1 font-heading text-3xl font-bold', figure.hero ? 'text-golden' : cn('text-foreground', figure.tone))}>
              {figure.value}
            </dd>
            {figure.caption ? (
              <dd className={cn('mt-1 text-xs', figure.hero ? 'text-white/75' : 'text-zinc-500 dark:text-zinc-400')}>{figure.caption}</dd>
            ) : null}
          </>
        )
        const shared = cn(
          'min-w-0 border-t-[3px] px-4 py-3 text-left lg:flex-1',
          figure.hero ? 'border-t-golden bg-maroon-dark' : 'border-t-maroon bg-white dark:border-t-golden/60 dark:bg-zinc-900',
          lonely && 'max-lg:col-span-2',
          figure.selected && 'bg-maroon/5 shadow-[inset_0_-3px_0_#7B1113] dark:bg-golden/10 dark:shadow-[inset_0_-3px_0_#FFDF00]',
        )
        const hover = figure.hero ? 'hover:bg-maroon' : 'hover:bg-zinc-50 dark:hover:bg-zinc-800'
        return figure.href ? (
          <Link key={figure.label} href={figure.href} className={cn(shared, hover, 'transition-colors')}>
            {body}
          </Link>
        ) : figure.onSelect ? (
          <button key={figure.label} type="button" onClick={figure.onSelect} aria-pressed={figure.selected} className={cn(shared, hover, 'transition-colors')}>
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
