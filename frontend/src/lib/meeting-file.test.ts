import { describe, expect, it } from 'vitest'
import { decodeMeetingFile, sampleTeamsReport } from './meeting-file'

const utf16 = (text: string, bom = true) => {
  const bytes = new Uint8Array((bom ? 2 : 0) + text.length * 2)
  if (bom) bytes.set([0xff, 0xfe])
  for (let index = 0; index < text.length; index += 1) bytes[(bom ? 2 : 0) + index * 2] = text.charCodeAt(index)
  return bytes
}

describe('meeting files in the browser', () => {
  it('decodes the UTF-16 file Teams saves, with or without a mark, and plain UTF-8', () => {
    expect(decodeMeetingFile(utf16('Name\tFirst Join'))).toBe('Name\tFirst Join')
    expect(decodeMeetingFile(utf16('Name\tFirst Join', false))).toBe('Name\tFirst Join')
    expect(decodeMeetingFile(new TextEncoder().encode('First name,Last name'))).toBe('First name,Last name')
  })

  it('makes a sample report from the class list: one rejoin, one never joins, a guest', () => {
    const text = sampleTeamsReport({
      title: 'FILI 012',
      date: '2026-12-04',
      startTime: '09:00',
      endTime: '10:30',
      students: [{ fullName: 'Ana Reyes' }, { fullName: 'Ben Santos' }, { fullName: 'Carla Cruz' }, { fullName: 'Dan Lim' }],
    })
    expect(text).toContain('3. In-Meeting Activities')
    expect(text.split('\n').filter((line) => line.startsWith('Ben Santos'))).toHaveLength(2)
    expect(text).not.toContain('Dan Lim')
    expect(text).toContain('Guest Visitor\t12/4/26, 9:10:00 AM')
  })
})
