import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

// The import dialog's first render is heavy; keep the suite stable on a busy 2-core machine.
vi.setConfig({ testTimeout: 20_000 })

const apiMock = vi.hoisted(() => ({
  importStudents: vi.fn(),
  getActivationStatus: vi.fn(),
  previewEnrollImport: vi.fn(),
  getImportMappingProfile: vi.fn(),
  saveImportMappingProfile: vi.fn(),
}))

vi.mock('@/lib/api-client', () => ({ api: apiMock }))
vi.mock('@/lib/notifications', () => ({ useNotifications: () => ({ addNotification: vi.fn() }) }))

import { BulkImportDialog, importIdempotencyKey } from './BulkImportDialog'
import { buildXlsx, xlsxFile } from '@/lib/import/xlsx-fixture'

const CSV = [
  'Student Number,Full Name,Email,Program,Year Level',
  '2024-00001-MN-0,Alpha Student,alpha@example.com,BSIT,1',
  '2024-00002-MN-0,Beta Student,,BSIT,1',
].join('\n')

const CHECKSUM = 'abcdef0123456789'

const validateResult = (extra: Record<string, unknown> = {}) => ({
  mode: 'validate',
  conflictMode: 'skip_existing',
  rowChecksum: CHECKSUM,
  summary: { total: 2, valid: 2, new: 2, update: 0, skip: 0, invalid: 0 },
  issues: [],
  hasMoreIssues: false,
  ...extra,
})

function setup() {
  render(<BulkImportDialog open onOpenChange={() => undefined} mode="students" />)
}

async function uploadAndValidate() {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement
  const file = new File([CSV], 'master-list.csv', { type: 'text/csv' })
  fireEvent.change(input, { target: { files: [file] } })
  fireEvent.click(await screen.findByRole('button', { name: 'Validate rows' }))
  await screen.findByText('Existing students')
}

beforeEach(() => {
  vi.clearAllMocks()
  apiMock.getActivationStatus.mockResolvedValue({ enabled: true, configured: true, driver: 'resend' })
  apiMock.importStudents.mockImplementation(async (request: { mode: string; deliveryMode?: string }) => {
    if (request.mode === 'validate') return validateResult()
    return {
      ...validateResult({ mode: 'execute' }),
      ...(request.deliveryMode === 'activation_email'
        ? { activation: { queued: 1, fallbackTemporary: 1 } }
        : {}),
      credentials: [{ rowNumber: 3, studentId: '2024-00002-MN-0', tempPassword: 'PCK-TEMP0001-xy!' }],
    }
  })
})

afterEach(cleanup)

