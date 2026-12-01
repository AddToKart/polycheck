'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import {
  BookOpenCheck,
  CalendarRange,
  ClipboardList,
  FileSpreadsheet,
  FileUp,
  Images,
  Loader2,
  Users,
} from 'lucide-react'
import {
  ATTENDANCE_EXPORT_LAYOUTS,
  CLASS_RECORD_LAYOUTS,
  DEFAULT_ATTENDANCE_EXPORT,
  type AttendanceExportLayout,
  type AttendanceExportOptions,
  type ClassRecordLayout,
  type Section,
} from '@polycheck/shared'
import { formatSectionHeading } from '@polycheck/shared/utils'
import { api } from '@/lib/api-client'
import {
  ATTENDANCE_EXPORT_RANGES,
  classRecordPath,
  downloadSectionAttendance,
  saveBlob,
  type AttendanceExportFormat,
  type AttendanceExportRange,
  type DocumentFormat,
} from '@/lib/download'
import { useNotifications } from '@/lib/notifications'
import { describeMutationError } from '@/lib/run-mutation'
import { Button } from '@/components/ui/button'
import { PhotoSessionsDialog } from '@/components/proofs/PhotoSessionsDialog'
import { AttendanceExportDialog, readAttendanceExportDefault } from './AttendanceExportDialog'
import { DocumentCard } from './DocumentCard'

const safeSegment = (value: string) => value.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '')

const selectClass =
  'h-9 w-full cursor-pointer border border-zinc-300 bg-white px-2 text-sm text-foreground dark:border-zinc-700 dark:bg-zinc-900'

const FORMAT_NAMES: Record<DocumentFormat, string> = { pdf: 'PDF', docx: 'Word', csv: 'Excel (CSV)' }

const isDefaultExport = (options: AttendanceExportOptions) =>
  options.layout === DEFAULT_ATTENDANCE_EXPORT.layout &&
  options.details.join() === DEFAULT_ATTENDANCE_EXPORT.details.join()

