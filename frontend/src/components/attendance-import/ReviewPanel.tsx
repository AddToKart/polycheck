'use client'

import { useState } from 'react'
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react'
import {
  ATTENDANCE_IMPORT_MARKS,
  ATTENDANCE_IMPORT_MARK_LABELS,
  type AttendanceImportMark,
  type AttendanceImportPreview,
  type AttendanceImportProblem,
} from '@polycheck/shared'
import { Button } from '@/components/ui/button'
import type { ImportDraft } from '@/lib/attendance-import/draft'

interface Props {
  draft: ImportDraft
  preview: AttendanceImportPreview | null
  checking: boolean
  saving: boolean
  error: string | null
  onSymbol: (symbol: string, mark: AttendanceImportMark | '') => void
  onStudent: (rowKey: string, choice: string) => void
  onConflict: (cellKey: string, choice: 'use_file' | 'keep') => void
  onAllNoCheckIn: (useFile: boolean) => void
  onSession: (date: string, session: { sessionId: string; startTime: string; endTime: string }) => void
  onFix: (problem: AttendanceImportProblem) => void
  onSave: () => void
}

const CONFLICT_PAGE = 50
const field =
  'h-9 min-w-0 border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 text-xs text-zinc-800 dark:text-zinc-100'
const heading = 'text-sm font-bold uppercase tracking-wider text-maroon dark:text-golden'
const box = 'border border-zinc-200 dark:border-zinc-700 p-4'

const label = (status: string | undefined) =>
  status ? (ATTENDANCE_IMPORT_MARK_LABELS[status as AttendanceImportMark] ?? status) : 'nothing'

function Count({ value, text }: { value: number; text: string }) {
  return (
    <div className={box}>
      <p className="text-2xl font-heading font-bold text-maroon-dark dark:text-white">{value}</p>
      <p className="text-xs text-zinc-500 dark:text-zinc-400">{text}</p>
    </div>
  )
}

