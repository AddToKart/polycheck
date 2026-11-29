import { BadRequestException } from '@nestjs/common'
import { detectFileKind, FileReaderService } from './file-reader.service'
import { scannedPdf, textPdf, xlsx } from '../../../test/attendance-import-fixtures'

const HEADER = ['Student No.', 'Name', '8/3', '8/10', '8/17', '8/24']
const ROWS = [
  HEADER,
  ['2024-00001-MN-0', 'Reyes, Ana M.', 'P', '', 'L', 'A'],
  ['2024-00002-MN-0', 'Santos, Ben', '', 'P', 'P', ''],
  ['2024-00003-MN-0', 'Cruz, Carla D.', 'A', 'A', '', 'E'],
]

// These start a real worker thread, which loads the PDF and Excel libraries from disk.
jest.setTimeout(60_000)

describe('FileReaderService', () => {
  const reader = new FileReaderService()

  it('reads every sheet of a workbook and keeps blank cells in place', async () => {
    const file = xlsx([
      { name: 'BSIT 3-1', rows: ROWS },
      {
        name: 'Notes',
        rows: [
          ['', ''],
          ['', 'kept position'],
        ],
      },
    ])

    const result = await reader.read(file, 'record.xlsx')

    expect(result.source).toBe('excel')
    expect(result.fileSha256).toMatch(/^[0-9a-f]{64}$/)
    expect(result.tables.map((table) => table.label)).toEqual(['BSIT 3-1', 'Notes'])
    expect(result.tables[0].rows).toEqual(ROWS)
    expect(result.tables[1].rows[1]).toEqual(['', 'kept position'])
  })

  it('names a sheet that is too large instead of cutting it short', async () => {
    const huge = Array.from({ length: 400 }, (_, index) => [`row ${index}`, 'P'])
    const result = await reader.read(
      xlsx([
        { name: 'Huge', rows: huge },
        { name: 'Fine', rows: ROWS },
      ]),
      'record.xlsx',
    )

    expect(result.tables.map((table) => table.label)).toEqual(['Fine'])
    expect(result.warnings.join(' ')).toContain('"Huge" was left out')
  })

  it('keeps each mark under its own date in a text PDF, including blanks', async () => {
    const result = await reader.read(await textPdf([ROWS]), 'record.pdf')

    expect(result.source).toBe('pdf_text')
    expect(result.tables).toHaveLength(1)
    expect(result.tables[0].rows).toEqual(ROWS)
    expect(result.pages).toHaveLength(1)
    expect(result.pages[0].dataUrl.startsWith('data:image/jpeg;base64,')).toBe(true)
    expect(Math.max(result.pages[0].width, result.pages[0].height)).toBe(2200)
  })

  it('carries the headings to a second page that does not repeat them', async () => {
    const second = [['2024-00004-MN-0', 'Dizon, Dan', 'P', '', '', 'P']]
    const result = await reader.read(await textPdf([ROWS, second]), 'record.pdf')

    expect(result.tables).toHaveLength(2)
    expect(result.tables[1].rows).toEqual([HEADER, ...second])
  })

  it('reports a scanned PDF as pictures with no table', async () => {
    const result = await reader.read(await scannedPdf(), 'scan.pdf')

    expect(result.source).toBe('scan')
    expect(result.tables).toEqual([])
    expect(result.pages).toHaveLength(1)
    expect(result.warnings.join(' ')).toContain('scan')
  })

  it('explains a password-protected PDF', async () => {
    const locked = await textPdf([ROWS], { userPassword: 'secret' })
    await expect(reader.read(locked, 'locked.pdf')).rejects.toThrow(/password/i)
  })

  it('refuses a damaged workbook without crashing', async () => {
    const damaged = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('not a zip')])
    await expect(reader.read(damaged, 'broken.xlsx')).rejects.toBeInstanceOf(BadRequestException)
  })

  it('reads a CSV and keeps empty rows so row positions hold', async () => {
    const result = await reader.read(
      Buffer.from('﻿Title,,\n,,\nStudent No.,Name,8/3\n2024-00001-MN-0,"Reyes, Ana",P\n'),
      'record.csv',
    )

    expect(result.source).toBe('csv')
    expect(result.tables[0].rows[2]).toEqual(['Student No.', 'Name', '8/3'])
    expect(result.tables[0].rows[3]).toEqual(['2024-00001-MN-0', 'Reyes, Ana', 'P'])
  })

  it.each([
    [Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0]), 'old.xls', /\.xlsx/],
    [Buffer.from([0xff, 0xd8, 0xff, 0xe0]), 'photo.jpg', /Add photo/],
    [Buffer.from([0x89, 0x50, 0x4e, 0x47]), 'sheet.pdf', /Add photo/],
    [Buffer.from('MZ\u0000\u0000binary'), 'tool.csv', /Excel/],
    [Buffer.from('plain words'), 'notes.docx', /Excel/],
  ])('judges a file by its contents: %#', (bytes, name, message) => {
    expect(() => detectFileKind(bytes, name)).toThrow(message)
  })

  it('refuses a file over the size limit before reading it', async () => {
    await expect(reader.read(Buffer.alloc(8 * 1024 * 1024 + 1), 'big.csv')).rejects.toThrow(/8 MB/)
  })
})
