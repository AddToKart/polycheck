'use client'

import { useId } from 'react'
import { minuteChoiceLabel } from '@polycheck/shared'

/**
 * A row of minute choices for QR timing (validity, grace, online timer), picked with one tap instead of typed.
 * Renders as a radio group so screen readers and keyboards treat it as a single choice.
 */
export function MinuteChoices({
  label,
  hint,
  choices,
  value,
  onChange,
  disabled,
}: {
  label: string
  hint?: string
  choices: readonly number[]
  value: number
  onChange: (minutes: number) => void
  disabled?: boolean
}) {
  const labelId = useId()
  const hintId = useId()
  const move = (from: number, step: number) => {
    const index = choices.indexOf(from)
    const next = choices[(index + step + choices.length) % choices.length]
    if (next !== undefined) onChange(next)
  }
  return (
    <div>
      <p id={labelId} className="text-xs font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-300">
        {label}
      </p>
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        aria-describedby={hint ? hintId : undefined}
        className="mt-2 flex flex-wrap gap-2"
      >
        {choices.map((minutes) => {
          const selected = minutes === value
          return (
            <button
              key={minutes}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected || (!choices.includes(value) && minutes === choices[0]) ? 0 : -1}
              disabled={disabled}
              onClick={() => onChange(minutes)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                  event.preventDefault()
                  move(minutes, 1)
                } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
                  event.preventDefault()
                  move(minutes, -1)
                }
              }}
              className={`min-h-10 min-w-16 border px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-golden disabled:opacity-50 ${
                selected
                  ? 'border-maroon bg-maroon text-white dark:border-golden dark:bg-golden dark:text-maroon-dark'
                  : 'border-zinc-300 bg-white text-zinc-700 hover:border-maroon dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-golden'
              }`}
            >
              {minuteChoiceLabel(minutes)}
            </button>
          )
        })}
      </div>
      {hint ? (
        <p id={hintId} className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
          {hint}
        </p>
      ) : null}
    </div>
  )
}
