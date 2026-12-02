import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Session } from '@polycheck/shared'

const apiMock = vi.hoisted(() => ({ cancelSession: vi.fn() }))
vi.mock('@/lib/api-client', () => ({ api: apiMock, ApiHttpError: class extends Error {} }))

import { CancelSessionDialog } from './CancelSessionDialog'

const session = { id: 'sess-1', date: '2099-03-02', startTime: '09:00', endTime: '10:30' } as Session

describe('CancelSessionDialog', () => {
  afterEach(cleanup)

  beforeEach(() => {
    apiMock.cancelSession.mockReset().mockResolvedValue({ id: 'sess-1', cancelled: true })
  })

  const open = (overrides: Partial<React.ComponentProps<typeof CancelSessionDialog>> = {}) => {
    const onClose = vi.fn()
    const onCancelled = vi.fn()
    render(
      <CancelSessionDialog
        session={session}
        label="Networks, BSIT 3-1"
        onClose={onClose}
        onCancelled={onCancelled}
        {...overrides}
      />,
    )
    return { onClose, onCancelled }
  }

  it('needs a real reason before it can be sent', () => {
    open()
    const button = screen.getByRole('button', { name: 'Cancel class' })
    expect(button).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: '    ' } })
    expect(button).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'no' } })
    expect(button).toBeDisabled()
    expect(screen.getByText('At least 5 characters.')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Seminar' } })
    expect(button).toBeEnabled()
  })

  it('sends the trimmed reason and reports the class as cancelled', async () => {
    const { onCancelled } = open()
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: '  Professor at a seminar ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel class' }))
    await waitFor(() => expect(onCancelled).toHaveBeenCalledWith('sess-1'))
    expect(apiMock.cancelSession).toHaveBeenCalledWith('sess-1', 'Professor at a seminar')
  })

  it('keeps the class and says why when the server refuses', async () => {
    apiMock.cancelSession.mockRejectedValueOnce(new Error('This class has just started and can no longer be cancelled.'))
    const { onCancelled } = open()
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Seminar today' } })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel class' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('can no longer be cancelled')
    expect(onCancelled).not.toHaveBeenCalled()
  })

  it('leaves the class alone when the professor keeps it', () => {
    const { onClose } = open()
    fireEvent.click(screen.getByRole('button', { name: 'Keep the class' }))
    expect(onClose).toHaveBeenCalled()
    expect(apiMock.cancelSession).not.toHaveBeenCalled()
  })
})
