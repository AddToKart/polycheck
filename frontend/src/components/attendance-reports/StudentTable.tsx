'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import type { AttendanceReportFilters, ReportStudentSort } from '@polycheck/shared'
import { api } from '@/lib/api-client'
import { usePagedList, useSettled } from '@/lib/hooks/use-paged-list'
import { Button } from '@/components/ui/button'
import { PaginationBar } from '@/components/ui/pagination-bar'
import {
  EmptyTable,
  RateCell,
  TableScroll,
  TableTools,
  ToolSelect,
  bodyCell,
  headCell,
  numberCell,
  numberHead,
} from './parts'

const PAGE_SIZE = 15

/** Every student with a mark in the report, weakest attendance first. */
export function StudentTable({
  filters,
  threshold,
  initialBelowOnly = false,
}: {
  filters: AttendanceReportFilters
  threshold: number
  initialBelowOnly?: boolean
}) {
  const [search, setSearch] = useState('')
  const [belowOnly, setBelowOnly] = useState(initialBelowOnly)
  const [sort, setSort] = useState<ReportStudentSort>('lowest_rate')
  const [page, setPage] = useState(1)
  const settled = useSettled(search)
  const filterKey = JSON.stringify(filters)
  useEffect(() => setBelowOnly(initialBelowOnly), [initialBelowOnly])
  useEffect(() => setPage(1), [filterKey, settled, belowOnly, sort])

  const { data, error, loading, reload } = usePagedList(
    { filters, view: { search: settled || undefined, belowOnly, sort, page, pageSize: PAGE_SIZE } },
    (query) => api.getReportStudents(query.filters, query.view),
    'The students could not load.',
    'report-students',
  )

  return (
    <div className="border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
      <TableTools searchId="search-students" search={search} onSearch={setSearch} placeholder="Search name, student number or program">
        <ToolSelect
          id="student-show"
          label="Show"
          value={belowOnly ? 'below' : ''}
          onChange={(value) => setBelowOnly(value === 'below')}
          options={[
            { value: '', label: 'All students' },
            { value: 'below', label: `Below ${threshold}%` },
          ]}
        />
        <ToolSelect
          id="student-sort"
          label="Sort by"
          value={sort}
          onChange={(value) => setSort(value as ReportStudentSort)}
          options={[
            { value: 'lowest_rate', label: 'Lowest rate first' },
            { value: 'most_absences', label: 'Most absences first' },
            { value: 'most_late', label: 'Most late marks first' },
            { value: 'name', label: 'Name' },
          ]}
        />
      </TableTools>

      {error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm text-red-700 dark:text-red-300">
          {error}
          <Button size="sm" variant="outline" onClick={reload}>Retry</Button>
        </div>
      ) : null}
      {loading ? (
        <p role="status" className="px-4 py-12 text-center text-sm text-zinc-500">Loading students…</p>
      ) : !data || data.items.length === 0 ? (
        <EmptyTable>No students match these filters.</EmptyTable>
      ) : (
        <TableScroll minWidth="58rem">
          <thead className="border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950">
            <tr>
              <th className={headCell}>Student</th>
              <th className={headCell}>Program</th>
              <th className={numberHead}>Sections</th>
              <th className={numberHead}>Present</th>
              <th className={numberHead}>Late</th>
              <th className={numberHead}>Absent</th>
              <th className={numberHead}>Incomplete</th>
              <th className={numberHead}>Excused</th>
              <th className={numberHead}>Attendance rate</th>
              <th className={headCell}>
                <span className="sr-only">Open</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {data.items.map((row) => (
              <tr key={row.studentId} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/50">
                <td className={bodyCell}>
                  <span className="block font-bold">{row.studentName}</span>
                  <span className="block text-xs text-zinc-600 dark:text-zinc-400">{row.studentNumber ?? 'No student number'}</span>
                </td>
                <td className={bodyCell}>{row.program ?? '—'}</td>
                <td className={numberCell}>{row.sections}</td>
                <td className={numberCell}>{row.present}</td>
                <td className={numberCell}>{row.late}</td>
                <td className={numberCell}>{row.absent}</td>
                <td className={numberCell}>{row.incomplete}</td>
                <td className={numberCell}>{row.excused}</td>
                <td className={numberCell}>
                  <RateCell rate={row.attendanceRate} below={row.belowRequired} />
                </td>
                <td className={bodyCell}>
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/faculty/students/${row.studentId}`} aria-label={`View ${row.studentName}`}>
                      View
                    </Link>
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </TableScroll>
      )}
      {data && data.total > data.pageSize ? (
        <PaginationBar page={data.page} totalPages={data.totalPages} totalItems={data.total} pageSize={data.pageSize} itemName="students" onPageChange={setPage} showNumbers />
      ) : null}
    </div>
  )
}
