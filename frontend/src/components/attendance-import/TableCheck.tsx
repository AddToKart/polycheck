'use client'

import { useState } from 'react'
import { Plus, X, ZoomIn, ZoomOut } from 'lucide-react'
import { ATTENDANCE_IMPORT_UNCLEAR, type AttendanceImportProblem } from '@polycheck/shared'
import { Button } from '@/components/ui/button'
import {
  COLUMN_ROLE_LABELS,
  blankSlot,
  columnCount,
  columnRole,
  headingOf,
  rowLabel,
  setColumnRole,
  setSlots,
  slotWithDate,
  unclearAt,
  unclearLeft,
  type ColumnRole,
  type DraftTable,
  type ImportDraft,
} from '@/lib/attendance-import/draft'

interface Props {
  table: DraftTable
  schedule: ImportDraft['schedule']
  scan: boolean
  reviewed: boolean
  problems: AttendanceImportProblem[]
  onTable: (change: (table: DraftTable) => DraftTable) => void
  onCell: (row: number, column: number, value: string) => void
  onHeaderRow: (row: number) => void
  onReviewed: (reviewed: boolean) => void
}

const field =
  'h-9 w-full min-w-0 border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 text-xs text-zinc-800 dark:text-zinc-100'

/** Names and numbers must be readable in full, or they cannot be compared with the picture. */
const cellWidth = (role: ColumnRole) =>
  role === 'name' || role === 'email' ? 'min-w-48' : role === 'studentNumber' ? 'min-w-40' : 'min-w-20'

