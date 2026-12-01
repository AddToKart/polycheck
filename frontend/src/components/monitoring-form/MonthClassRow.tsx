'use client'

import Link from 'next/link'
import { AlertTriangle, Camera, CopyPlus, MonitorCheck, Pencil } from 'lucide-react'
import type { MonitoringFormClass } from '@polycheck/shared'
import { attendanceLine, classTimeLabel } from '@/lib/monitoring-form'
import type { MeetingDraft } from '@/lib/monitoring-form'
import { MeetingFields } from '@/components/sessions/MeetingFields'
import { Button } from '@/components/ui/button'
import { DateTile } from '@/components/visual/visual'
import { ClassFormButton } from './ClassFormButton'

const tag =
  'border border-maroon/40 px-1.5 py-0.5 text-xs font-bold uppercase tracking-wider text-maroon dark:border-golden/40 dark:text-golden'

/**
 * One class of the month. An online class has its platform and meeting link right here, so a whole
 * month can be filled in and saved in one go.
 */
export function MonthClassRow({
  item,
  draft,
  dirty,
  canEdit,
  onChange,
  onCopyMeeting,
  onDetails,
  onProof,
}: {
  item: MonitoringFormClass
  /** What the row shows: what is saved, or what has been typed and not saved yet. */
  draft: MeetingDraft
  dirty: boolean
  canEdit: boolean
  onChange: (draft: MeetingDraft) => void
  /** Offered when this class has a meeting and other online classes still lack one. */
  onCopyMeeting?: () => void
  onDetails: () => void
  onProof: () => void
}) {
  const alwaysOnline = item.mode === 'online'
  const canSwitch = canEdit && !alwaysOnline && Boolean(item.canMarkHeldOnline || item.details.heldOnline)
  const idPrefix = `meeting-${item.sessionId}`
  const proofLabel = draft.online ? 'proof' : 'photo'

  return (
    <li className={`border p-3 ${dirty ? 'border-golden bg-golden/[0.07]' : 'border-zinc-200 dark:border-zinc-800'}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 gap-3">
          <DateTile date={item.date} />
          <div className="min-w-0">
            <p className="text-sm font-bold text-zinc-800 dark:text-zinc-100">{classTimeLabel(item)}</p>
            <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-300">{attendanceLine(item)}</p>
            {dirty ? <p className="mt-0.5 text-xs font-bold text-maroon dark:text-golden">Not saved yet</p> : null}
          </div>
        </div>

        {canSwitch ? (
          <div
            role="group"
            aria-label={`How the class of ${item.date} met`}
            className="inline-flex border border-zinc-300 dark:border-zinc-700"
          >
            {[
              { value: false, label: 'Face to face' },
              { value: true, label: 'Held online' },
            ].map((choice) => (
              <button
                key={choice.label}
                type="button"
                aria-pressed={draft.online === choice.value}
                onClick={() => onChange({ ...draft, online: choice.value })}
                className={`min-h-9 px-3 text-xs font-bold transition-colors max-sm:min-h-11 ${
                  draft.online === choice.value
                    ? 'bg-maroon text-white dark:bg-golden dark:text-maroon-dark'
                    : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800'
                }`}
              >
                {choice.label}
              </button>
            ))}
          </div>
        ) : (
          <span className={tag}>{draft.online ? 'Online delivery' : 'Face to face'}</span>
        )}
      </div>

      {draft.online ? (
        <div className="mt-3 border-l-2 border-golden pl-3">
          {canEdit ? (
            <MeetingFields
              idPrefix={idPrefix}
              value={draft}
              onChange={(meeting) => onChange({ ...draft, ...meeting })}
              hint={
                !draft.meetingLink && item.meetingLink ? `Left empty, the form prints: ${item.meetingLink}` : undefined
              }
              inline
            />
          ) : (
            <p className="break-all text-xs text-zinc-600 dark:text-zinc-300">
              {draft.onlinePlatform || 'No platform yet'}
              {draft.meetingLink ? ` · ${draft.meetingLink}` : ' · no link yet'}
            </p>
          )}
          {onCopyMeeting ? (
            <Button
              variant="ghost"
              size="sm"
              className="mt-1 h-auto min-h-9 whitespace-normal py-1.5 text-left"
              onClick={onCopyMeeting}
            >
              <CopyPlus className="h-3.5 w-3.5" /> Use this meeting for the other online classes without one
            </Button>
          ) : null}
        </div>
      ) : item.room ? (
        <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">{item.room}</p>
      ) : null}

      {item.warnings.length && !dirty ? (
        <ul className="mt-2 space-y-1">
          {item.warnings.map((warning) => (
            <li key={warning} className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {warning}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-2.5 dark:border-zinc-800">
        <Button
          variant="outline"
          size="sm"
          aria-label={`Photos and proof (${item.date} ${item.startTime})`}
          onClick={onProof}
        >
          {draft.online ? <MonitorCheck className="h-3.5 w-3.5" /> : <Camera className="h-3.5 w-3.5" />}
          {item.photoCount
            ? `${item.photoCount} ${proofLabel}${item.photoCount === 1 ? '' : 's'}`
            : `Add ${proofLabel}`}
        </Button>
        {canEdit ? (
          <Button
            variant="outline"
            size="sm"
            aria-label={`Class details (${item.date} ${item.startTime})`}
            onClick={onDetails}
          >
            <Pencil className="h-3.5 w-3.5" /> Activities
          </Button>
        ) : null}
        <ClassFormButton sessionId={item.sessionId} label={item.date} text="Class form" />
        <Button variant="ghost" size="sm" asChild>
          <Link href={`/faculty/sessions/${item.sessionId}`}>Open class</Link>
        </Button>
      </div>
    </li>
  )
}
