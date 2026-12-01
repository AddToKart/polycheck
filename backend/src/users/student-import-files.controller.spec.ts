import { BadRequestException, HttpStatus } from '@nestjs/common'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { xlsx } from '../../test/attendance-import-fixtures'
import { FileReaderService } from '../attendance-import/readers/file-reader.service'
import { ROLES_KEY } from '../common/decorators/roles.decorator'
import type { AuthenticatedRequest } from '../common/types/authenticated-request'
import type { RedisService } from '../infrastructure/redis.service'
import { StudentImportFilesController } from './student-import-files.controller'

describe('StudentImportFilesController', () => {
  const request = { user: { id: 'super-1', role: 'super_admin' } } as AuthenticatedRequest
  const setup = (allowed = true) => {
    const consumeRateLimit = jest.fn().mockResolvedValue(allowed)
    return {
      controller: new StudentImportFilesController(new FileReaderService(), {
        consumeRateLimit,
      } as unknown as RedisService),
      consumeRateLimit,
    }
  }

  it('limits access to super admins and reads an actual device spreadsheet', async () => {
    expect(Reflect.getMetadata(ROLES_KEY, StudentImportFilesController)).toEqual(['super_admin'])
    const { controller, consumeRateLimit } = setup()
    const result = await controller.readFile(request, {
      buffer: Buffer.from('Registrar master list\r\nStudent No\tName\r\n2024-00001-MN-0\tSantos, Maria\r\n'),
      originalname: 'students.tsv',
    })
    expect(result.tables[0].rows).toEqual([
      ['Registrar master list'],
      ['Student No', 'Name'],
      ['2024-00001-MN-0', 'Santos, Maria'],
    ])
    expect(consumeRateLimit).toHaveBeenCalledWith('student-import:file:super-1', 30, 600)
  })

  it('allows lists beyond the attendance sheet limit and retains long names', async () => {
    const { controller } = setup()
    const name = 'A'.repeat(120)
    const buffer = Buffer.from(['ID,Name', ...Array.from({ length: 350 }, (_, i) => `${i},${name}`)].join('\n'))
    const result = await controller.readFile(request, { buffer, originalname: 'students.csv' })
    expect(result.tables[0].rows).toHaveLength(351)
    expect(result.tables[0].rows[350][1]).toBe(name)
  })

  it('reads multiple worksheets from an Excel file through the existing worker', async () => {
    const { controller } = setup()
    const rows = [
      ['Student No', 'Name'],
      ['2024-00001-MN-0', 'Santos, Maria'],
    ]
    const result = await controller.readFile(request, {
      buffer: xlsx([
        { name: 'First year', rows },
        { name: 'Second year', rows },
      ]),
      originalname: 'master-list.xlsx',
    })
    expect(result.tables.map(({ label }) => label)).toEqual(['First year', 'Second year'])
    expect(result.tables[1].rows).toEqual(rows)
  }, 15_000)

  const pdfFixture = (name: string) => ({
    buffer: readFileSync(resolve(__dirname, '../../../frontend/src/lib/import/fixtures', name)),
    originalname: name,
  })

  it('imports all pages of the same master-list PDF fixture used on the web', async () => {
    const { controller } = setup()
    const result = await controller.readFile(request, pdfFixture('master-multipage.pdf'))
    expect(result.source).toBe('pdf_text')
    expect(result.pages).toEqual([])
    expect(result.tables).toHaveLength(1)
    const [headers, ...students] = result.tables[0].rows
    expect(headers).toEqual(['No.', 'Student No.', 'Name', 'Program', 'Year Level', 'Email'])
    const ids = students.map((row) => row[1])
    expect(ids).toHaveLength(95)
    expect(new Set(ids).size).toBe(95)
    expect(ids[0]).toBe('2099-00001-MN-0')
    expect(ids[94]).toBe('2099-00095-MN-0')
  }, 15_000)

  it('preserves wrapped student names and explains image-only PDFs', async () => {
    const { controller } = setup()
    const result = await controller.readFile(request, pdfFixture('master-simple.pdf'))
    expect(result.tables[0].rows[5][2]).toBe('Maria Elena Concepcion de la Santa Cruz y Reyes')
    await expect(controller.readFile(request, pdfFixture('scanned-no-text.pdf'))).rejects.toThrow(
      /scan.*selectable text/i,
    )
  }, 15_000)

  it('rejects malformed, missing and unsupported files', async () => {
    const { controller } = setup()
    await expect(controller.readFile(request)).rejects.toBeInstanceOf(BadRequestException)
    await expect(
      controller.readFile(request, {
        buffer: Buffer.from('ID,Name\n1,"missing quote'),
        originalname: 'students.csv',
      }),
    ).rejects.toThrow('unmatched quotes')
    await expect(
      controller.readFile(request, {
        buffer: Buffer.from('%PDF-1.5'),
        originalname: 'students.csv',
      }),
    ).rejects.toThrow('Choose a CSV, TSV, Excel')
  })

  it('rejects repeated uploads when the shared limiter denies the request', async () => {
    const { controller } = setup(false)
    await expect(
      controller.readFile(request, {
        buffer: Buffer.from('ID,Name\n1,Maria'),
        originalname: 'students.csv',
      }),
    ).rejects.toMatchObject({ status: HttpStatus.TOO_MANY_REQUESTS })
  })
})
