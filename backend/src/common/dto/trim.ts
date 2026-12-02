import { Transform } from 'class-transformer'

/**
 * Trims a text field before it is validated, so "   " is the empty text it looks like and cannot satisfy a
 * minimum length. Anything that is not text is left for the validators to refuse.
 */
export const Trim = () =>
  Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
