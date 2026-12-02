import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RoomSwapRequest, RoomSwapSide, Session } from '@polycheck/shared'

const apiMock = vi.hoisted(() => ({
  getRoomSwapCandidates: vi.fn(),
  requestRoomSwap: vi.fn(),
  getRoomSwaps: vi.fn(),
  answerRoomSwap: vi.fn(),
}))
vi.mock('@/lib/api-client', () => ({ api: apiMock, ApiHttpError: class extends Error {} }))

import { SwapRoomDialog } from './SwapRoomDialog'
import { RoomSwapPanel } from './RoomSwapPanel'

const side = (overrides: Partial<RoomSwapSide> = {}): RoomSwapSide => ({
  sessionId: 'sess-b',
  subjectName: 'Databases',
  sectionLabel: 'BSCS 2-2',
  teacherName: 'Prof. B',
  date: '2099-03-02',
  startTime: '10:00',
  endTime: '11:30',
  roomId: 'room-y',
  room: 'Lab Y',
  ...overrides,
})

const request = (overrides: Partial<RoomSwapRequest> = {}): RoomSwapRequest => ({
  id: 'swap-1',
  status: 'pending',
  direction: 'incoming',
  mine: side({ sessionId: 'sess-a', subjectName: 'Networks', teacherName: 'Prof. A', roomId: 'room-x', room: 'Lab X' }),
  theirs: side(),
  expiresAt: '2099-03-02T01:00:00.000Z',
  createdAt: '2099-03-01T00:00:00.000Z',
  ...overrides,
})

afterEach(cleanup)

describe('SwapRoomDialog', () => {
  const session = { id: 'sess-a', date: '2099-03-02', startTime: '09:00', endTime: '10:30', room: 'Lab X' } as Session

  beforeEach(() => {
    apiMock.getRoomSwapCandidates.mockReset().mockResolvedValue([side()])
    apiMock.requestRoomSwap.mockReset().mockResolvedValue(request({ direction: 'outgoing' }))
  })

  it('lists the classes that could swap and sends nothing until one is chosen', async () => {
    const onRequested = vi.fn()
    render(<SwapRoomDialog session={session} label="Networks, BSIT 3-1" onClose={vi.fn()} onRequested={onRequested} />)

    expect(await screen.findByText(/Databases · BSCS 2-2/)).toBeInTheDocument()
    expect(screen.getByText('In Lab Y')).toBeInTheDocument()
    const ask = screen.getByRole('button', { name: 'Ask to swap' })
    expect(ask).toBeDisabled()

    fireEvent.click(screen.getByRole('radio'))
    fireEvent.click(ask)

    await waitFor(() => expect(onRequested).toHaveBeenCalled())
    expect(apiMock.requestRoomSwap).toHaveBeenCalledWith('sess-a', 'sess-b')
  })

  it('says so when nobody has a class to swap with', async () => {
    apiMock.getRoomSwapCandidates.mockResolvedValue([])
    render(<SwapRoomDialog session={session} label="Networks" onClose={vi.fn()} onRequested={vi.fn()} />)
    expect(await screen.findByText(/No other professor has a class/)).toBeInTheDocument()
  })

  it('keeps the dialog open and shows why when the request is refused', async () => {
    apiMock.requestRoomSwap.mockRejectedValue(new Error('One of these classes already has a room swap waiting.'))
    const onRequested = vi.fn()
    render(<SwapRoomDialog session={session} label="Networks" onClose={vi.fn()} onRequested={onRequested} />)
    fireEvent.click(await screen.findByRole('radio'))
    fireEvent.click(screen.getByRole('button', { name: 'Ask to swap' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('already has a room swap')
    expect(onRequested).not.toHaveBeenCalled()
  })
})

describe('RoomSwapPanel', () => {
  beforeEach(() => {
    apiMock.getRoomSwaps.mockReset()
    apiMock.answerRoomSwap.mockReset().mockResolvedValue(request({ status: 'accepted' }))
  })

  it('shows nothing when there is nothing to answer', async () => {
    apiMock.getRoomSwaps.mockResolvedValue([])
    const { container } = render(<RoomSwapPanel />)
    await waitFor(() => expect(apiMock.getRoomSwaps).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })

  it('shows which rooms would trade places, and accepting changes the list', async () => {
    apiMock.getRoomSwaps.mockResolvedValueOnce([request()]).mockResolvedValue([])
    const onChanged = vi.fn()
    render(<RoomSwapPanel onChanged={onChanged} />)

    expect(await screen.findByText('Prof. B asks to swap rooms')).toBeInTheDocument()
    // My class goes to their room, theirs comes to mine.
    expect(screen.getByText(/Your class:/)).toHaveTextContent('Lab Y')
    expect(screen.getByText(/Their class:/)).toHaveTextContent('Lab X')

    fireEvent.click(screen.getByRole('button', { name: 'Accept swap' }))
    await waitFor(() => expect(apiMock.answerRoomSwap).toHaveBeenCalledWith('swap-1', 'accept'))
    expect(onChanged).toHaveBeenCalled()
  })

  it('declining does not report a change in rooms', async () => {
    apiMock.getRoomSwaps.mockResolvedValue([request()])
    const onChanged = vi.fn()
    render(<RoomSwapPanel onChanged={onChanged} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Decline' }))
    await waitFor(() => expect(apiMock.answerRoomSwap).toHaveBeenCalledWith('swap-1', 'decline'))
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('lets the professor who asked withdraw, and lists answered requests briefly', async () => {
    apiMock.getRoomSwaps.mockResolvedValue([
      request({ direction: 'outgoing' }),
      request({ id: 'swap-0', status: 'declined', direction: 'outgoing' }),
    ])
    render(<RoomSwapPanel />)
    expect(await screen.findByText('You asked Prof. B to swap rooms')).toBeInTheDocument()
    expect(screen.getByText('Declined')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw request' }))
    await waitFor(() => expect(apiMock.answerRoomSwap).toHaveBeenCalledWith('swap-1', 'cancel'))
  })

  it('shows why an answer was refused', async () => {
    apiMock.getRoomSwaps.mockResolvedValue([request()])
    apiMock.answerRoomSwap.mockRejectedValue(new Error('One of the classes changed rooms since this was asked.'))
    render(<RoomSwapPanel />)
    fireEvent.click(await screen.findByRole('button', { name: 'Accept swap' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('changed rooms')
  })
})
