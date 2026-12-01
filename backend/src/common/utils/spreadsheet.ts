/** One CSV cell. A value that a spreadsheet would run as a formula is written as text instead. */
export function escapeCsv(value: unknown): string {
  const text = String(value ?? '')
  const formulaSafe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return `"${formulaSafe.replaceAll('"', '""')}"`
}

/** A whole CSV file. The byte-order mark makes Excel read accented names correctly. */
export function spreadsheet(rows: ReadonlyArray<ReadonlyArray<unknown>>): Buffer {
  return Buffer.from(`﻿${rows.map((row) => row.map(escapeCsv).join(',')).join('\n')}`, 'utf8')
}
