import Link from 'next/link'
import { CalendarCheck } from 'lucide-react'
import { SCHEDULES_MANAGED_MESSAGE } from '@polycheck/shared'
import { Button } from '@/components/ui/button'

/** Shown to professors where they would add or change a class while the office manages them. */
export function ManagedByOffice({ back = { href: '/faculty/subjects', label: 'See my classes' } }: { back?: { href: string; label: string } }) {
  return (
    <div className="border border-zinc-300 bg-white px-6 py-10 text-center dark:border-zinc-700 dark:bg-zinc-900">
      <CalendarCheck className="mx-auto h-8 w-8 text-maroon dark:text-golden" aria-hidden="true" />
      <p className="mt-3 font-heading text-lg font-bold text-foreground">Class schedules come from your administrator</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-zinc-600 dark:text-zinc-400">{SCHEDULES_MANAGED_MESSAGE}</p>
      <Button asChild variant="outline" className="mt-4">
        <Link href={back.href}>{back.label}</Link>
      </Button>
    </div>
  )
}
