import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const routerMock = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => routerMock }))
vi.mock('@/lib/api-config', () => ({ API_BASE: 'https://api.polycheck.test/api' }))
vi.mock('@/lib/signing-key', () => ({
  getOrCreateTeacherSigningKey: vi.fn(),
  isSigningKeyProvisioned: vi.fn(),
  markSigningKeyProvisioned: vi.fn(),
}))
vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,AAAA') } }))

import { api, ApiHttpError } from '@/lib/api-client'
import { MfaLoginStep } from './MfaLoginStep'
import { MfaSetupFlow } from './MfaSetupFlow'
import { SessionGuard } from './SessionGuard'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const admin = { id: 'admin-1', fullName: 'Admin One', role: 'super_admin' as const, isActive: true }

describe('two-step sign-in (web)', () => {
  beforeEach(() => {
    routerMock.replace.mockReset()
    routerMock.push.mockReset()
    localStorage.clear()
  })
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('reads the mfa_required answer into the error the login page branches on', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        json(
          {
            statusCode: 401,
            code: 'mfa_required',
            message: 'Enter the 6-digit code from your authenticator app.',
            mfaToken: 'tok-1',
            mfaMethods: ['totp', 'backup_code', 'email'],
            emailHint: 'a***@example.edu.ph',
          },
          401,
        ),
      ),
    )
    const failure = await api.loginFaculty('admin@example.edu.ph', 'Password123!').catch((e) => e)
    expect(failure).toBeInstanceOf(ApiHttpError)
    expect(failure.code).toBe('mfa_required')
    expect(failure.mfa).toEqual({
      token: 'tok-1',
      methods: ['totp', 'backup_code', 'email'],
      emailHint: 'a***@example.edu.ph',
    })
  })

  it('sends the code with the same email and password, and offers email and backup codes', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ user: admin }))
    vi.stubGlobal('fetch', fetchMock)
    const onSignedIn = vi.fn()
    render(
      <MfaLoginStep
        email="admin@example.edu.ph"
        password="Password123!"
        challenge={{ token: 'tok-1', methods: ['totp', 'backup_code', 'email'], emailHint: 'a***@example.edu.ph' }}
        onSignedIn={onSignedIn}
        onBack={vi.fn()}
      />,
    )
    expect(screen.getByRole('button', { name: /email me a code at a\*\*\*@example\.edu\.ph/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /use a backup code/i })).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Code'), { target: { value: '12 34-56' } })
    fireEvent.click(screen.getByRole('button', { name: /verify and sign in/i }))
    await waitFor(() => expect(onSignedIn).toHaveBeenCalledWith(admin))
    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body).toEqual({ email: 'admin@example.edu.ph', password: 'Password123!', mfaCode: '123456' })
  })

  it('shows the server message when the code is wrong', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(json({ statusCode: 401, code: 'mfa_invalid', message: 'That code is not right.' }, 401)),
    )
    render(
      <MfaLoginStep
        email="a@example.edu.ph"
        password="x"
        challenge={{ token: 't', methods: ['totp', 'backup_code'] }}
        onSignedIn={vi.fn()}
        onBack={vi.fn()}
      />,
    )
    expect(screen.queryByRole('button', { name: /email me a code/i })).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: '000000' } })
    fireEvent.click(screen.getByRole('button', { name: /verify and sign in/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent('That code is not right.')
  })

  it('setup shows the QR and key, then the backup codes once confirmed', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/auth/mfa/setup')) {
        return json({ secret: 'ABCD EFGH IJKL MNOP', otpauthUrl: 'otpauth://totp/x', accountLabel: 'admin@example.edu.ph' })
      }
      if (url.endsWith('/auth/mfa/enable')) return json({ backupCodes: ['AAAA-BBBB', 'CCCC-DDDD'] })
      return json({ ...admin, mfaEnabled: true, mfaSetupRequired: false })
    })
    vi.stubGlobal('fetch', fetchMock)
    const onDone = vi.fn()
    render(<MfaSetupFlow onDone={onDone} />)
    expect(await screen.findByAltText('QR code for your authenticator app')).toBeInTheDocument()
    expect(screen.getByTestId('mfa-secret')).toHaveTextContent('ABCD EFGH IJKL MNOP')
    // Exactly one setup request, so the QR shown matches the secret the server keeps.
    expect(fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/auth/mfa/setup'))).toHaveLength(1)

    fireEvent.change(screen.getByLabelText('Code from the app'), { target: { value: '654321' } })
    fireEvent.click(screen.getByRole('button', { name: /turn on two-step sign-in/i }))
    expect(await screen.findByTestId('mfa-backup-codes')).toHaveTextContent('AAAA-BBBB')
    const proceed = screen.getByRole('button', { name: /continue/i })
    expect(proceed).toBeDisabled()
    fireEvent.click(screen.getByLabelText(/I saved these codes/i))
    fireEvent.click(proceed)
    expect(onDone).toHaveBeenCalled()
  })

  it('the session guard shows the setup screen instead of the page for an admin without it', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/auth/mfa/setup')) {
          return json({ secret: 'ABCD', otpauthUrl: 'otpauth://totp/x', accountLabel: 'admin' })
        }
        return json({ ...admin, mfaEnabled: false, mfaSetupRequired: true })
      }),
    )
    render(
      <SessionGuard area="faculty">
        <div>Admin console</div>
      </SessionGuard>,
    )
    expect(await screen.findByText(/Administrator accounts must use two-step sign-in/i)).toBeInTheDocument()
    expect(screen.queryByText('Admin console')).not.toBeInTheDocument()
  })
})