describe('BulkImportDialog email delivery', () => {
  it('keeps temporary passwords as the default and never sends a delivery mode', async () => {
    setup()
    await uploadAndValidate()

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Import now' }))

    await screen.findByText('Import finished')
    for (const [request] of apiMock.importStudents.mock.calls) {
      expect(request).not.toHaveProperty('deliveryMode')
    }
    expect(screen.queryByText(/activation email/i)).not.toBeInTheDocument()
    expect(screen.getByText('PCK-TEMP0001-xy!')).toBeInTheDocument()
  })

  it('allows emailing only when it is enabled and configured, and otherwise says how to get it', async () => {
    for (const [status, reason] of [
      [{ enabled: false, configured: true, driver: 'resend' }, /switched off.*Institution Settings/],
      [{ enabled: true, configured: false, driver: 'disabled' }, /not set up on the server/],
    ] as const) {
      cleanup()
      apiMock.getActivationStatus.mockResolvedValue(status)
      setup()
      await uploadAndValidate()
      expect(await screen.findByText(reason)).toBeInTheDocument()
      expect(screen.getByLabelText(/Email an activation link/)).toBeDisabled()
    }
    cleanup()
    apiMock.getActivationStatus.mockRejectedValue(new Error('forbidden'))
    setup()
    await uploadAndValidate()
    expect(screen.queryByText('How new students get access')).not.toBeInTheDocument()
  })

  it('requires re-validation after switching to email delivery, then executes with the validated mode', async () => {
    setup()
    await uploadAndValidate()

    fireEvent.click(await screen.findByLabelText(/Email an activation link/))
    expect(screen.getByText(/Re-validate to apply the new delivery method/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Re-validate' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled())
    expect(apiMock.importStudents).toHaveBeenLastCalledWith(
      expect.objectContaining({ mode: 'validate', deliveryMode: 'activation_email' }),
    )

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByText(/single-use activation link/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Import now' }))

    await screen.findByText('Import finished')
    expect(apiMock.importStudents).toHaveBeenLastCalledWith(
      expect.objectContaining({ mode: 'execute', deliveryMode: 'activation_email', rowChecksum: CHECKSUM }),
    )
    // The report explains queued emails and the temp-password fallback.
    expect(screen.getByRole('status')).toHaveTextContent('1 activation email queued')
    expect(screen.getByRole('status')).toHaveTextContent('1 student without an email got a temporary password')
    expect(screen.getByText('PCK-TEMP0001-xy!')).toBeInTheDocument()
  })
})

describe('BulkImportDialog one-time request keys', () => {
  const requests = () => apiMock.importStudents.mock.calls.map(([request]) => request)

  // "Check rows" used to send the same key every time, so re-validating with another choice was
  // refused with "Idempotency-Key was already used with a different request payload".
  it('sends no key when checking rows, however often the choices change', async () => {
    setup()
    await uploadAndValidate()
    fireEvent.click(await screen.findByLabelText(/Email an activation link/))
    fireEvent.click(screen.getByRole('button', { name: 'Re-validate' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled())

    expect(requests()).toHaveLength(2)
    for (const request of requests()) expect(request).not.toHaveProperty('idempotencyKey')
  })

  it('ties the import key to its content, so a retry of the same request reuses it', () => {
    const content = { rows: [1], deliveryMode: 'activation_email' }
    const key = importIdempotencyKey('run-12345678', 0, content)
    expect(importIdempotencyKey('run-12345678', 0, { ...content })).toBe(key)
    expect(importIdempotencyKey('run-12345678', 0, { rows: [1] })).not.toBe(key)
    expect(importIdempotencyKey('run-12345678', 1, content)).not.toBe(key)
    expect(key).toMatch(/^[A-Za-z0-9._:-]{8,128}$/)
  })

  it('keeps the earlier results on screen when a re-check fails', async () => {
    setup()
    await uploadAndValidate()
    apiMock.importStudents.mockRejectedValueOnce(new Error('The server is busy.'))
    fireEvent.click(await screen.findByLabelText(/Email an activation link/))
    fireEvent.click(screen.getByRole('button', { name: 'Re-validate' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('The server is busy.')
    // It used to fall back to zero new accounts beside "No issues found".
    expect(screen.getByText('New accounts').parentElement).toHaveTextContent('2')
  })
})

describe('BulkImportDialog Excel upload', () => {
  const HEADER = ['Student No.', 'Name', 'Email', 'Program', 'Year Level']
  const upload = (file: File) => {
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [file] } })
  }

  beforeEach(() => {
    window.localStorage.clear()
  })

  it('reads an .xlsx workbook, skips the title block and maps the columns automatically', async () => {
    setup()
    upload(
      xlsxFile(
        buildXlsx([
          {
            name: 'BSIT 1-1',
            rows: [
              ['Example University - Main Campus'],
              ['Master List'],
              [],
              HEADER,
              ['2024-00001-MN-0', 'Alpha Student', 'alpha@example.com', 'BSIT', 1],
              ['2024-00002-MN-0', 'Beta Student', null, 'BSIT', 1],
            ],
          },
        ]),
      ),
    )

    expect(await screen.findByLabelText(/Student number/)).toHaveValue('0')
    expect(screen.getByLabelText(/Full name/)).toHaveValue('1')
    expect(screen.queryByLabelText('Sheet')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Validate rows' }))
    await screen.findByText('Existing students')
    expect(apiMock.importStudents).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'validate',
        rows: [
          expect.objectContaining({ studentId: '2024-00001-MN-0', fullName: 'Alpha Student', email: 'alpha@example.com' }),
          expect.objectContaining({ studentId: '2024-00002-MN-0', fullName: 'Beta Student' }),
        ],
      }),
    )
  })

  it('lets the admin choose a sheet when the workbook has several', async () => {
    setup()
    upload(
      xlsxFile(
        buildXlsx([
          { name: 'Cover', rows: [] },
          { name: 'BSIT 1-1', rows: [HEADER, ['2024-00001-MN-0', 'Alpha Student', 'a@example.com', 'BSIT', 1]] },
          {
            name: 'BSHM 1-1',
            rows: [
              HEADER,
              ['2024-00007-MN-0', 'Gamma Student', 'g@example.com', 'BSHM', 2],
              ['2024-00008-MN-0', 'Delta Student', 'd@example.com', 'BSHM', 2],
            ],
          },
        ]),
      ),
    )

    const picker = (await screen.findByLabelText('Sheet')) as HTMLSelectElement
    expect(Array.from(picker.options).map((option) => option.textContent)).toEqual([
      'BSIT 1-1 (1 rows)',
      'BSHM 1-1 (2 rows)',
    ])
    fireEvent.change(picker, { target: { value: 'BSHM 1-1' } })
    await waitFor(() => expect((screen.getByLabelText('Sheet') as HTMLSelectElement).value).toBe('BSHM 1-1'))

    fireEvent.click(screen.getByRole('button', { name: 'Validate rows' }))
    await screen.findByText('Existing students')
    expect(apiMock.importStudents).toHaveBeenCalledWith(
      expect.objectContaining({
        rows: [
          expect.objectContaining({ studentId: '2024-00007-MN-0' }),
          expect.objectContaining({ studentId: '2024-00008-MN-0' }),
        ],
      }),
    )
  })

  it('explains legacy .xls, fake .xlsx and fake PDF uploads instead of failing silently', async () => {
    setup()
    upload(new File([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0])], 'old.xls'))
    expect(await screen.findByText(/old \.xls file/i)).toBeInTheDocument()

    upload(new File(['Student No.,Name'], 'renamed.xlsx'))
    expect(await screen.findByText(/not a valid Excel/i)).toBeInTheDocument()

    upload(new File(['Student No.,Name'], 'master.pdf', { type: 'application/pdf' }))
    expect(await screen.findByText(/not a valid PDF/i)).toBeInTheDocument()
  })

  it('remembers a confirmed layout and maps it automatically next time', async () => {
    setup()
    const reordered = ['Name', 'Student No.', 'Email', 'Program', 'Year Level']
    upload(xlsxFile(buildXlsx([{ name: 'S', rows: [reordered, ['Alpha Student', '2024-00001-MN-0', 'a@example.com', 'BSIT', 1]] }])))
    fireEvent.change(await screen.findByLabelText(/Full name/), { target: { value: '0' } })
    fireEvent.click(screen.getByRole('button', { name: 'Validate rows' }))
    await screen.findByText('Existing students')
    cleanup()

    setup()
    upload(xlsxFile(buildXlsx([{ name: 'S', rows: [reordered, ['Beta Student', '2024-00002-MN-0', 'b@example.com', 'BSIT', 1]] }])))
    expect(await screen.findByLabelText(/Student number/)).toHaveValue('1')
    expect(screen.getByLabelText(/Full name/)).toHaveValue('0')
  })
})

describe('BulkImportDialog roster enrollment hand-off', () => {
  it('tells a teacher how many students still need accounts and who creates them', async () => {
    const issue = (rowNumber: number) => ({
      rowNumber,
      column: 'studentId',
      code: 'STUDENT_NOT_FOUND',
      message: 'No PolyCheck account exists for this student number yet.',
    })
    apiMock.previewEnrollImport.mockResolvedValue({
      mode: 'validate',
      rowChecksum: CHECKSUM,
      summary: { total: 2, valid: 0, enrollable: 0, alreadyEnrolled: 0, notFound: 2, invalid: 2 },
      issues: [issue(2), issue(3)],
      hasMoreIssues: false,
    })
    render(<BulkImportDialog open onOpenChange={() => undefined} mode="enrollments" sectionId="sec-1" />)
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File([CSV], 'roster.csv', { type: 'text/csv' })] } })
    fireEvent.click(await screen.findByRole('button', { name: 'Validate rows' }))

    const notice = await screen.findByRole('status')
    expect(notice).toHaveTextContent('2 students have no PolyCheck account yet')
    expect(notice).toHaveTextContent(/ask your administrator/i)
    expect(notice).toHaveTextContent(/already enrolled are skipped/i)
  })

  it('shows nothing extra when every student already has an account', async () => {
    apiMock.previewEnrollImport.mockResolvedValue({
      mode: 'validate',
      rowChecksum: CHECKSUM,
      summary: { total: 2, valid: 2, enrollable: 2, alreadyEnrolled: 0, notFound: 0, invalid: 0 },
      issues: [],
      hasMoreIssues: false,
    })
    render(<BulkImportDialog open onOpenChange={() => undefined} mode="enrollments" sectionId="sec-1" />)
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File([CSV], 'roster.csv', { type: 'text/csv' })] } })
    fireEvent.click(await screen.findByRole('button', { name: 'Validate rows' }))
    await waitFor(() => expect(apiMock.previewEnrollImport).toHaveBeenCalled())
    expect(screen.queryByText(/have no PolyCheck account yet/)).not.toBeInTheDocument()
  })
})

