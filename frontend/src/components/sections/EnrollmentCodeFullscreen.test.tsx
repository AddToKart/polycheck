import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { EnrollmentCodeFullscreen } from './EnrollmentCodeFullscreen'

describe('EnrollmentCodeFullscreen', () => {
  it('shows the code big with how to use it, and copies or shares it', () => {
    const onCopy = vi.fn()
    const onShare = vi.fn()
    render(
      <EnrollmentCodeFullscreen
        open
        onOpenChange={vi.fn()}
        code="ABC123"
        subjectName="Ethics"
        sectionLabel="Section 4-1 · BSIT"
        onCopy={onCopy}
        onShare={onShare}
      />,
    )
    expect(screen.getByText('ABC123')).toBeInTheDocument()
    expect(screen.getByText('Ethics')).toBeInTheDocument()
    expect(screen.getByText(/tap/i)).toHaveTextContent('Open PolyCheck, tap Enroll, and type this code.')
    fireEvent.click(screen.getByRole('button', { name: /copy/i }))
    fireEvent.click(screen.getByRole('button', { name: /share/i }))
    expect(onCopy).toHaveBeenCalledTimes(1)
    expect(onShare).toHaveBeenCalledTimes(1)
  })
})