function Choice({
  label,
  name,
  value,
  onChange,
  choices,
}: {
  label: string
  /** The accessible name, which says which document the choice belongs to. */
  name: string
  value: string
  onChange: (value: string) => void
  choices: ReadonlyArray<{ value: string; label: string }>
}) {
  return (
    <label className="grid gap-1 text-xs font-semibold text-zinc-600 dark:text-zinc-400">
      {label}
      <select
        aria-label={name}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={selectClass}
      >
        {choices.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {choice.label}
          </option>
        ))}
      </select>
    </label>
  )
}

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
  const [attendance, setAttendance] = useState<AttendanceExportOptions>(DEFAULT_ATTENDANCE_EXPORT)
  const [recordLayout, setRecordLayout] = useState<ClassRecordLayout>('week')
  const [choosingPhotos, setChoosingPhotos] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const heading = formatSectionHeading(section)

  // The professor's saved choices are on this device, so they are read after the first draw.
  useEffect(() => {
    const saved = readAttendanceExportDefault()
    if (saved) setAttendance(saved)
  }, [])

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

  const report = (format: AttendanceExportFormat, selectedRange = range, options = attendance) =>
    run(
      `report-${format}`,
      () =>
        downloadSectionAttendance(
          section.id,
          heading,
          format,
          selectedRange,
          isDefaultExport(options) ? undefined : options,
        ),
      ['Attendance report exported', `The ${format.toUpperCase()} file has been saved.`],
      'Export failed',
    )

  const generated = (kind: 'class-record' | 'master-list', format: DocumentFormat, label: string) =>
    run(
      `${kind}-${format}`,
      async () => {
        const blob = await api.downloadAssistantFile(
          kind === 'class-record'
            ? classRecordPath(section.id, format, recordLayout)
            : `/docs/master-list/${encodeURIComponent(section.id)}?format=${format}`,
        )
        const parts = [subjectCode, section.section, section.semester].map(safeSegment).filter(Boolean)
        const name = kind === 'class-record' ? 'Class-Record' : 'Master-List'
        saveBlob(blob, `${[name, ...parts].join('-')}.${format}`)
      },
      [`${label} downloaded`, 'The file has been saved.'],
      'Download failed',
    )

  const icon = (key: string) => (busy === key ? <Loader2 className="animate-spin motion-reduce:animate-none" /> : null)

  const formatButtons = (kind: 'class-record' | 'master-list', label: string) =>
    (['pdf', 'docx', 'csv'] as const).map((format) => (
      <Button
        key={format}
        size="sm"
        variant={format === 'pdf' ? 'default' : 'outline'}
        disabled={busy !== null}
        onClick={() => void generated(kind, format, label)}
        aria-label={`${label} ${format === 'docx' ? 'Word document' : format.toUpperCase()}`}
      >
        {icon(`${kind}-${format}`)} {FORMAT_NAMES[format]}
      </Button>
    ))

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
            contains={[
              'One row for each student, one column for each class',
              'Totals and attendance rate per student',
              'Online classes are shaded',
            ]}
            options={
              <>
                <Choice
                  label="Period"
                  name="Attendance report range"
                  value={range}
                  onChange={(value) => setRange(value as AttendanceExportRange)}
                  choices={ATTENDANCE_EXPORT_RANGES}
                />
                <Choice
                  label="Columns"
                  name="Attendance report columns"
                  value={attendance.layout}
                  onChange={(value) =>
                    setAttendance((current) => ({ ...current, layout: value as AttendanceExportLayout }))
                  }
                  choices={ATTENDANCE_EXPORT_LAYOUTS}
                />
              </>
            }
          >
            <Button
              size="sm"
              disabled={busy !== null}
              onClick={() => void report('pdf')}
              aria-label={`Export attendance report PDF (${heading})`}
            >
              {icon('report-pdf')} PDF
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy !== null}
              onClick={() => void report('csv')}
              aria-label={`Export attendance report CSV (${heading})`}
            >
              {icon('report-csv')} {FORMAT_NAMES.csv}
            </Button>
            <AttendanceExportDialog
              sectionId={section.id}
              range={range}
              busy={busy !== null}
              current={attendance}
              onSaved={setAttendance}
              onExport={(format, period, options) => void report(format, period, options)}
            />
          </DocumentCard>

          <DocumentCard
            title="Class record"
            description="The official grading sheet for the whole term, ready to sign."
            icon={<BookOpenCheck />}
            contains={[
              'Class list in alphabetical order',
              'Attendance by week or class date, with totals and rate',
              'Signature lines for the professor, chair and dean',
            ]}
            options={
              <Choice
                label="Columns"
                name="Class record columns"
                value={recordLayout}
                onChange={(value) => setRecordLayout(value as ClassRecordLayout)}
                choices={CLASS_RECORD_LAYOUTS}
              />
            }
          >
            {formatButtons('class-record', 'Class record')}
          </DocumentCard>

          <DocumentCard
            title="Monthly monitoring form"
            description="The campus faculty attendance monitoring form for one month."
            icon={<ClipboardList />}
            contains={[
              'One row for each class held',
              'Paste each online class’s platform and meeting link',
              'PDF form to sign, or an Excel (CSV) list',
            ]}
          >
            <Button size="sm" asChild>
              <Link href={`/faculty/sections/${section.id}/monitoring-form`}>Open monthly form</Link>
            </Button>
          </DocumentCard>

          <DocumentCard
            title="Class photos and meeting proof"
            description="Proof that the classes you choose met, in one PDF."
            icon={<Images />}
            contains={[
              'Choose the classes one by one',
              'Photos for face-to-face classes, screenshots for online ones',
              'Each with its date and time stamp',
            ]}
          >
            <Button size="sm" onClick={() => setChoosingPhotos(true)}>
              Choose classes
            </Button>
          </DocumentCard>

          <DocumentCard
            title="Master list"
            description="The official list of students enrolled in this class."
            icon={<Users />}
            contains={['Student number, name and course', 'Signature block on the PDF and Word copies']}
          >
            {formatButtons('master-list', 'Master list')}
          </DocumentCard>
        </div>
      </section>

      {choosingPhotos ? (
        <PhotoSessionsDialog sectionId={section.id} label={section.section} onClose={() => setChoosingPhotos(false)} />
      ) : null}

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
              contains={[
                'Excel, CSV, PDF or photos of a paper sheet',
                'You check every mark before anything is saved',
                'Saved marks show “Imported by professor”',
              ]}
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
