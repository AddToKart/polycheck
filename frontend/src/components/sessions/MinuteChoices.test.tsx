import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MinuteChoices } from './MinuteChoices'

describe('MinuteChoices', () => {
  it('shows each choice as a radio and reports the one tapped', () => {
    const onChange = vi.fn()
    render(<MinuteChoices label="QR Validity" choices={[1, 5, 10]} value={5} onChange={onChange} />)
    const group = screen.getByRole('radiogroup', { name: 'QR Validity' })
    expect(group).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: '5 min' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('radio', { name: '10 min' }))
    expect(onChange).toHaveBeenCalledWith(10)
  })

  it('labels zero as None and moves with the arrow keys', () => {
    const onChange = vi.fn()
    render(<MinuteChoices label="Grace Period" choices={[0, 5, 10]} value={0} onChange={onChange} />)
    const none = screen.getByRole('radio', { name: 'None' })
    fireEvent.keyDown(none, { key: 'ArrowRight' })
    expect(onChange).toHaveBeenCalledWith(5)
  })
})
