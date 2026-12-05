'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Search, SlidersHorizontal, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import {
  DATE_PRESETS,
  activeFilters,
  datePresetOf,
  datePresetRange,
  type DateFilterDefinition,
  type DatePreset,
  type FilterDefinition,
  type SelectFilter,
} from '@/lib/list-filters'
import { cn } from '@/lib/utils'
import { SEARCHABLE_FROM, SearchableSelect, controlClass } from './SearchableSelect'

const fieldLabel = 'mb-1 block text-xs font-semibold text-zinc-600 dark:text-zinc-400'

function SelectField({ filter, className }: { filter: SelectFilter; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <label htmlFor={filter.id} className={fieldLabel}>
        {filter.label}
      </label>
      {filter.options.length >= SEARCHABLE_FROM ? (
        <SearchableSelect
          id={filter.id}
          value={filter.value}
          options={filter.options}
          allLabel={filter.allLabel}
          onChange={filter.onChange}
        />
      ) : (
        <select
          id={filter.id}
          value={filter.value}
          onChange={(event) => filter.onChange(event.target.value)}
          className={cn(controlClass, 'cursor-pointer text-ellipsis')}
        >
          {filter.allLabel !== undefined ? <option value="">{filter.allLabel}</option> : null}
          {filter.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )}
    </div>
  )
}

/** One "Date" control; From and To appear only for a custom range. */
function DateField({ filter, className }: { filter: DateFilterDefinition; className?: string }) {
  const [custom, setCustom] = useState(false)
  const preset = custom ? 'custom' : datePresetOf(filter.from, filter.to)
  return (
    <div className={cn('flex min-w-0 flex-wrap gap-2', className)}>
      <div className="min-w-[8.5rem] flex-1">
        <label htmlFor={filter.id} className={fieldLabel}>
          {filter.label}
        </label>
        <select
          id={filter.id}
          value={preset}
          className={cn(controlClass, 'cursor-pointer')}
          onChange={(event) => {
            const next = event.target.value as DatePreset
            setCustom(next === 'custom')
            if (next !== 'custom') filter.onChange(datePresetRange(next))
          }}
        >
          {DATE_PRESETS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      {preset === 'custom'
        ? (['from', 'to'] as const).map((side) => (
            <div key={side} className="min-w-[8.5rem] flex-1">
              <label htmlFor={`${filter.id}-${side}`} className={fieldLabel}>
                {side === 'from' ? 'From' : 'To'}
              </label>
              <input
                id={`${filter.id}-${side}`}
                type="date"
                value={filter[side]}
                onChange={(event) => filter.onChange({ from: filter.from, to: filter.to, [side]: event.target.value })}
                className={controlClass}
              />
            </div>
          ))
        : null}
    </div>
  )
}

function Field({ filter, className }: { filter: FilterDefinition; className?: string }) {
  return filter.kind === 'date' ? (
    <DateField filter={filter} className={className} />
  ) : (
    <SelectField filter={filter} className={className} />
  )
}

/** How long typing must pause before a search is sent. */
export const SEARCH_PAUSE_MS = 300

type SearchProps = { id: string; label?: string; value: string; onChange: (value: string) => void; placeholder: string }

/**
 * The search box. What you type shows at once; the search itself (which changes the address and reloads the list)
 * waits until typing pauses, so a word costs one request instead of one per letter. Clearing the box, or pressing
 * Enter, searches straight away.
 */
function SearchField({ search }: { search: SearchProps }) {
  const [draft, setDraft] = useState(search.value)
  const sent = useRef(search.value)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // The page's handler changes every render; the delayed search must call the latest one.
  const onChange = useRef(search.onChange)
  useEffect(() => {
    onChange.current = search.onChange
  })

  // A change from outside (Clear all, a removed chip, going back) replaces what is in the box.
  useEffect(() => {
    if (search.value === sent.current) return
    sent.current = search.value
    clearTimeout(timer.current)
    setDraft(search.value)
  }, [search.value])

  useEffect(() => () => clearTimeout(timer.current), [])

  const send = (value: string) => {
    clearTimeout(timer.current)
    timer.current = undefined
    if (value === sent.current) return
    sent.current = value
    onChange.current(value)
  }

  return (
    <div className="min-w-[13rem] flex-[2] max-sm:basis-full">
      <label htmlFor={search.id} className={fieldLabel}>
        {search.label ?? 'Search'}
      </label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" aria-hidden="true" />
        <input
          id={search.id}
          type="search"
          value={draft}
          onChange={(event) => {
            const value = event.target.value
            setDraft(value)
            clearTimeout(timer.current)
            if (!value.trim()) {
              send(value)
              return
            }
            timer.current = setTimeout(() => send(value), SEARCH_PAUSE_MS)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') send(event.currentTarget.value)
          }}
          placeholder={search.placeholder}
          className={cn(controlClass, 'pl-8')}
        />
      </div>
    </div>
  )
}

interface FilterToolbarProps {
  /** What is being filtered, for screen readers, such as "Session filters". */
  label: string
  search?: SearchProps
  filters?: FilterDefinition[]
  /** Resets every filter and the search. */
  onClearAll: () => void
  children?: ReactNode
  className?: string
  /** Shows every filter at once, in a grid, for screens that are mainly about filtering. */
  showAll?: boolean
}

/**
 * The one filter row every list uses: search, up to three main filters and "More filters",
 * then the filters in use as removable labels.
 */
export function FilterToolbar({ label, search, filters = [], onClearAll, children, className, showAll }: FilterToolbarProps) {
  const [moreOpen, setMoreOpen] = useState(false)
  const main = showAll ? filters : filters.filter((filter) => filter.main)
  const more = showAll ? [] : filters.filter((filter) => !filter.main)
  const active = activeFilters(filters)
  const moreCount = activeFilters(more).length
  const searching = Boolean(search?.value)

  return (
    <section aria-label={label} className={cn('space-y-2', className)}>
      <div
        className={cn(
          'border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900/40',
          showAll
            ? 'grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4'
            : 'flex flex-wrap items-end gap-2',
        )}
      >
        {search ? <SearchField search={search} /> : null}
        {main.map((filter) => (
          <Field key={filter.id} filter={filter} className="flex-1 basis-40 max-sm:basis-full" />
        ))}
        {children}
        {more.length > 0 ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => setMoreOpen(true)}
            className="h-9 gap-2 text-xs font-semibold max-sm:basis-full"
            aria-haspopup="dialog"
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
            More filters
            {moreCount > 0 ? (
              <span className="bg-maroon px-1.5 text-xs font-bold text-white dark:bg-golden dark:text-maroon-dark">{moreCount}</span>
            ) : null}
          </Button>
        ) : null}
      </div>

      {active.length > 0 || searching ? (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filters in use">
          {active.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={chip.remove}
              aria-label={`Remove filter ${chip.label}`}
              className="inline-flex max-w-full items-center gap-1.5 border border-maroon/30 bg-maroon/5 px-2.5 py-1 text-xs font-medium text-maroon-dark hover:border-maroon dark:border-golden/30 dark:bg-golden/10 dark:text-golden"
            >
              <span className="truncate">{chip.label}</span>
              <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </button>
          ))}
          <button
            type="button"
            onClick={onClearAll}
            className="px-1 py-1 text-xs font-semibold text-zinc-600 underline underline-offset-2 hover:text-maroon dark:text-zinc-400 dark:hover:text-golden"
          >
            Clear all
          </button>
        </div>
      ) : null}

      {more.length > 0 ? (
        <Dialog open={moreOpen} onOpenChange={setMoreOpen}>
          <DialogContent className="left-auto right-0 top-0 flex h-dvh max-h-dvh w-full max-w-sm translate-x-0 translate-y-0 flex-col gap-4 max-sm:bottom-0 max-sm:top-auto max-sm:h-auto max-sm:max-h-[85dvh] max-sm:w-full max-sm:max-w-none data-[state=closed]:zoom-out-100 data-[state=open]:zoom-in-100">
            <div>
              <DialogTitle>More filters</DialogTitle>
              <DialogDescription className="mt-1 text-xs">The list updates as you choose.</DialogDescription>
            </div>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pb-40">
              {more.map((filter) => (
                <Field key={filter.id} filter={filter} />
              ))}
            </div>
            <div className="flex gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
              <Button type="button" variant="outline" className="flex-1" onClick={onClearAll}>
                Clear all
              </Button>
              <Button type="button" className="flex-1" onClick={() => setMoreOpen(false)}>
                Show results
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </section>
  )
}
