'use client'

interface ReserveRoomToggleProps {
  id: string
  checked: boolean
  onChange: (checked: boolean) => void
  /** Only a room picked from the room list can be reserved. */
  catalogRoom: boolean
  /** More than one class is being created. */
  recurring?: boolean
}

export function ReserveRoomToggle({ id, checked, onChange, catalogRoom, recurring }: ReserveRoomToggleProps) {
  if (!catalogRoom) {
    return (
      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
        Pick a room from the list to reserve it. A typed room name cannot be reserved.
      </p>
    )
  }
  return (
    <label
      htmlFor={id}
      className="flex min-h-11 cursor-pointer items-start gap-3 border border-zinc-200 p-3 dark:border-zinc-700"
    >
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        // The whole block is tappable, but only the title names the switch.
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-hint`}
        className="accent-maroon mt-0.5 h-4 w-4 shrink-0"
      />
      <span className="min-w-0">
        <span id={`${id}-title`} className="block text-sm font-semibold text-foreground">
          Reserve this room
        </span>
        <span id={`${id}-hint`} className="mt-1 block text-[11px] text-zinc-500 dark:text-zinc-400">
          {checked
            ? `No other professor can book it during ${recurring ? 'these class times' : 'this class time'}. Closing attendance does not free it; if you finish early, use Release room on the class page.`
            : 'The class shows this room but does not hold it, so another professor can reserve it for the same time.'}
        </span>
      </span>
    </label>
  )
}
