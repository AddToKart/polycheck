'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import type { AttendanceReportFilters, ReportClassSort, ReportClassState } from '@polycheck/shared'
import { formatDisplayDate, formatTimeRange } from '@polycheck/shared/utils'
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

const STATE_LABELS: Record<ReportClassState, string> = { running: 'In progress', ended: 'Ended', not_started: 'Not started' }

/** Every class meeting in the report, with what was recorded in it. */
export function ClassMeetingsTable({ filters, threshold }: { filters: AttendanceReportFilters; threshold: number }) {
  const [search, setSearch] = useState('')
  const [state, setState] = useState<'' | ReportClassState>('')
  const [sort, setSort] = useState<ReportClassSort>('newest')
  const [page, setPage] = useState(1)
  const settled = useSettled(search)
  const filterKey = JSON.stringify(filters)
  useEffect(() => setPage(1), [filterKey, settled, state, sort])

  const { data, error, loading, reload } = usePagedList(
    { filters, view: { search: settled || undefined, state: state || undefined, sort, page, pageSize: PAGE_SIZE } },
    (query) => api.getReportClasses(query.filters, query.view),
    'The class meetings could not load.',
    'report-classes',
  )

  return (
    <div className="border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
      <TableTools searchId="search-meetings" search={search} onSearch={setSearch} placeholder="Search subject, section, professor or room">
        <ToolSelect
          id="meeting-state"
          label="Show"
          value={state}
          onChange={(value) => setState(value as '' | ReportClassState)}
          options={[
            { value: '', label: 'All meetings' },
            { value: 'running', label: 'In progress' },
            { value: 'ended', label: 'Ended' },
            { value: 'not_started', label: 'Not started' },
          ]}
        />
        <ToolSelect
          id="meeting-sort"
          label="Sort by"
          value={sort}
          onChange={(value) => setSort(value as ReportClassSort)}
          options={[
            { value: 'newest', label: 'Newest first' },
            { value: 'oldest', label: 'Oldest first' },
            { value: 'lowest_rate', label: 'Lowest rate first' },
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
        <p role="status" className="px-4 py-12 text-center text-sm text-zinc-500">Loading class meetings…</p>
      ) : !data || data.items.length === 0 ? (
        <EmptyTable>No class meetings match these filters.</EmptyTable>
      ) : (
        <TableScroll minWidth="66rem">
          <thead className="border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950">
            <tr>
              <th className={headCell}>When</th>
              <th className={headCell}>Class</th>
              <th className={headCell}>Professor</th>
              <th className={headCell}>Where</th>
              <th className={headCell}>Status</th>
              <th className={numberHead}>Present</th>
              <th className={numberHead}>Late</th>
              <th className={numberHead}>Absent</th>
              <th className={numberHead}>Attendance rate</th>
              <th className={headCell}>
                <span className="sr-only">Open</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {data.items.map((item) => (
              <tr key={item.sessionId} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/50">
                <td className={bodyCell}>
                  <span className="block whitespace-nowrap font-bold">{formatDisplayDate(item.date, { weekday: true })}</span>
                  <span className="block whitespace-nowrap text-xs text-zinc-600 dark:text-zinc-400">{formatTimeRange(item.startTime, item.endTime)}</span>
                </td>
                <td className={bodyCell}>
                  <span className="block font-bold">{item.subjectName}</span>
                  <span className="block text-xs text-zinc-600 dark:text-zinc-400">
                    {[item.subjectCode, `Section ${item.sectionName}`, item.course].filter(Boolean).join(' · ')}
                  </span>
                </td>
                <td className={bodyCell}>{item.professorName}</td>
                <td className={bodyCell}>{item.mode === 'online' ? 'Online' : (item.room ?? 'No room recorded')}</td>
                <td className={bodyCell}>
                  <span className={`whitespace-nowrap px-1.5 py-0.5 text-xs font-bold ${item.state === 'running' ? 'bg-golden text-maroon-dark' : 'text-zinc-600 dark:text-zinc-400'}`}>
                    {STATE_LABELS[item.state]}
                  </span>
                </td>
                <td className={numberCell}>{item.present}</td>
                <td className={numberCell}>{item.late}</td>
                <td className={numberCell}>{item.absent}</td>
                <td className={numberCell}>
                  <RateCell rate={item.attendanceRate} below={item.attendanceRate !== null && item.attendanceRate < threshold} />
                </td>
                <td className={bodyCell}>
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/faculty/sessions/${item.sessionId}`} aria-label={`View ${item.subjectName} on ${formatDisplayDate(item.date)}`}>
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
        <PaginationBar page={data.page} totalPages={data.totalPages} totalItems={data.total} pageSize={data.pageSize} itemName="meetings" onPageChange={setPage} showNumbers />
      ) : null}
    </div>
  )
}