export function ReviewPanel({
  draft,
  preview,
  checking,
  saving,
  error,
  onSymbol,
  onStudent,
  onConflict,
  onAllNoCheckIn,
  onSession,
  onFix,
  onSave,
}: Props) {
  const [shownConflicts, setShownConflicts] = useState(CONFLICT_PAGE)
  const names = new Map(preview?.roster.map((student) => [student.studentId, student.fullName]))
  const meetings = new Map(preview?.meetings.map((meeting) => [meeting.key, meeting]))
  // Every conflict stays listed after a choice, so it can be changed back.
  const conflicts =
    preview?.cells.filter(
      (cell) => cell.action === 'conflict' || (cell.action === 'update' && cell.currentStatus !== undefined),
    ) ?? []
  const rowsToDecide =
    preview?.rows.filter(
      (row) => row.status !== 'matched' || row.matchedBy === 'teacher' || draft.studentChoices[row.key] !== undefined,
    ) ?? []
  const untouched = preview?.cells.filter((cell) => cell.action === 'locked' || cell.action === 'blocked') ?? []
  const choosing = preview?.meetings.filter((meeting) => meeting.choices) ?? []
  const missing = draft.seenSymbols.filter(({ symbol }) => !(symbol in draft.symbols)).length
  const writes = preview ? preview.summary.create + preview.summary.fill + preview.summary.update : 0

  return (
    <div className="space-y-6">
      <section className={box} aria-label="What each mark means">
        <h2 className={heading}>What each mark means</h2>
        <p className="mb-3 mt-1 text-xs text-zinc-500 dark:text-zinc-400">
          Blank cells are always skipped. Signs such as / or X mean different things to different teachers, so choose
          them yourself.
          {missing > 0 && <strong className="text-amber-700 dark:text-amber-400"> {missing} still need a meaning.</strong>}
        </p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {draft.seenSymbols.map(({ symbol, count }) => (
            <label key={symbol} className="flex items-center gap-2 text-sm">
              <span className="w-24 shrink-0 truncate font-mono font-bold text-zinc-800 dark:text-zinc-100">
                {symbol}
                <span className="ml-1 text-[10px] font-normal text-zinc-400">×{count}</span>
              </span>
              <select
                aria-label={`Meaning of ${symbol}`}
                className={`${field} flex-1 ${draft.symbols[symbol] ? '' : 'border-amber-500'}`}
                value={draft.symbols[symbol] ?? ''}
                onChange={(event) => onSymbol(symbol, event.target.value as AttendanceImportMark | '')}
              >
                <option value="">Choose…</option>
                {ATTENDANCE_IMPORT_MARKS.map((mark) => (
                  <option key={mark} value={mark}>
                    {ATTENDANCE_IMPORT_MARK_LABELS[mark]}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      </section>

      {error && (
        <p role="alert" className="border border-red-600 bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </p>
      )}
      <p aria-live="polite" className="text-xs text-zinc-500">
        {checking ? 'Checking against your records…' : ''}
      </p>

      {preview && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Count value={preview.summary.create + preview.summary.fill} text="new marks" />
            <Count value={preview.summary.update} text="marks changed to match the file" />
            <Count value={preview.summary.same} text="already match" />
            <Count value={preview.summary.newClasses} text="past classes to create (no QR)" />
          </div>

          {choosing.length > 0 && (
            <section className={box}>
              <h2 className={heading}>Which class?</h2>
              {choosing.map((meeting) => (
                <label key={meeting.key} className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                  <span>{meeting.date} has more than one class:</span>
                  <select
                    className={field}
                    defaultValue=""
                    onChange={(event) => {
                      const choice = meeting.choices!.find((entry) => entry.sessionId === event.target.value)
                      if (choice) onSession(meeting.date, choice)
                    }}
                  >
                    <option value="" disabled>
                      Choose the class
                    </option>
                    {meeting.choices!.map((choice) => (
                      <option key={choice.sessionId} value={choice.sessionId}>
                        {choice.startTime} to {choice.endTime}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </section>
          )}

          {rowsToDecide.length > 0 && (
            <section className={box} aria-label="Students to confirm">
              <h2 className={heading}>Students to confirm</h2>
              <ul className="mt-3 divide-y divide-zinc-200 dark:divide-zinc-800">
                {rowsToDecide.map((row) => {
                  const suggested = new Set(row.candidates.map((student) => student.studentId))
                  const value = draft.studentChoices[row.key] ?? ''
                  return (
                    <li key={row.key} className="flex flex-wrap items-center gap-2 py-2">
                      <div className="min-w-0 flex-1 basis-52">
                        <p className="truncate text-sm font-medium text-zinc-800 dark:text-zinc-100">
                          {row.fileName || row.fileStudentNumber || row.fileEmail || 'No name'}
                        </p>
                        <p className="truncate text-xs text-zinc-500">
                          {draft.tables.find((table) => table.id === row.tableId)?.label}, row {row.rowIndex + 1}
                          {row.fileStudentNumber ? ` · ${row.fileStudentNumber}` : ''}
                        </p>
                      </div>
                      {row.status === 'confirm' && row.student && (
                        <Button type="button" size="sm" variant="outline" onClick={() => onStudent(row.key, row.student!.studentId)}>
                          Yes, it is {row.student.fullName}
                        </Button>
                      )}
                      <select
                        aria-label={`Student for row ${row.rowIndex + 1}`}
                        className={`${field} basis-52 ${value ? '' : 'border-amber-500'}`}
                        value={value}
                        onChange={(event) => onStudent(row.key, event.target.value)}
                      >
                        <option value="">Choose the student…</option>
                        <option value="skip">Skip this row</option>
                        {row.candidates.length > 0 && (
                          <optgroup label="Likely">
                            {row.candidates.map((student) => (
                              <option key={student.studentId} value={student.studentId}>
                                {student.fullName} ({student.studentNumber ?? 'no number'})
                              </option>
                            ))}
                          </optgroup>
                        )}
                        <optgroup label="Everyone in the section">
                          {preview.roster
                            .filter((student) => !suggested.has(student.studentId))
                            .map((student) => (
                              <option key={student.studentId} value={student.studentId}>
                                {student.fullName} ({student.studentNumber ?? 'no number'})
                              </option>
                            ))}
                        </optgroup>
                      </select>
                    </li>
                  )
                })}
              </ul>
            </section>
          )}

          {conflicts.length > 0 && (
            <section className={box} aria-label="Different from the system">
              <h2 className={heading}>Different from what the system has</h2>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                The system&rsquo;s mark is kept unless you choose the file.
              </p>
              {preview.summary.noCheckInConflicts > 0 && (
                <label className="mt-3 flex items-start gap-3 bg-zinc-100 p-3 text-sm dark:bg-zinc-800">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-5 w-5 shrink-0"
                    checked={draft.useFileForNoCheckIn}
                    onChange={(event) => onAllNoCheckIn(event.target.checked)}
                  />
                  <span>
                    Use the file for the {preview.summary.noCheckInConflicts}{' '}
                    {preview.summary.noCheckInConflicts === 1 ? 'mark' : 'marks'} where the student is absent only
                    because they never checked in (for example, no phone).
                  </span>
                </label>
              )}
              <ul className="mt-3 divide-y divide-zinc-200 dark:divide-zinc-800">
                {conflicts.slice(0, shownConflicts).map((cell) => (
                  <li key={cell.key} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                    <div className="min-w-0 flex-1 basis-52">
                      <p className="truncate font-medium text-zinc-800 dark:text-zinc-100">{names.get(cell.studentId)}</p>
                      <p className="text-xs text-zinc-500">
                        {meetings.get(cell.meetingKey)?.date}: system {label(cell.currentStatus)}, file {label(cell.mark)}
                        {cell.noCheckIn ? ' · never checked in' : ''}
                      </p>
                    </div>
                    <select
                      aria-label={`Which mark for ${names.get(cell.studentId)} on ${meetings.get(cell.meetingKey)?.date}`}
                      className={field}
                      value={cell.action === 'update' ? 'use_file' : 'keep'}
                      onChange={(event) => onConflict(cell.key, event.target.value as 'use_file' | 'keep')}
                    >
                      <option value="keep">Keep {label(cell.currentStatus)}</option>
                      <option value="use_file">Use file: {label(cell.mark)}</option>
                    </select>
                  </li>
                ))}
              </ul>
              {conflicts.length > shownConflicts && (
                <Button type="button" size="sm" variant="outline" onClick={() => setShownConflicts((n) => n + CONFLICT_PAGE)}>
                  Show more ({conflicts.length - shownConflicts} left)
                </Button>
              )}
            </section>
          )}

          {untouched.length > 0 && (
            <details className={box}>
              <summary className="cursor-pointer text-sm font-bold text-zinc-800 dark:text-zinc-100">
                {untouched.length} marks will not be changed
              </summary>
              <ul className="mt-2 space-y-1 text-xs text-zinc-600 dark:text-zinc-300">
                {untouched.map((cell) => (
                  <li key={cell.key}>
                    {names.get(cell.studentId)}, {meetings.get(cell.meetingKey)?.date}: {cell.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}

          {preview.notInFile.length > 0 && (
            <details className={box}>
              <summary className="cursor-pointer text-sm font-bold text-zinc-800 dark:text-zinc-100">
                {preview.notInFile.length} enrolled students are not in the file. Nothing is recorded for them.
              </summary>
              <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-300">
                {preview.notInFile.map((student) => student.fullName).join('; ')}
              </p>
            </details>
          )}

          {preview.warnings.length > 0 && (
            <section className="border border-amber-300 bg-amber-50 p-4 dark:border-amber-700 dark:bg-amber-950/40">
              <h2 className="flex items-center gap-2 text-sm font-bold text-amber-900 dark:text-amber-200">
                <Info className="h-4 w-4" /> Please check
              </h2>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-amber-900 dark:text-amber-200">
                {preview.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </section>
          )}

          {preview.problems.length > 0 && (
            <section role="alert" className="border-2 border-red-600 p-4">
              <h2 className="flex items-center gap-2 text-sm font-bold text-red-700 dark:text-red-400">
                <AlertTriangle className="h-4 w-4" /> Fix {preview.problems.length === 1 ? 'this' : 'these'} before saving
              </h2>
              <ul className="mt-2 max-h-64 space-y-2 overflow-y-auto text-sm text-zinc-800 dark:text-zinc-100">
                {preview.problems.map((problem, index) => (
                  <li key={`${problem.code}-${index}`} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0">{problem.message}</span>
                    {problem.tableId && problem.code !== 'row_needs_student' && (
                      <Button type="button" size="sm" variant="outline" onClick={() => onFix(problem)}>
                        Go to it
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-zinc-200 pt-4 dark:border-zinc-700">
        {preview?.canSave && (
          <span className="mr-auto flex items-center gap-2 text-sm text-green-700 dark:text-green-400">
            <CheckCircle2 className="h-4 w-4" /> Ready. They will be labelled “Imported by teacher”.
          </span>
        )}
        <Button type="button" disabled={!preview?.canSave || checking || saving} onClick={onSave}>
          {saving ? 'Saving…' : `Save ${writes} ${writes === 1 ? 'mark' : 'marks'}`}
        </Button>
      </div>
    </div>
  )
}
