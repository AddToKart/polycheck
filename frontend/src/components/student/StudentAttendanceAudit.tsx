'use client'

import { Clock } from 'lucide-react'
import type { AttendanceRecord } from '@polycheck/shared'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { FilterToolbar } from '@/components/list/FilterToolbar'
import { ResultsBar, StatusTabs, type StatusTab } from '@/components/list/ListParts'
import { PaginationBar } from '@/components/ui/pagination-bar'
import type { FilterDefinition } from '@/lib/list-filters'
import { AttendanceRow } from './StudentDashboardOverview'

interface StudentAttendanceAuditProps {
  records: AttendanceRecord[]
  filteredCount: number
  totalCount: number
  /** 'all' or an attendance status. */
  status: string
  statusTabs: StatusTab[]
  /** Counted from zero. */
  page: number
  pageCount: number
  pageSize: number
  filters: FilterDefinition[]
  onStatusChange: (status: string) => void
  onPageChange: (page: number) => void
  onReportIssue: (record: AttendanceRecord) => void
  onRequestExcuse: (record: AttendanceRecord) => void
  sectionSubjectName: (sectionId: string) => string
  onClearFilters: () => void
}

export function StudentAttendanceAudit(props: StudentAttendanceAuditProps) {
  return (
    <Card className="rounded-none border-zinc-300 dark:border-zinc-800 border-t-4 border-t-maroon dark:border-t-golden">
      <CardHeader className="border-b border-zinc-300 dark:border-zinc-800 p-4 sm:p-6">
        <CardTitle className="text-sm font-bold uppercase tracking-widest flex items-center gap-2">
          <Clock className="w-4 h-4 text-maroon dark:text-golden" />
          Full Attendance Audit
        </CardTitle>
        <StatusTabs
          label="Attendance status"
          className="pt-3"
          value={props.status}
          onChange={props.onStatusChange}
          tabs={props.statusTabs}
        />
        <FilterToolbar className="pt-3" label="Attendance filters" filters={props.filters} onClearAll={props.onClearFilters} />
        <ResultsBar shown={props.filteredCount} total={props.totalCount} noun="record" />
      </CardHeader>
      <CardContent className="p-0">
        <div className="overflow-x-auto">
          <table className="block w-full text-sm sm:table">
            <thead className="hidden sm:table-header-group">
              <tr className="border-b-2 border-zinc-300/60 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900/30">
                <th className="text-left px-6 py-4 text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Subject</th>
                <th className="text-left px-6 py-4 text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Date/Time</th>
                <th className="text-right px-6 py-4 text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Result</th>
                <th className="text-right px-6 py-4 text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Action</th>
              </tr>
            </thead>
            <tbody className="block sm:table-row-group">
              {props.records.map((record) => (
                <AttendanceRow
                  key={record.id}
                  record={record}
                  subjectName={props.sectionSubjectName(record.sectionId)}
                  onReportIssue={props.onReportIssue}
                  onRequestExcuse={props.onRequestExcuse}
                />
              ))}
              {props.filteredCount === 0 ? (
                <tr className="block sm:table-row">
                  <td colSpan={4} className="block px-6 py-16 sm:table-cell text-center text-zinc-400 dark:text-zinc-500 font-bold uppercase tracking-widest">
                    No {props.status === 'all' ? '' : `${props.status} `}attendance records
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </CardContent>
      <PaginationBar
        page={props.page + 1}
        totalPages={props.pageCount}
        totalItems={props.filteredCount}
        pageSize={props.pageSize}
        itemName="records"
        onPageChange={(next) => props.onPageChange(next - 1)}
        showNumbers
      />
    </Card>
  )
}
