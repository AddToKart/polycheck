'use client'

import { useState } from 'react'
import { FileDown, FileText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  ATTENDANCE_EXPORT_RANGES,
  downloadSectionAttendance,
  type AttendanceExportFormat,
  type AttendanceExportRange,
} from '@/lib/download'
import { useNotifications } from '@/lib/notifications'
import { describeMutationError } from '@/lib/run-mutation'

/**
 * Section attendance report export: a range selector (last 7 days / last 30
 * days / whole semester) plus CSV and PDF buttons. Rows carry the class date
 * and the per-student attendance calculations — no timestamps.
 */
export function AttendanceReportExport({
  sectionId,
  label,
  className = '',
}: {
  sectionId: string
  label: string
  className?: string
}) {
  const { addNotification } = useNotifications()
  const [range, setRange] = useState<AttendanceExportRange>('7')
  const [exporting, setExporting] = useState<AttendanceExportFormat | null>(null)

  const exportAs = async (format: AttendanceExportFormat) => {
    if (!sectionId || exporting) return
    setExporting(format)
    try {
      await downloadSectionAttendance(sectionId, label, format, range)
      addNotification('success', 'Attendance report exported', `The ${format.toUpperCase()} file has been saved.`)
    } catch (error) {
      addNotification('error', 'Export failed', describeMutationError(error))
    } finally {
      setExporting(null)
    }
  }

  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      <select
        aria-label="Attendance report range"
        value={range}
        onChange={(event) => setRange(event.target.value as AttendanceExportRange)}
        className="h-9 rounded-none border border-zinc-300 bg-white px-2 text-xs font-medium text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
      >
        {ATTENDANCE_EXPORT_RANGES.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <Button
        variant="outline"
        size="sm"
        aria-label={`Export attendance report CSV (${label})`}
        disabled={exporting !== null}
        onClick={() => void exportAs('csv')}
      >
        <FileDown className="w-3.5 h-3.5" />
        CSV
      </Button>
      <Button
        variant="outline"
        size="sm"
        aria-label={`Export attendance report PDF (${label})`}
        disabled={exporting !== null}
        onClick={() => void exportAs('pdf')}
      >
        <FileText className="w-3.5 h-3.5" />
        PDF
      </Button>
    </div>
  )
}
