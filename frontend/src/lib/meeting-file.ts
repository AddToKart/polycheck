/**
 * Reading a meeting attendance file in the browser. Teams saves its report as UTF-16 with a byte-order mark; Meet
 * and most tools save UTF-8. The server reads the text, so the browser only has to decode it.
 */

export const MAX_MEETING_FILE_BYTES = 3 * 1024 * 1024

export class MeetingFileReadError extends Error {}

export function decodeMeetingFile(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2))
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2))
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder('utf-8').decode(bytes.subarray(3))
  // UTF-16 without a mark still has a zero byte beside almost every letter.
  const sample = bytes.subarray(0, 400)
  let zeros = 0
  for (const byte of sample) if (byte === 0) zeros += 1
  if (sample.length > 0 && zeros / sample.length > 0.3) {
    return new TextDecoder(sample[0] === 0 ? 'utf-16be' : 'utf-16le').decode(bytes)
  }
  return new TextDecoder('utf-8').decode(bytes)
}

export async function readMeetingFile(file: File): Promise<string> {
  if (file.size > MAX_MEETING_FILE_BYTES) throw new MeetingFileReadError('The file is larger than 3 MB. Upload the attendance report itself.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    throw new MeetingFileReadError('This is an Excel file. In Google Sheets or Excel choose File → Download → CSV, then upload that.')
  }
  const text = decodeMeetingFile(bytes)
  if (!text.trim()) throw new MeetingFileReadError('The file is empty.')
  return text
}

const two = (value: number) => String(value).padStart(2, '0')

/**
 * A Teams-style attendance report filled with this class's students, for trying the upload before a real meeting:
 * most join on time, one rejoins, one leaves early, one never joins, and a guest drops in.
 */
export function sampleTeamsReport(input: {
  title: string
  date: string
  startTime: string
  endTime: string
  students: Array<{ fullName: string; email?: string | null }>
}): string {
  const [year, month, day] = input.date.split('-').map(Number)
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
  const start = minutes(input.startTime)
  const end = Math.max(minutes(input.endTime), start + 30)
  const stamp = (at: number) => {
    const hours = Math.floor(at / 60)
    const suffix = hours >= 12 ? 'PM' : 'AM'
    return `${month}/${day}/${String(year).slice(2)}, ${((hours + 11) % 12) + 1}:${two(at % 60)}:00 ${suffix}`
  }
  const span = (from: number, to: number) => `${Math.floor((to - from) / 60)}h ${(to - from) % 60}m`
  const people = input.students.slice(0, 40)
  const rows: string[] = []
  people.forEach((student, index) => {
    if (index === people.length - 1 && people.length > 2) return // never joins
    const email = student.email ?? ''
    const join = start + (index % 4)
    if (index === 1) {
      rows.push([student.fullName, stamp(join), stamp(start + 25), span(join, start + 25), email, email, 'Attendee'].join('\t'))
      rows.push([student.fullName, stamp(start + 31), stamp(end), span(start + 31, end), email, email, 'Attendee'].join('\t'))
      return
    }
    const leave = index === 2 ? start + Math.round((end - start) / 2) : end
    rows.push([student.fullName, stamp(join), stamp(leave), span(join, leave), email, email, 'Attendee'].join('\t'))
  })
  rows.push(['Guest Visitor', stamp(start + 10), stamp(start + 20), span(start + 10, start + 20), '', '', 'Attendee'].join('\t'))
  return [
    '1. Summary',
    `Meeting title\t${input.title} (sample)`,
    `Start time\t${stamp(start)}`,
    `End time\t${stamp(end)}`,
    '',
    '3. In-Meeting Activities',
    'Name\tJoin Time\tLeave Time\tDuration\tEmail\tParticipant ID (UPN)\tRole',
    ...rows,
  ].join('\n')
}
