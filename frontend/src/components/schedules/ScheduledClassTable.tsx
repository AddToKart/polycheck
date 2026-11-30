'use client'

import { useEffect, useState } from 'react'
import { AlertTriangle, Pencil, Trash2 } from 'lucide-react'
import type { ScheduledClass } from '@polycheck/shared'
import { formatTimeRange } from '@polycheck/shared/utils'
import { Button } from '@/components/ui/button'
import { PaginationBar } from '@/components/ui/pagination-bar'
import { RowMenu } from '@/components/list/RowMenu'
import { TableScroll, bodyCell, headCell, numberCell, numberHead } from '@/components/attendance-reports/parts'

const PAGE_SIZE = 10

/** The classes as a list, a page at a time, with the edit actions. */
export function ScheduledClassTable({
  classes,
  clashing,
  canEdit,
  showTerm,
  onEdit,
  onRemove,
}: {
  classes: ScheduledClass[]
  /** Sections whose times overlap another of the professor's classes. */
  clashing: Set<string>
  canEdit: boolean
  showTerm: boolean
  onEdit: (item: ScheduledClass) => void
  onRemove: (item: ScheduledClass) => void
}) {
  const [page, setPage] = useState(1)
  useEffect(() => setPage(1), [classes.length])
  const totalPages = Math.max(1, Math.ceil(classes.length / PAGE_SIZE))
  const current = Math.min(page, totalPages)
  const shown = classes.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)

  return (
    <div className="border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
      <TableScroll minWidth="46rem">
        <thead className="border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950">
          <tr>
            <th className={headCell}>Subject</th>
            <th className={headCell}>Course and section</th>
            <th className={headCell}>Meets</th>
            <th className={numberHead}>Students</th>
            {canEdit ? (
              <th className={headCell}>
                <span className="sr-only">Actions</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {shown.map((item) => (
            <tr key={item.sectionId} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/50">
              <td className={bodyCell}>
                <span className="block font-bold">{item.subjectCode}</span>
                <span className="block text-xs text-zinc-600 dark:text-zinc-400">{item.subjectName}</span>
              </td>
              <td className={bodyCell}>
                {item.course} {item.section}
                {showTerm ? <span className="block text-xs text-zinc-500">{item.semester}</span> : null}
              </td>
              <td className={bodyCell}>
                {item.meetings.length === 0 ? 'No meeting times' : null}
                {item.meetings.map((meeting) => (
                  <span key={`${meeting.day}-${meeting.startTime}`} className="block">
                    {meeting.day} {formatTimeRange(meeting.startTime, meeting.endTime)}
                    {meeting.room ? ` · ${meeting.room}` : ''}
                  </span>
                ))}
                {clashing.has(item.sectionId) ? (
                  <span className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> Time overlaps another class
                  </span>
                ) : null}
              </td>
              <td className={numberCell}>{item.studentCount}</td>
              {canEdit ? (
                <td className={bodyCell}>
                  <div className="flex justify-end gap-2">
                    <Button variant="outline" size="sm" onClick={() => onEdit(item)}>
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </Button>
                    <RowMenu
                      label={`More actions for ${item.subjectCode} ${item.course} ${item.section}`}
                      actions={[
                        {
                          label: 'Remove class',
                          icon: <Trash2 />,
                          destructive: true,
                          disabled: item.hasHistory,
                          title: item.hasHistory ? 'A class with meetings or attendance on record is kept' : undefined,
                          onSelect: () => onRemove(item),
                        },
                      ]}
                    />
                  </div>
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </TableScroll>
      {classes.length > PAGE_SIZE ? (
        <PaginationBar page={current} totalPages={totalPages} totalItems={classes.length} pageSize={PAGE_SIZE} itemName="classes" onPageChange={setPage} showNumbers />
      ) : null}
    </div>
  )
}
