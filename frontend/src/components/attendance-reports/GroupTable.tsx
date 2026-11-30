'use client'

import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import type { ReportGroupRow } from '@polycheck/shared'
import { formatCampusDate } from '@polycheck/shared'
import { Button } from '@/components/ui/button'
import { PaginationBar } from '@/components/ui/pagination-bar'
import {
  EmptyTable,
  RateCell,
  TableScroll,
  TableTools,
  ToolSelect,
  bodyCell,
  downloadTable,
  headCell,
  numberCell,
  numberHead,
} from './parts'

const PAGE_SIZE = 15

export type GroupShow = '' | 'below' | 'no_class'
type GroupSort = 'name' | 'lowest_rate' | 'most_absences' | 'fewest_classes'

const SORTS: Array<{ value: GroupSort; label: string }> = [
  { value: 'lowest_rate', label: 'Lowest rate first' },
  { value: 'most_absences', label: 'Most absences first' },
  { value: 'fewest_classes', label: 'Fewest classes first' },
  { value: 'name', label: 'Name' },
]

export function sortGroups(rows: ReportGroupRow[], sort: GroupSort) {
  const byName = (left: ReportGroupRow, right: ReportGroupRow) =>
    left.label.localeCompare(right.label, undefined, { numeric: true })
  return [...rows].sort((left, right) => {
    if (sort === 'lowest_rate') return (left.attendanceRate ?? 101) - (right.attendanceRate ?? 101) || byName(left, right)
    if (sort === 'most_absences') return right.absent - left.absent || byName(left, right)
    if (sort === 'fewest_classes') return left.classesHeld - right.classesHeld || byName(left, right)
    return byName(left, right)
  })
}

/** One line per section, professor, course or subject. */
export function GroupTable({
  rows,
  noun,
  plural,
  showStudents,
  initialShow = '',
  onOpen,
}: {
  rows: ReportGroupRow[]
  noun: string
  plural: string
  showStudents?: boolean
  initialShow?: GroupShow
  /** Narrows the whole report to one line and shows its class meetings. */
  onOpen: (row: ReportGroupRow) => void
}) {
  const [search, setSearch] = useState('')
  const [show, setShow] = useState<GroupShow>(initialShow)
  const [sort, setSort] = useState<GroupSort>('lowest_rate')
  const [page, setPage] = useState(1)
  useEffect(() => setShow(initialShow), [initialShow])
  useEffect(() => setPage(1), [search, show, sort, rows])

  const wanted = search.trim().toLowerCase()
  const matching = sortGroups(
    rows.filter(
      (row) =>
        (!wanted || `${row.label} ${row.detail ?? ''}`.toLowerCase().includes(wanted)) &&
        (show !== 'below' || row.belowRequired) &&
        (show !== 'no_class' || row.classesHeld === 0),
    ),
    sort,
  )
  const totalPages = Math.max(1, Math.ceil(matching.length / PAGE_SIZE))
  const current = Math.min(page, totalPages)
  const shown = matching.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)
  const title = noun.charAt(0).toUpperCase() + noun.slice(1)

  const download = () =>
    downloadTable(`attendance-by-${noun}-${formatCampusDate()}.csv`, [
      [title, 'Details', 'Sections', 'Classes held', 'Present', 'Late', 'Absent', 'Incomplete', 'Excused', 'Pending', 'Disputed', 'Attendance rate %'],
      ...matching.map((row) => [
        row.label,
        row.detail ?? '',
        row.sections,
        row.classesHeld,
        row.present,
        row.late,
        row.absent,
        row.incomplete,
        row.excused,
        row.pending,
        row.disputed,
        row.attendanceRate ?? '',
      ]),
    ])

  return (
    <div className="border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
      <TableTools searchId={`search-${noun}`} search={search} onSearch={setSearch} placeholder={`Search ${plural}`}>
        <ToolSelect
          id={`show-${noun}`}
          label="Show"
          value={show}
          onChange={(value) => setShow(value as GroupShow)}
          options={[
            { value: '', label: `All ${plural}` },
            { value: 'below', label: 'Below the required rate' },
            { value: 'no_class', label: 'No class held' },
          ]}
        />
        <ToolSelect id={`sort-${noun}`} label="Sort by" value={sort} onChange={(value) => setSort(value as GroupSort)} options={SORTS} />
        <Button type="button" variant="outline" size="sm" onClick={download} disabled={matching.length === 0} className="h-9">
          <Download /> Download this table
        </Button>
      </TableTools>

      {matching.length === 0 ? (
        <EmptyTable>No {plural} match these filters.</EmptyTable>
      ) : (
        <TableScroll minWidth="62rem">
          <thead className="border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950">
            <tr>
              <th className={headCell}>{title}</th>
              {showStudents ? <th className={numberHead}>Students</th> : <th className={numberHead}>Sections</th>}
              <th className={numberHead}>Classes held</th>
              <th className={numberHead}>Present</th>
              <th className={numberHead}>Late</th>
              <th className={numberHead}>Absent</th>
              <th className={numberHead}>Incomplete</th>
              <th className={numberHead}>Excused</th>
              <th className={numberHead} title="Pending and disputed marks">Waiting</th>
              <th className={numberHead}>Attendance rate</th>
              <th className={headCell}>
                <span className="sr-only">Open</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {shown.map((row) => (
              <tr key={row.key || row.label} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/50">
                <td className={bodyCell}>
                  <span className="block font-bold">{row.label}</span>
                  {row.detail ? <span className="block text-xs text-zinc-600 dark:text-zinc-400">{row.detail}</span> : null}
                </td>
                <td className={numberCell}>{showStudents ? (row.students ?? 0) : row.sections}</td>
                <td className={numberCell}>
                  {row.classesHeld === 0 ? <span className="bg-golden px-1.5 text-xs font-bold text-maroon-dark">None</span> : row.classesHeld}
                </td>
                <td className={numberCell}>{row.present}</td>
                <td className={numberCell}>{row.late}</td>
                <td className={numberCell}>{row.absent}</td>
                <td className={numberCell}>{row.incomplete}</td>
                <td className={numberCell}>{row.excused}</td>
                <td className={numberCell}>{row.pending + row.disputed}</td>
                <td className={numberCell}>
                  <RateCell rate={row.attendanceRate} below={row.belowRequired} />
                </td>
                <td className={bodyCell}>
                  {row.key ? (
                    <Button type="button" variant="outline" size="sm" onClick={() => onOpen(row)} aria-label={`View classes of ${row.label}`}>
                      Classes
                    </Button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </TableScroll>
      )}
      {matching.length > PAGE_SIZE ? (
        <PaginationBar page={current} totalPages={totalPages} totalItems={matching.length} pageSize={PAGE_SIZE} itemName={plural} onPageChange={setPage} showNumbers />
      ) : null}
    </div>
  )
}
