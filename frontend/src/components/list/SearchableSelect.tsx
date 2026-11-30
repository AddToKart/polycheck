'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import type { Option } from '@/lib/list-filters'
import { cn } from '@/lib/utils'

export const controlClass =
  'h-9 w-full rounded-none border border-zinc-300 bg-white px-3 text-sm text-zinc-900 outline-none transition-colors focus:border-maroon focus:ring-2 focus:ring-maroon/30 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-golden dark:focus:ring-golden/30'

/** Long lists (professor, subject, section, student) can be typed to search. */
export const SEARCHABLE_FROM = 9

interface SearchableSelectProps {
  id: string
  value: string
  options: Option[]
  /** The empty choice, shown first. */
  allLabel?: string
  onChange: (value: string) => void
}

export function SearchableSelect({ id, value, options, allLabel, onChange }: SearchableSelectProps) {
  const listId = useId()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [highlight, setHighlight] = useState(0)
  const listRef = useRef<HTMLUListElement>(null)

  const choices = useMemo(
    () => (allLabel === undefined ? options : [{ value: '', label: allLabel }, ...options]),
    [options, allLabel],
  )
  const selected = choices.find((option) => option.value === value)
  const shown = useMemo(() => {
    const needle = text.trim().toLowerCase()
    return needle ? choices.filter((option) => option.label.toLowerCase().includes(needle)) : choices
  }, [choices, text])

  useEffect(() => {
    if (!open) return
    listRef.current?.querySelector('[data-highlighted="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [open, highlight])

  const show = () => {
    setText('')
    setHighlight(Math.max(0, choices.findIndex((option) => option.value === value)))
    setOpen(true)
  }
  const pick = (option: Option | undefined) => {
    if (!option) return
    setOpen(false)
    if (option.value !== value) onChange(option.value)
  }

  return (
    <div className="relative">
      <input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && shown[highlight] ? `${listId}-${highlight}` : undefined}
        autoComplete="off"
        className={cn(controlClass, 'cursor-pointer pr-8 text-ellipsis')}
        value={open ? text : (selected?.label ?? '')}
        placeholder={open ? 'Type to search' : undefined}
        onFocus={show}
        onClick={() => !open && show()}
        onBlur={() => setOpen(false)}
        onChange={(event) => {
          setText(event.target.value)
          setHighlight(0)
          setOpen(true)
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            if (!open) return show()
            const step = event.key === 'ArrowDown' ? 1 : -1
            setHighlight((current) => Math.min(Math.max(0, current + step), shown.length - 1))
          } else if (event.key === 'Enter' && open) {
            event.preventDefault()
            pick(shown[highlight])
          } else if (event.key === 'Escape' && open) {
            // Close only this list, not the panel around it.
            event.stopPropagation()
            setOpen(false)
          }
        }}
      />
      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" aria-hidden="true" />
      {open ? (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          className="absolute z-40 mt-1 max-h-64 w-full min-w-[14rem] overflow-y-auto border border-zinc-300 bg-white py-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-900"
        >
          {shown.length === 0 ? <li className="px-3 py-2 text-sm text-zinc-500">Nothing matches</li> : null}
          {shown.map((option, index) => (
            <li
              key={option.value || '(all)'}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={option.value === value}
              data-highlighted={index === highlight}
              // Keep the focus in the box so the choice lands before the list closes.
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setHighlight(index)}
              onClick={() => pick(option)}
              className={cn(
                'flex cursor-pointer items-center gap-2 px-3 py-2 text-sm',
                index === highlight && 'bg-zinc-100 dark:bg-zinc-800',
              )}
            >
              <Check className={cn('h-3.5 w-3.5 shrink-0 text-maroon dark:text-golden', option.value !== value && 'invisible')} aria-hidden="true" />
              <span className="min-w-0 break-words">{option.label}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