describe('BulkImportDialog column matching', () => {
  const upload = (csv: string) => {
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File([csv], 'class-list.csv', { type: 'text/csv' })] } })
  }
  const NO_NUMBERS = [
    'Name,Email Address,Mobile,Delivery',
    '"Dela Cruz, Juan",juan@example.com,09171234567,Online',
  ].join(String.fromCharCode(10))

  beforeEach(() => {
    window.localStorage.clear()
    apiMock.getImportMappingProfile.mockResolvedValue({ mapping: null })
  })

  it('says which column is missing when a master list has no student numbers', async () => {
    setup()
    upload(NO_NUMBERS)

    expect(await screen.findByRole('note')).toHaveTextContent(/Student number.*add a "Student Number" column/)
    fireEvent.click(screen.getByRole('button', { name: 'Validate rows' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Student number')
    expect(apiMock.importStudents).not.toHaveBeenCalled()
  })

  it('moves a column instead of letting it fill two fields', async () => {
    setup()
    upload(NO_NUMBERS)
    const studentNumber = await screen.findByLabelText(/Student number/)

    fireEvent.change(studentNumber, { target: { value: '0' } })

    expect(studentNumber).toHaveValue('0')
    expect(screen.getByLabelText(/Full name/)).toHaveValue('')
  })

  it('lets a teacher import a class list that only has school emails', async () => {
    apiMock.previewEnrollImport.mockResolvedValue({
      mode: 'validate',
      rowChecksum: CHECKSUM,
      summary: { total: 1, valid: 1, enrollable: 1, skip: 0, invalid: 0 },
      issues: [],
      hasMoreIssues: false,
    })
    render(<BulkImportDialog open onOpenChange={() => undefined} mode="enrollments" sectionId="sec-1" />)
    upload(NO_NUMBERS)
    fireEvent.click(await screen.findByRole('button', { name: 'Validate rows' }))

    await waitFor(() =>
      expect(apiMock.previewEnrollImport).toHaveBeenCalledWith('sec-1', [
        { rowNumber: 2, email: 'juan@example.com', studentName: 'Dela Cruz, Juan' },
      ]),
    )
  })
})

describe('BulkImportDialog registrar class lists', () => {
  const upload = (csv: string) => {
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File([csv], 'class-list.csv', { type: 'text/csv' })] } })
  }

  beforeEach(() => {
    window.localStorage.clear()
    apiMock.getImportMappingProfile.mockResolvedValue({ mapping: null })
  })

  it('asks for the program and year when the file has neither, then sends them for every student', async () => {
    setup()
    upload(
      [
        'Name,Email Address',
        '"2024-00001-MN-0 Alpha, Student",alpha@exam ple.com',
        '"2024-00002-MN-0 Beta, Student",beta@example.com',
      ].join(String.fromCharCode(10)),
    )
    expect(await screen.findByRole('note', { name: 'Changes made to read your file' })).toHaveTextContent('were separated')
    fireEvent.click(screen.getByRole('button', { name: 'Validate rows' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose the program and year level')
    expect(apiMock.importStudents).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('Program of these students'), { target: { value: 'BSIT' } })
    fireEvent.change(screen.getByLabelText('Year level of these students'), { target: { value: '4' } })
    fireEvent.click(screen.getByRole('button', { name: 'Validate rows' }))
    await screen.findByText('Existing students')

    const student = (rowNumber: number, id: string, name: string, email: string) =>
      expect.objectContaining({ rowNumber, studentId: id, fullName: name, email, program: 'BSIT', yearLevel: 4 })
    expect(apiMock.importStudents).toHaveBeenCalledWith(
      expect.objectContaining({
        rows: [
          student(2, '2024-00001-MN-0', 'Alpha, Student', 'alpha@example.com'),
          student(3, '2024-00002-MN-0', 'Beta, Student', 'beta@example.com'),
        ],
      }),
    )
  })
})

