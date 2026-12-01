'use client'

import { useState } from 'react'
import Link from 'next/link'
import { BookOpenCheck, CalendarRange, ClipboardList, FileSpreadsheet, FileUp, Images, Loader2, Users } from 'lucide-react'
import type { AttendanceExportOptions, Section } from '@polycheck/shared'
import { formatSectionHeading } from '@polycheck/shared/utils'
import { api } from '@/lib/api-client'
import {
  ATTENDANCE_EXPORT_RANGES,
  downloadSectionAttendance,
  saveBlob,
  type AttendanceExportFormat,
  type AttendanceExportRange,
} from '@/lib/download'
import { useNotifications } from '@/lib/notifications'
import { describeMutationError } from '@/lib/run-mutation'
import { Button } from '@/components/ui/button'
import { PhotoReportButton } from '@/components/proofs/PhotoReportButton'
import { AttendanceExportDialog, readAttendanceExportDefault } from './AttendanceExportDialog'
import { DocumentCard } from './DocumentCard'

const safeSegment = (value: string) => value.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '')

const selectClass =
  'h-9 cursor-pointer border border-zinc-300 bg-white px-2 text-sm text-foreground dark:border-zinc-700 dark:bg-zinc-900'

const spinner = <Loader2 className="animate-spin motion-reduce:animate-none" />

interface SectionDocumentsProps {
  section: Section
  subjectCode: string
  /** Only the section's professor can bring attendance in from their own sheet. */
  canImport: boolean
}

/** Every document a section can produce, each saying what it is for and what is inside. */
export function SectionDocuments({ section, subjectCode, canImport }: SectionDocumentsProps) {
  const { addNotification } = useNotifications()
  const [range, setRange] = useState<AttendanceExportRange>('all')
  const [busy, setBusy] = useState<string | null>(null)
  const heading = formatSectionHeading(section)

  const run = async (key: string, work: () => Promise<void>, done: [string, string], failure: string) => {
    if (busy) return
    setBusy(key)
    try {
      await work()
      addNotification('success', ...done)
    } catch (error) {
      addNotification('error', failure, describeMutationError(error))
    } finally {
      setBusy(null)
    }
  }

  const report = (format: AttendanceExportFormat, selectedRange = range, options: AttendanceExportOptions | undefined = readAttendanceExportDefault()) =>
    run(
      `report-${format}`,
      () => downloadSectionAttendance(section.id, heading, format, selectedRange, options),
      ['Attendance report exported', `The ${format.toUpperCase()} file has been saved.`],
      'Export failed',
    )

  const generated = (kind: 'class-record' | 'master-list', format: 'pdf' | 'docx', label: string) =>
    run(
      `${kind}-${format}`,
      async () => {
        const blob = await api.downloadAssistantFile(`/docs/${kind}/${encodeURIComponent(section.id)}?format=${format}`)
        const parts = [subjectCode, section.section, section.semester].map(safeSegment).filter(Boolean)
        const name = kind === 'class-record' ? 'Class-Record' : 'Master-List'
        saveBlob(blob, `${[name, ...parts].join('-')}.${format}`)
      },
      [`${label} downloaded`, 'The file has been saved.'],
      'Download failed',
    )

  return (
    <div className="space-y-6">
      <section aria-labelledby="reports-heading">
        <h2 id="reports-heading" className="mb-3 font-heading text-lg font-bold">
          Download documents
        </h2>
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          <DocumentCard
            title="Attendance report"
            description="Who attended each class in a period you choose."
            icon={<CalendarRange />}
            contains={['Every student’s mark for each class date', 'Totals and attendance rate per student', 'No check-in times']}
          >
            <select
              aria-label="Attendance report range"
              value={range}
              onChange={(event) => setRange(event.target.value as AttendanceExportRange)}
              className={selectClass}
            >
              {ATTENDANCE_EXPORT_RANGES.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <Button size="sm" disabled={busy !== null} onClick={() => void report('pdf')} aria-label={`Export attendance report PDF (${heading})`}>
              {busy === 'report-pdf' ? spinner : null} PDF to print
            </Button>
            <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void report('csv')} aria-label={`Export attendance report CSV (${heading})`}>
              {busy === 'report-csv' ? spinner : null} CSV for Excel
            </Button>
            <AttendanceExportDialog sectionId={section.id} range={range} busy={busy !== null} onExport={report} />
          </DocumentCard>

          <DocumentCard
            title="Class record"
            description="The official grading sheet for the whole term, ready to sign."
            icon={<BookOpenCheck />}
            contains={['Class list in alphabetical order', '18-week attendance grid with totals and rate', 'Signature lines for the professor, chair and dean']}
          >
            <Button size="sm" disabled={busy !== null} onClick={() => void generated('class-record', 'pdf', 'Class record')}>
              {busy === 'class-record-pdf' ? spinner : null} Download class record
            </Button>
          </DocumentCard>

          <DocumentCard
            title="Monthly monitoring form"
            description="The campus faculty attendance monitoring form for one month."
            icon={<ClipboardList />}
            contains={['One row for each class held', 'Each class’s attendance sheet as evidence', 'Names of the reviewer and approver']}
          >
            <Button size="sm" asChild>
              <Link href={`/faculty/sections/${section.id}/monitoring-form`}>Open monthly form</Link>
            </Button>
          </DocumentCard>

          <DocumentCard
            title="Class photos"
            description="Proof that classes met, gathered into one PDF."
            icon={<Images />}
            contains={['Photos taken during class', 'The date and time each photo was taken', 'All dates or a range you choose']}
          >
            <PhotoReportButton scope={{ sectionId: section.id }} label={section.section} text="Choose dates and download" chooseDates />
          </DocumentCard>

          <DocumentCard
            title="Master list"
            description="The official list of students enrolled in this class."
            icon={<Users />}
            contains={['Student number, name and course', 'Signature block']}
          >
            <Button size="sm" disabled={busy !== null} onClick={() => void generated('master-list', 'pdf', 'Master list')} aria-label="Master list PDF">
              {busy === 'master-list-pdf' ? spinner : null} PDF
            </Button>
            <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void generated('master-list', 'docx', 'Master list')} aria-label="Master list Word document">
              {busy === 'master-list-docx' ? spinner : null} Word
            </Button>
          </DocumentCard>
        </div>
      </section>

      {canImport ? (
        <section aria-labelledby="bring-in-heading">
          <h2 id="bring-in-heading" className="mb-3 font-heading text-lg font-bold">
            Bring in attendance
          </h2>
          <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            <DocumentCard
              title="Import attendance"
              description="For students who could not scan: add marks from your own sheet."
              icon={<FileUp />}
              contains={['Excel, CSV, PDF or photos of a paper sheet', 'You check every mark before anything is saved', 'Saved marks show “Imported by professor”']}
            >
              <Button size="sm" asChild>
                <Link href={`/faculty/sections/${section.id}/import-attendance`}>
                  <FileSpreadsheet /> Import attendance
                </Link>
              </Button>
            </DocumentCard>
          </div>
        </section>
      ) : null}
    </div>
  )
}