/** One sheet or page: its picture, what each column means, and every cell, editable. */
export function TableCheck({
  table,
  schedule,
  scan,
  reviewed,
  problems,
  onTable,
  onCell,
  onHeaderRow,
  onReviewed,
}: Props) {
  const [zoom, setZoom] = useState(1)
  const width = columnCount(table)
  const columns = Array.from({ length: width }, (_, index) => index)
  const meetings = table.layout.meetingColumns
  const unclear = unclearLeft(table)
  const flagged = new Set(
    problems.filter((problem) => problem.rowIndex !== undefined).map((p) => `${p.rowIndex}:${p.column ?? '*'}`),
  )

  return (
    <div className="space-y-4">
      {table.warnings.length > 0 && (
        <ul className="border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
          {table.warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}

      <div className={table.imageDataUrl ? 'grid gap-4 lg:grid-cols-2' : undefined}>
        {table.imageDataUrl && (
          <figure className="min-w-0">
            <div className="mb-1 flex items-center justify-between gap-2">
              <figcaption className="text-xs font-bold uppercase tracking-wider text-zinc-500">
                {scan ? 'The picture that was read' : 'The page'}
              </figcaption>
              <div className="flex gap-1">
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  aria-label="Zoom out"
                  disabled={zoom <= 1}
                  onClick={() => setZoom((value) => Math.max(1, value - 0.5))}
                >
                  <ZoomOut />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  aria-label="Zoom in"
                  disabled={zoom >= 4}
                  onClick={() => setZoom((value) => Math.min(4, value + 0.5))}
                >
                  <ZoomIn />
                </Button>
              </div>
            </div>
            <div className="max-h-[70vh] overflow-auto border border-zinc-200 dark:border-zinc-700">
              {/* eslint-disable-next-line @next/next/no-img-element -- a local data URL */}
              <img
                src={table.imageDataUrl}
                alt={`${table.label} as scanned`}
                style={{ width: `${zoom * 100}%`, maxWidth: 'none' }}
              />
            </div>
          </figure>
        )}

        <div className="min-w-0">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
              Headings are in
              <select
                className={`${field} w-auto`}
                value={table.layout.headerRow}
                onChange={(event) => onHeaderRow(Number(event.target.value))}
              >
                <option value={-1}>no row</option>
                {table.rows.slice(0, 25).map((row, index) => (
                  <option key={index} value={index}>
                    row {index + 1}: {row.filter(Boolean).slice(0, 3).join(', ').slice(0, 40) || 'empty'}
                  </option>
                ))}
              </select>
            </label>
            {unclear > 0 && (
              <span className="text-xs font-bold text-amber-700 dark:text-amber-400">
                {unclear} unclear {unclear === 1 ? 'cell' : 'cells'}: type what the sheet shows, or clear it to skip
              </span>
            )}
          </div>
          <div className="max-h-[70vh] overflow-auto border border-zinc-200 dark:border-zinc-700">
            <table className="border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-zinc-100 dark:bg-zinc-800">
                <tr>
                  <th className="sticky left-0 z-10 bg-zinc-100 px-2 py-1 text-left font-medium text-zinc-500 dark:bg-zinc-800">
                    Row
                  </th>
                  {columns.map((column) => (
                    <th key={column} className="min-w-24 px-1 py-1 text-left align-top">
                      <span className="block truncate px-1 text-[11px] font-bold text-zinc-700 dark:text-zinc-200">
                        {headingOf(table, column)}
                      </span>
                      <select
                        aria-label={`What column ${headingOf(table, column)} holds`}
                        className={field}
                        value={columnRole(table.layout, column)}
                        onChange={(event) =>
                          onTable((current) => ({
                            ...current,
                            layout: setColumnRole(current.layout, column, event.target.value as ColumnRole, schedule),
                          }))
                        }
                      >
                        {(Object.keys(COLUMN_ROLE_LABELS) as ColumnRole[]).map((role) => (
                          <option key={role} value={role}>
                            {COLUMN_ROLE_LABELS[role]}
                          </option>
                        ))}
                      </select>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row, rowIndex) =>
                  rowIndex <= table.layout.headerRow ? null : (
                    <tr key={rowIndex} className="border-t border-zinc-200 dark:border-zinc-800">
                      {/* Stays put while the marks scroll sideways. */}
                      <th
                        scope="row"
                        className="sticky left-0 z-[5] border-r border-zinc-200 bg-white px-2 py-1 text-left font-medium text-zinc-400 dark:border-zinc-800 dark:bg-zinc-900"
                      >
                        {rowIndex + 1}
                        <span className="block w-24 break-words text-[11px] leading-tight text-zinc-700 dark:text-zinc-200 sm:w-32">
                          {rowLabel(table, rowIndex)}
                        </span>
                      </th>
                      {columns.map((column) => {
                        const value = row[column] ?? ''
                        const doubt = unclearAt(table, rowIndex, column)
                        const isUnclear = value.includes(ATTENDANCE_IMPORT_UNCLEAR)
                        const bad = isUnclear || flagged.has(`${rowIndex}:${column}`) || flagged.has(`${rowIndex}:*`)
                        return (
                          <td key={column} className="p-0.5 align-top">
                            <input
                              aria-label={`Row ${rowIndex + 1}, ${headingOf(table, column)}`}
                              aria-invalid={isUnclear || undefined}
                              value={value}
                              maxLength={80}
                              onChange={(event) => onCell(rowIndex, column, event.target.value)}
                              className={`h-8 w-full ${cellWidth(columnRole(table.layout, column))} border px-1.5 text-xs text-zinc-800 dark:text-zinc-100 ${
                                bad
                                  ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/50'
                                  : 'border-transparent bg-transparent hover:border-zinc-300 dark:hover:border-zinc-700'
                              }`}
                            />
                            {doubt && isUnclear && (
                              <span className="block px-1 text-[10px] text-amber-700 dark:text-amber-400">
                                read as “{doubt.readings[0] || 'blank'}” and “{doubt.readings[1] || 'blank'}”
                              </span>
                            )}
                          </td>
                        )
                      })}
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <section aria-label="Class dates">
        <h3 className="mb-2 text-sm font-bold text-zinc-800 dark:text-zinc-100">
          Check the date of every attendance column
        </h3>
        {meetings.length === 0 && (
          <p className="text-sm text-zinc-500">Set at least one column to “Attendance” above.</p>
        )}
        <div className="space-y-2">
          {meetings.map(({ column, slots }) => (
            <div key={column} className="border border-zinc-200 p-2 dark:border-zinc-700">
              <p className="mb-1 text-xs font-bold text-maroon dark:text-golden">{headingOf(table, column)}</p>
              {slots.map((slot, index) => {
                const change = (next: typeof slot) =>
                  onTable((current) => ({
                    ...current,
                    layout: setSlots(
                      current.layout,
                      column,
                      slots.map((entry, at) => (at === index ? next : entry)),
                    ),
                  }))
                const name = `${headingOf(table, column)}${slots.length > 1 ? ` meeting ${index + 1}` : ''}`
                return (
                  <div key={index} className="mb-1 grid grid-cols-2 gap-2 sm:grid-cols-[1fr_auto_auto_auto]">
                    <input
                      type="date"
                      aria-label={`Date for ${name}`}
                      className={`${field} col-span-2 sm:col-span-1`}
                      value={slot.date}
                      onChange={(event) => change(slotWithDate(slot, event.target.value, schedule))}
                    />
                    <input
                      type="time"
                      aria-label={`Start time for ${name}`}
                      className={field}
                      value={slot.startTime}
                      onChange={(event) => change({ date: slot.date, startTime: event.target.value, endTime: slot.endTime })}
                    />
                    <input
                      type="time"
                      aria-label={`End time for ${name}`}
                      className={field}
                      value={slot.endTime}
                      onChange={(event) =>
                        change({ date: slot.date, startTime: slot.startTime, endTime: event.target.value })
                      }
                    />
                    {slots.length > 1 && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={`Remove ${name}`}
                        onClick={() =>
                          onTable((current) => ({
                            ...current,
                            layout: setSlots(
                              current.layout,
                              column,
                              slots.filter((_, at) => at !== index),
                            ),
                          }))
                        }
                      >
                        <X />
                      </Button>
                    )}
                  </div>
                )
              })}
              {slots.length < 6 && (
                <button
                  type="button"
                  className="mt-1 inline-flex min-h-11 items-center gap-1 text-xs text-maroon underline dark:text-golden md:min-h-0"
                  onClick={() =>
                    onTable((current) => ({
                      ...current,
                      layout: setSlots(current.layout, column, [...slots, blankSlot(schedule)]),
                    }))
                  }
                >
                  <Plus className="h-3 w-3" /> This column holds another meeting (cells like P/A)
                </button>
              )}
            </div>
          ))}
        </div>
      </section>

      {scan && (
        <label className="flex items-start gap-3 border-2 border-maroon p-3 text-sm text-zinc-800 dark:border-golden dark:text-zinc-100">
          <input
            type="checkbox"
            className="mt-0.5 h-5 w-5 shrink-0"
            checked={reviewed}
            onChange={(event) => onReviewed(event.target.checked)}
          />
          <span>
            I compared {table.label} with the picture, row by row, including the cells that are not highlighted.
          </span>
        </label>
      )}
    </div>
  )
}