describe('BulkImportDialog shared mapping profiles', () => {
  const REORDERED = ['Name', 'Student No.', 'Email', 'Program', 'Year Level']
  const upload = () => {
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, {
      target: {
        files: [
          xlsxFile(buildXlsx([{ name: 'S', rows: [REORDERED, ['Alpha Student', '2024-00001-MN-0', 'a@example.com', 'BSIT', 1]] }])),
        ],
      },
    })
  }

  beforeEach(() => {
    window.localStorage.clear()
    apiMock.getImportMappingProfile.mockResolvedValue({ mapping: null })
    apiMock.saveImportMappingProfile.mockResolvedValue({ saved: true })
  })

  it('uses a mapping another administrator confirmed when this browser has none', async () => {
    apiMock.getImportMappingProfile.mockResolvedValue({ mapping: { studentId: 3, fullName: 0 } })
    setup()
    upload()

    // The shared profile wins over the heuristic suggestion (which would pick column 1 for the student number).
    expect(await screen.findByLabelText(/Student number/)).toHaveValue('3')
    expect(screen.getByLabelText(/Full name/)).toHaveValue('0')
    expect(apiMock.getImportMappingProfile).toHaveBeenCalledWith('students', expect.stringContaining('student no'))
  })

  it('prefers this browser’s own memory and never asks the server in that case', async () => {
    setup()
    upload()
    fireEvent.change(await screen.findByLabelText(/Full name/), { target: { value: '0' } })
    fireEvent.click(screen.getByRole('button', { name: 'Validate rows' }))
    await screen.findByText('Existing students')
    cleanup()
    apiMock.getImportMappingProfile.mockClear()

    setup()
    upload()
    expect(await screen.findByLabelText(/Student number/)).toHaveValue('1')
    expect(apiMock.getImportMappingProfile).not.toHaveBeenCalled()
  })

  it('falls back to the suggestion when the shared lookup fails', async () => {
    apiMock.getImportMappingProfile.mockRejectedValue(new Error('offline'))
    setup()
    upload()
    expect(await screen.findByLabelText(/Student number/)).toHaveValue('1')
  })

  it('shares a confirmed mapping after validation, and an unavailable server never blocks the import', async () => {
    apiMock.saveImportMappingProfile.mockRejectedValue(new Error('403'))
    setup()
    upload()
    fireEvent.change(await screen.findByLabelText(/Full name/), { target: { value: '0' } })
    fireEvent.click(screen.getByRole('button', { name: 'Validate rows' }))

    await screen.findByText('Existing students')
    await waitFor(() => expect(apiMock.saveImportMappingProfile).toHaveBeenCalledTimes(1))
    expect(apiMock.saveImportMappingProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'students',
        headers: REORDERED,
        mapping: expect.objectContaining({ studentId: 1, fullName: 0 }),
      }),
    )
    // Headers and positions only: no student data in what is shared.
    expect(JSON.stringify(apiMock.saveImportMappingProfile.mock.calls[0][0])).not.toContain('2024-00001')
  })
})
