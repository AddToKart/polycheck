import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import KioskCount from './KioskCount'
import KioskQrCard from './KioskQrCard'

afterEach(cleanup)

describe('projector QR card', () => {
  it('shows the QR at the size it is given, with a generous white border', () => {
    render(
      <KioskQrCard
        qrDataUrl="data:image/png;base64,qr"
        remainingMs={30_000}
        totalMs={60_000}
        countdownLabel="00:30"
        size="640px"
      />,
    )
    const image = screen.getByAltText('Scannable session QR code')
    expect(image.parentElement).toHaveStyle({ width: "640px", height: "640px" })
    expect(image.parentElement?.className).toContain('bg-white')
    expect(screen.getByTestId('kiosk-qr-countdown')).toHaveTextContent('00:30')
    expect(screen.getByText('QR valid for')).toBeInTheDocument()
  })

  it('drains a bar for the time left and turns red when little is left', () => {
    const { rerender } = render(
      <KioskQrCard qrDataUrl="x" remainingMs={45_000} totalMs={60_000} countdownLabel="00:45" size="400px" />,
    )
    const bar = screen.getByTestId('kiosk-qr-ring')
    expect(bar).toHaveAttribute('aria-valuenow', '75')
    expect(bar.firstElementChild).toHaveStyle({ width: '75%' })
    expect(bar.firstElementChild?.className).toContain('bg-golden')

    rerender(<KioskQrCard qrDataUrl="x" remainingMs={6_000} totalMs={60_000} countdownLabel="00:06" size="400px" />)
    expect(screen.getByTestId('kiosk-qr-ring').firstElementChild?.className).toContain('bg-red-400')
  })

  it('says so when no QR has been started, instead of an empty box', () => {
    render(<KioskQrCard qrDataUrl={null} remainingMs={null} totalMs={null} size="400px" />)
    expect(screen.getByText('QR not started yet')).toBeInTheDocument()
    expect(screen.queryByTestId('kiosk-qr-countdown')).not.toBeInTheDocument()
  })
})

describe('projector count', () => {
  it('shows how many checked in, the share, and a bar', () => {
    render(<KioskCount verified={38} capacity={42} />)
    expect(screen.getByTestId('kiosk-capacity-text')).toHaveTextContent('38 / 42')
    expect(screen.getByText(/students checked in · 90%/)).toBeInTheDocument()
    expect(screen.getByTestId('kiosk-capacity-ring')).toHaveAttribute('aria-valuenow', '90')
  })

  it('never shows more than a full class or a divide-by-zero', () => {
    render(<KioskCount verified={5} capacity={0} />)
    expect(screen.getByText(/· 0%/)).toBeInTheDocument()
  })
})
