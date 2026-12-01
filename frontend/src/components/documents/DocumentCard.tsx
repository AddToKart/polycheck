import type { ReactNode } from 'react'

interface DocumentCardProps {
  title: string
  /** What the document is for, in everyday words. */
  description: string
  icon: ReactNode
  /** What you will find inside it. */
  contains?: string[]
  /** Labelled choices that change what the buttons download. */
  options?: ReactNode
  /** Choices and download buttons. */
  children: ReactNode
}

/** One document: what it is, what is inside it, and how to get it. */
export function DocumentCard({ title, description, icon, contains, options, children }: DocumentCardProps) {
  return (
    <article className="flex min-w-0 flex-col border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex gap-3 p-4">
        <span
          aria-hidden="true"
          className="flex h-11 w-11 shrink-0 items-center justify-center bg-maroon text-golden [&_svg]:h-5 [&_svg]:w-5"
        >
          {icon}
        </span>
        <div className="min-w-0">
          <h3 className="font-heading text-base font-bold text-foreground">{title}</h3>
          <p className="mt-0.5 text-sm text-zinc-600 dark:text-zinc-400">{description}</p>
        </div>
      </div>
      {contains && contains.length > 0 ? (
        <ul className="mx-4 mb-3 space-y-1 border-t border-zinc-100 pt-3 text-xs text-zinc-600 dark:border-zinc-800 dark:text-zinc-400">
          {contains.map((item) => (
            <li key={item} className="flex gap-2">
              <span aria-hidden="true" className="mt-1.5 h-1 w-1 shrink-0 bg-maroon dark:bg-golden" />
              {item}
            </li>
          ))}
        </ul>
      ) : null}
      {options ? <div className="mt-auto grid gap-3 px-4 pb-3 sm:grid-cols-2">{options}</div> : null}
      <div className={`${options ? '' : 'mt-auto '}flex flex-wrap items-center gap-2 border-t border-zinc-200 bg-zinc-50 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-950/40`}>
        {children}
      </div>
    </article>
  )
}
