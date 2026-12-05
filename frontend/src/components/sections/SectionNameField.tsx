'use client'

import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

/** Year levels offered by the pickers. */
export const YEAR_LEVEL_CHOICES = [1, 2, 3, 4, 5] as const
/** Section numbers within a year, as the campus numbers them (4-1 to 4-7). */
export const SECTION_NUMBER_CHOICES = [1, 2, 3, 4, 5, 6, 7] as const

const SELECT_CLASS =
  'flex h-10 w-full rounded-none border border-zinc-300 bg-white px-3 py-2 text-base text-zinc-900 focus-visible:border-maroon focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon/30 sm:text-sm dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100'

/** "4-1" → { year: '4', number: '1' }; anything else is a typed name. */
export function splitSectionName(value: string): { year: string; number: string } | null {
  const match = /^\s*(\d)\s*-\s*(\d)\s*$/.exec(value)
  if (!match) return null
  return { year: match[1], number: match[2] }
}

/**
 * The section name picked from two lists, year (1-5) and section (1-7), giving the campus form "4-1". A name in
 * another form (e.g. "A") can still be typed after choosing "Type another name".
 */
export function SectionNameField({
  value,
  onChange,
  id = 'section',
}: {
  value: string
  onChange: (value: string) => void
  id?: string
}) {
  const parts = splitSectionName(value)
  const [typing, setTyping] = useState(() => value.trim() !== '' && parts === null)
  const [year, setYear] = useState(parts?.year ?? '')
  const [number, setNumber] = useState(parts?.number ?? '')

  const choose = (nextYear: string, nextNumber: string) => {
    setYear(nextYear)
    setNumber(nextNumber)
    onChange(nextYear && nextNumber ? `${nextYear}-${nextNumber}` : '')
  }

  if (typing) {
    return (
      <div className="space-y-2">
        <Label htmlFor={id}>Section</Label>
        <Input id={id} value={value} onChange={(event) => onChange(event.target.value)} placeholder="e.g. A" required />
        <button
          type="button"
          className="text-xs font-semibold text-maroon hover:underline dark:text-golden"
          onClick={() => {
            setTyping(false)
            choose('', '')
          }}
        >
          Pick year and section instead
        </button>
      </div>
    )
  }

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium leading-none">Section</legend>
      <div className="grid grid-cols-2 gap-2">
        <select
          id={id}
          aria-label="Year level"
          value={year}
          onChange={(event) => choose(event.target.value, number)}
          className={SELECT_CLASS}
          required
        >
          <option value="">Year</option>
          {YEAR_LEVEL_CHOICES.map((choice) => (
            <option key={choice} value={String(choice)}>
              Year {choice}
            </option>
          ))}
        </select>
        <select
          aria-label="Section number"
          value={number}
          onChange={(event) => choose(year, event.target.value)}
          className={SELECT_CLASS}
          required
        >
          <option value="">Section</option>
          {SECTION_NUMBER_CHOICES.map((choice) => (
            <option key={choice} value={String(choice)}>
              Section {choice}
            </option>
          ))}
        </select>
      </div>
      <p className="text-xs text-zinc-500 dark:text-zinc-400">
        {value ? `Saved as ${value}.` : 'For example Year 4, Section 1 is saved as 4-1.'}{' '}
        <button
          type="button"
          className="font-semibold text-maroon hover:underline dark:text-golden"
          onClick={() => {
            setTyping(true)
            onChange('')
          }}
        >
          Type another name
        </button>
      </p>
    </fieldset>
  )
}

/** A year level (1-5) picked from a list; an older value outside it stays as an extra choice. */
export function YearLevelSelect({
  id,
  value,
  onChange,
  className = SELECT_CLASS,
  required,
}: {
  id: string
  value: string
  onChange: (value: string) => void
  className?: string
  required?: boolean
}) {
  const known = YEAR_LEVEL_CHOICES.map(String)
  const extra = value && !known.includes(value) ? [value] : []
  return (
    <select id={id} value={value} onChange={(event) => onChange(event.target.value)} className={className} required={required}>
      <option value="">Choose a year</option>
      {[...known, ...extra].map((choice) => (
        <option key={choice} value={choice}>
          Year {choice}
        </option>
      ))}
    </select>
  )
}
