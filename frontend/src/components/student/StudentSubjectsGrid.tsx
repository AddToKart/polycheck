import Link from 'next/link'
import type { Section } from '@polycheck/shared'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { formatTimeRange } from '@polycheck/shared/utils'
import { BookOpen } from 'lucide-react'
import { EmptyState, FinderMark, Monogram } from '@/components/visual/visual'

interface StudentSubjectsGridProps {
  sections: Section[]
  subjectMap: Map<string, { name: string; code: string }>
}

export function StudentSubjectsGrid({ sections, subjectMap }: StudentSubjectsGridProps) {
  return (
    <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
      {sections.map((section) => {
        const subject = subjectMap.get(section.subjectId)
        return (
          <Link key={section.id} href={`/student/subjects/${section.id}`} className="block group">
            <Card className="lift-card flex h-full cursor-pointer flex-col overflow-hidden rounded-none border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
              <div className="masthead flex flex-wrap items-end justify-between gap-2 border-b-[3px] border-golden px-5 pb-3 pt-5 text-white">
                <FinderMark className="-right-8 -top-12 -z-10 h-32 w-32" />
                <span className="font-heading text-2xl font-bold text-golden">{subject?.code}</span>
                <span className="border border-white/30 bg-black/25 px-2 py-0.5 text-xs font-bold uppercase tracking-wider">Sec {section.section}</span>
              </div>
              <CardHeader className="px-5 pb-3 pt-4">
                <CardTitle className="line-clamp-2 font-heading text-xl font-bold leading-tight text-foreground transition-colors group-hover:text-maroon dark:group-hover:text-golden">{subject?.name}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col px-5 pb-5">
                <div className="mb-3 flex items-center gap-3">
                  <Monogram name={section.teacherName ?? 'Professor'} size="sm" />
                  <span className="min-w-0 text-sm"><span className="block text-xs text-zinc-500">Instructor</span><span className="block break-words font-semibold text-foreground">{section.teacherName}</span></span>
                </div>
                <dl className="mt-auto space-y-2 text-xs">
                  <div className="flex justify-between gap-3 border-t border-zinc-200 pt-2 dark:border-zinc-800"><dt className="text-zinc-500">Room</dt><dd className="text-right font-semibold text-foreground">{section.room}</dd></div>
                  <div className="flex justify-between gap-3 border-t border-zinc-200 pt-2 dark:border-zinc-800"><dt className="text-zinc-500">Schedule</dt><dd className="text-right font-semibold text-foreground">{section.schedule.map((slot) => `${slot.day} ${formatTimeRange(slot.startTime, slot.endTime)}`).join(', ')}</dd></div>
                </dl>
              </CardContent>
            </Card>
          </Link>
        )
      })}
      {sections.length === 0 ? (
        <EmptyState
          icon={<BookOpen />}
          title="No enrollments yet"
          message="Contact your instructor for the subject enrollment code."
          className="col-span-full border border-dashed border-zinc-300 bg-white dark:border-zinc-700 dark:bg-zinc-900"
        />
      ) : null}
    </div>
  )
}
