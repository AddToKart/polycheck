'use client'

import { useEffect, useId, useState } from 'react'
import {
  ATTENDANCE_EXPORT_DETAILS,
  ATTENDANCE_EXPORT_LAYOUTS,
  ATTENDANCE_EXPORT_PRESETS,
  type AttendanceExportLayout,
  type AttendanceExportOptions,
  type AttendanceExportPreview,
} from '@polycheck/shared'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { api } from '@/lib/api-client'
import { ATTENDANCE_EXPORT_RANGES, loadAttendanceExportPreview, type AttendanceExportFormat, type AttendanceExportRange } from '@/lib/download'
import { describeMutationError } from '@/lib/run-mutation'

const preferenceKey = (userId: string) => 'polycheck:attendance-export:' + userId
const defaultOptions = ATTENDANCE_EXPORT_PRESETS[1].options

export function readAttendanceExportDefault(): AttendanceExportOptions | undefined {
  try {
    const user = api.getCurrentUser?.()
    if (!user) return undefined
    const value = JSON.parse(window.localStorage.getItem(preferenceKey(user.id)) ?? 'null')
    if (!value || !ATTENDANCE_EXPORT_LAYOUTS.some(({ value: layout }) => layout === value.layout) ||
        !Array.isArray(value.details) ||
        !value.details.every((detail: unknown) => ATTENDANCE_EXPORT_DETAILS.some(({ value: key }) => key === detail))) {
      return undefined
    }
    return { layout: value.layout, details: [...new Set(value.details)] } as AttendanceExportOptions
  } catch {
    return undefined
  }
}

interface AttendanceExportDialogProps {
  sectionId: string
  range: AttendanceExportRange
  busy: boolean
  /** What the card is set to, so the dialog opens on the same choice. */
  current: AttendanceExportOptions
  /** Called when the professor saves these choices as their default. */
  onSaved: (options: AttendanceExportOptions) => void
  onExport: (format: AttendanceExportFormat, range: AttendanceExportRange, options: AttendanceExportOptions) => void
}

