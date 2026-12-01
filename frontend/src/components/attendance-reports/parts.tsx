'use client'

import type { ReactNode } from 'react'
import { Search } from 'lucide-react'
import { controlClass } from '@/components/list/SearchableSelect'
import { RateMeter } from '@/components/visual/visual'
import { cn } from '@/lib/utils'

export const headCell = 'px-3 py-2.5 text-left text-xs font-bold text-zinc-600 dark:text-zinc-400'
export const numberHead = cn(headCell, 'text-right')
export const bodyCell = 'px-3 py-2.5 align-top text-sm text-foreground'
export const numberCell = cn(bodyCell, 'text-right tabular-nums')

export const percent = (rate: number | null) => (rate === null ? '—' : `${rate}%`)

/** A rate as a number, a bar and, when it is under the required rate, words that say so. */
export function RateCell({ rate, below }: { rate: number | null; below: boolean }) {
  return (
    <div className="ml-auto w-32">
      <p className="flex items-center justify-end gap-2">
        {below ? (
          <span className="bg-maroon-dark px-1.5 text-xs font-bold text-golden">Below</span>
        ) : null}
        <span className="font-bold tabular-nums">{percent(rate)}</span>
      </p>
      <RateMeter rate={rate ?? 0} className="mt-1" fillClassName={below ? 'bg-golden-dark dark:bg-golden-dark' : undefined} />
    </div>
  )
}

/** The search box and choices that sit above one table. */
export function TableTools({
  searchId,
  search,
  onSearch,
  placeholder,
  children,
}: {
  searchId: string
  search: string
  onSearch: (value: string) => void
  placeholder: string
  children?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-zinc-200 p-3 dark:border-zinc-800">
      <div className="relative min-w-0 flex-1 basis-64">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" aria-hidden="true" />
        <input
          id={searchId}
          type="search"
          aria-label={placeholder}
          placeholder={placeholder}
          value={search}
          onChange={(event) => onSearch(event.target.value)}
          className={cn(controlClass, 'pl-8')}
        />
      </div>
      {children}
    </div>
  )
}

export function ToolSelect({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string
  label: string
  value: string
  options: ReadonlyArray<{ value: string; label: string }>
  onChange: (value: string) => void
}) {
  return (
    <label htmlFor={id} className="flex items-center gap-2 text-xs font-semibold text-zinc-600 max-sm:w-full dark:text-zinc-400">
      <span className="shrink-0">{label}</span>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)} className={cn(controlClass, 'w-auto cursor-pointer max-sm:flex-1')}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

/** Keeps a wide table inside its panel, so the page itself never scrolls sideways. */
export function TableScroll({ children, minWidth }: { children: ReactNode; minWidth: string }) {
  return (
    <div className="overflow-x-auto overscroll-x-contain">
      <table className="w-full" style={{ minWidth }}>
        {children}
      </table>
    </div>
  )
}

export function EmptyTable({ children }: { children: ReactNode }) {
  return (
    <div className="px-4 py-10 text-center">
      <span aria-hidden="true" className="mx-auto flex h-11 w-11 items-center justify-center bg-maroon text-golden">
        <Search className="h-5 w-5" />
      </span>
      <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-400">{children}</p>
    </div>
  )
}

/** Saves rows already on screen as a spreadsheet file. Cells that look like formulas stay text. */
export function downloadTable(filename: string, rows: Array<Array<string | number>>) {
  const cell = (value: string | number) => {
    const text = String(value)
    const safe = typeof value === 'string' && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
    return `"${safe.replaceAll('"', '""')}"`
  }
  const blob = new Blob([`﻿${rows.map((row) => row.map(cell).join(',')).join('\n')}`], { type: 'text/csv' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}
