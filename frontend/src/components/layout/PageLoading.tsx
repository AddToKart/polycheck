import { FiguresSkeleton, FinderMark, RowsSkeleton } from '@/components/visual/visual'

/**
 * The shape of a page that is on its way: the maroon banner, the figures and the rows. It stands
 * in wherever a screen would otherwise be blank.
 */
export function PageLoading() {
  return (
    <main className="min-w-0 flex-1">
      <div role="status" data-tour-loading className="page-shell page-shell-still">
        <span className="sr-only">Loading</span>
        <div aria-hidden="true" className="masthead mb-5 flex items-center gap-4 border-b-[3px] border-golden px-4 py-4 sm:px-6 sm:py-6">
          <FinderMark className="-right-16 -top-24 -z-10 h-72 w-72 max-sm:-right-24 max-sm:opacity-70" />
          <span className="block h-14 w-14 shrink-0 border border-golden/40 bg-black/20 max-sm:hidden" />
          <span className="min-w-0 flex-1 space-y-3">
            <span className="block h-7 w-56 max-w-full bg-white/15" />
            <span className="block h-3.5 w-80 max-w-full bg-white/10" />
          </span>
        </div>
        <div aria-hidden="true" className="space-y-4">
          <FiguresSkeleton />
          <RowsSkeleton rows={5} />
        </div>
      </div>
    </main>
  )
}
