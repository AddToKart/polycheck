'use client'

import { Loader2 } from 'lucide-react'
import type { SchedulePreview, ScheduleRowStatus } from '@polycheck/shared'
import { formatTimeRange } from '@polycheck/shared/utils'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

const STATUS: Record<ScheduleRowStatus, { label: string; className: string }> = {
  added: { label: 'New', className: 'bg-golden text-maroon-dark' },
  changed: { label: 'Changes', className: 'bg-maroon text-white' },
  unchanged: { label: 'No change', className: 'border border-zinc-300 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300' },
  blocked: { label: 'Cannot save', className: 'border border-red-600 bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-200' },
}

interface Props {
  preview: SchedulePreview | null
  fileName: string
  saving: boolean
  /** A refusal from the last save, or a note that the preview was refreshed. */
  notice: string
  onSave: () => void
  onClose: () => void
}

function Messages({ items, tone }: { items: string[]; tone: 'problem' | 'warning' | 'change' }) {
  if (items.length === 0) return null
  const prefix = tone === 'problem' ? 'Problem: ' : tone === 'warning' ? 'Check: ' : ''
  return (
    <ul className="mt-1 space-y-0.5">
      {items.map((item) => (
        <li
          key={item}
          className={cn(
            'break-words text-xs',
            tone === 'problem' && 'font-semibold text-red-700 dark:text-red-300',
            tone === 'warning' && 'text-amber-800 dark:text-amber-300',
            tone === 'change' && 'text-zinc-600 dark:text-zinc-400',
          )}
        >
          {prefix}
          {item}
        </li>
      ))}
    </ul>
  )
}

/** What saving the file would do, row by row. Nothing is saved until the button is pressed. */
export function SchedulePreviewDialog({ preview, fileName, saving, notice, onSave, onClose }: Props) {
  if (!preview) return null
  const { counts } = preview
  const summary = [
    `${counts.added} new`,
    `${counts.changed} changed`,
    `${counts.unchanged} unchanged`,
    ...(counts.blocked ? [`${counts.blocked} cannot be saved`] : []),
    ...(counts.newSubjects ? [`${counts.newSubjects} new subject${counts.newSubjects === 1 ? '' : 's'}`] : []),
  ].join(' · ')

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="flex max-h-[92vh] w-[95vw] max-w-3xl flex-col gap-3">
        <DialogHeader>
          <DialogTitle>Check before saving</DialogTitle>
          <DialogDescription>
            {preview.professor.fullName} · {preview.term.label} · {fileName}
          </DialogDescription>
        </DialogHeader>

        <p className="text-sm font-semibold" role="status">
          {summary}
        </p>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
          {notice ? (
            <p role="alert" className="border border-amber-400 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              {notice}
            </p>
          ) : null}
          {preview.problems.map((problem) => (
            <p key={problem} role="alert" className="border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200">
              {problem}
            </p>
          ))}
          {preview.warnings.map((warning) => (
            <p key={warning} className="border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              {warning}
            </p>
          ))}

          <ul className="divide-y divide-zinc-200 border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {preview.rows.map((row) => (
              <li key={row.row} className="p-3" data-testid={`preview-row-${row.row}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-foreground">
                      {row.subjectCode || 'No subject code'} · {row.course} {row.section}
                    </p>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400">
                      Row {row.row} · {row.subjectTitle}
                      {row.newSubject ? ' (new subject)' : ''}
                    </p>
                  </div>
                  <span className={cn('shrink-0 px-2 py-0.5 text-xs font-bold', STATUS[row.status].className)}>
                    {STATUS[row.status].label}
                  </span>
                </div>
                <ul className="mt-1 text-sm text-foreground">
                  {row.meetings.map((meeting, index) => (
                    <li key={index}>
                      {meeting.day} {formatTimeRange(meeting.startTime, meeting.endTime)}
                      {meeting.room ? ` · ${meeting.room}` : ' · no room given'}
                    </li>
                  ))}
                </ul>
                <Messages items={row.problems} tone="problem" />
                <Messages items={row.warnings} tone="warning" />
                <Messages items={row.changes} tone="change" />
              </li>
            ))}
          </ul>

          {preview.missing.length > 0 ? (
            <div className="border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700">
              <p className="font-semibold">Not in this file, so they stay as they are</p>
              <ul className="mt-1 list-inside list-disc text-zinc-700 dark:text-zinc-300">
                {preview.missing.map((item) => (
                  <li key={item.sectionId}>{item.label}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
          <p className="min-w-0 text-xs text-zinc-600 dark:text-zinc-400">
            {preview.canSave
              ? 'Classes already held and their attendance are not changed.'
              : counts.blocked > 0 || preview.problems.length > 0
                ? 'Fix the file and upload it again.'
                : 'Every class already matches. There is nothing to save.'}
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              {preview.canSave ? 'Cancel' : 'Close'}
            </Button>
            <Button type="button" onClick={onSave} disabled={!preview.canSave || saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" /> : null}
              {saving ? 'Saving…' : 'Save classes'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
