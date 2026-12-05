import { describe, expect, it } from 'vitest'
import { qrShareFileName, qrShareText } from './share-qr'

describe('qrShareText', () => {
  it('lists the subject, the steps, the PIN and the code when given', () => {
    const text = qrShareText({
      subjectName: 'Data Structures',
      sectionLabel: 'Section 4-1 · BSIT',
      online: true,
      pin: '4821',
      code: 'abc.def',
      until: '9:15 AM',
    })
    expect(text).toContain('Data Structures (Section 4-1 · BSIT)')
    expect(text).toContain('Upload QR image')
    expect(text).toContain('PIN: 4821')
    expect(text).toContain('Class code (if you cannot scan): abc.def')
    expect(text).toContain('Open until 9:15 AM.')
  })

  it('leaves out what is not set', () => {
    const text = qrShareText({ subjectName: 'Ethics', online: false })
    expect(text).not.toContain('PIN')
    expect(text).not.toContain('Class code')
  })
})

describe('qrShareFileName', () => {
  it('makes a safe file name', () => {
    expect(qrShareFileName('Data Structures & Algo')).toBe('polycheck-qr-Data-Structures-Algo.png')
    expect(qrShareFileName('***')).toBe('polycheck-qr-class.png')
  })
})