export function AttendanceExportDialog({ sectionId, range, busy, current, onSaved, onExport }: AttendanceExportDialogProps) {
  const [open, setOpen] = useState(false)
  const [options, setOptions] = useState<AttendanceExportOptions>(defaultOptions)
  const [period, setPeriod] = useState(range)
  const [preview, setPreview] = useState<AttendanceExportPreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saveStatus, setSaveStatus] = useState('')
  const inputId = useId()

  useEffect(() => {
    if (!open) return
    const abort = new AbortController()
    const timeout = window.setTimeout(() => {
      void loadAttendanceExportPreview(sectionId, period, options, abort.signal)
        .then((result) => { if (!abort.signal.aborted) setPreview(result) })
        .catch((cause: unknown) => { if (!abort.signal.aborted) setError(describeMutationError(cause)) })
    }, 150)
    return () => { abort.abort(); window.clearTimeout(timeout) }
  }, [open, options, period, sectionId])

  const changeOptions = (next: AttendanceExportOptions) => {
    setPreview(null)
    setError(null)
    setSaveStatus('')
    setOptions({ ...next, details: [...next.details] })
  }
  const saveDefault = () => {
    try {
      const user = api.getCurrentUser?.()
      if (!user) throw new Error()
      window.localStorage.setItem(preferenceKey(user.id), JSON.stringify(options))
      onSaved(options)
      setSaveStatus('Saved as your default on this browser.')
    } catch {
      setSaveStatus('Could not save the default on this browser.')
    }
  }
  const selectClass = 'h-9 w-full border border-input bg-background px-2 text-sm'

  return (
    <Dialog open={open} onOpenChange={(next) => {
      if (next) {
        changeOptions(current)
        setPeriod(range)
      }
      setOpen(next)
    }}>
      <DialogTrigger asChild><Button size="sm" variant="ghost">Preview and more options</Button></DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Attendance report</DialogTitle>
          <DialogDescription>Choose what goes in it and check the preview before downloading.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2" aria-label="Report presets">
          {ATTENDANCE_EXPORT_PRESETS.map(({ label, options: preset }) => (
            <Button key={label} size="sm" variant="outline" onClick={() => changeOptions(preset)}>{label}</Button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label htmlFor={inputId + '-layout'} className="grid gap-1 text-sm font-semibold">
            Class columns
            <select id={inputId + '-layout'} className={selectClass} value={options.layout}
              onChange={(event) => changeOptions({ ...options, layout: event.target.value as AttendanceExportLayout })}>
              {ATTENDANCE_EXPORT_LAYOUTS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label htmlFor={inputId + '-range'} className="grid gap-1 text-sm font-semibold">
            Reporting period
            <select id={inputId + '-range'} className={selectClass} value={period} onChange={(event) => {
              setPreview(null)
              setError(null)
              setPeriod(event.target.value as AttendanceExportRange)
            }}>
              {ATTENDANCE_EXPORT_RANGES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        </div>
        {options.layout.startsWith('week') && <p className="text-xs text-muted-foreground">Week 1 starts on the Monday of the section’s first scheduled class.</p>}
        <fieldset className="grid gap-2 border border-border p-3 sm:grid-cols-2">
          <legend className="px-1 text-sm font-semibold">Include</legend>
          {ATTENDANCE_EXPORT_DETAILS.map(({ value, label }) => (
            <label key={value} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={options.details.includes(value)} onChange={(event) => changeOptions({
                ...options,
                details: event.target.checked ? [...options.details, value] : options.details.filter((detail) => detail !== value),
              })} />
              {label}
            </label>
          ))}
        </fieldset>
        <section aria-label="Report preview" className="min-w-0 border border-border">
          <div className="bg-muted px-3 py-2 text-sm font-semibold">Report preview</div>
          {error ? <p role="alert" className="p-3 text-sm">{error}</p> : preview ? (
            <div className="space-y-3 p-3">
              <p className="font-heading text-base font-semibold">{preview.title}</p>
              <div className="text-xs text-muted-foreground">
                {preview.context.map((line) => <p key={line}>{line}</p>)}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="bg-muted"><tr>{preview.columns.map((column, index) => <th key={index} scope="col" className="whitespace-nowrap px-2 py-2">{column}</th>)}</tr></thead>
                  <tbody>{preview.rows.map((row, index) => <tr key={index} className="border-b border-border">
                    {row.map((cell, position) => <td key={position} className="whitespace-nowrap px-2 py-2">{cell}</td>)}
                  </tr>)}</tbody>
                </table>
              </div>
              <p className="text-xs text-muted-foreground">
                Showing {preview.rows.length} of {preview.studentCount} students.
                {options.layout === 'summary'
                  ? ` Report covers ${preview.meetingCount} class meetings.`
                  : ` Showing ${preview.shownMeetings} of ${preview.meetingCount} meeting columns.`}
              </p>
              {preview.legend.length > 0 && <p className="text-xs">{preview.legend.join(' · ')}</p>}
              {preview.notes.length > 0 && <div className="text-xs"><h3 className="font-semibold">Class activity notes</h3>{preview.notes.map((note) => <p key={note}>{note}</p>)}</div>}
              {preview.signatureLines.length > 0 && <div className="text-xs"><h3 className="font-semibold">PDF sign-off</h3>{preview.signatureLines.map((line) => <p key={line}>{line}</p>)}</div>}
            </div>
          ) : <p role="status" className="p-3 text-sm">Loading preview…</p>}
        </section>
        {saveStatus && <p role="status" className="text-sm">{saveStatus}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={saveDefault}>Save as my default</Button>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => onExport('csv', period, options)}>Download CSV</Button>
          <Button size="sm" disabled={busy} onClick={() => onExport('pdf', period, options)}>Download PDF</Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
