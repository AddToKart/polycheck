/** Marks a result that came from a professor's own sheet, not from a scan. */
export function ImportedLabel({ importId }: { importId?: string | null }) {
  if (!importId) return null
  return (
    <span className="whitespace-nowrap border border-zinc-300 px-1.5 py-0.5 text-[10px] font-medium text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
      Imported by teacher
    </span>
  )
}
