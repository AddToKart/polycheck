import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SuperAdmin, User } from '@polycheck/shared'
import { TAB_SETTING_KEYS } from './settings-config'
import { NotificationProvider } from '@/lib/notifications'

beforeAll(() => {
  URL.createObjectURL = vi.fn(() => 'blob:mock-url')
  URL.revokeObjectURL = vi.fn()
  HTMLAnchorElement.prototype.click = () => {}
})

const apiMock = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getSettings: vi.fn(),
  setSetting: vi.fn(),
  getAiCapabilities: vi.fn(),
  getPrivacyCenter: vi.fn(),
  downloadAssistantFile: vi.fn(),
  logout: vi.fn(),
}))

const navMock = vi.hoisted(() => ({
  replace: vi.fn(),
  push: vi.fn(),
  tab: null as string | null,
}))

vi.mock('@/lib/api-client', () => ({ api: apiMock }))
vi.mock('next/navigation', () => {
  const router = { replace: navMock.replace, push: navMock.push }
  return {
    useRouter: () => router,
    useSearchParams: () => new URLSearchParams(navMock.tab ? `tab=${navMock.tab}` : ''),
  }
})
vi.mock('@/components/layout/sidebar', () => ({ Sidebar: () => <aside data-testid="sidebar" /> }))

import InstitutionSettingsPage from './page'

const admin: SuperAdmin = {
  id: 'admin-1',
  fullName: 'Dr. Test Admin',
  email: 'admin@example.edu.ph',
  role: 'super_admin',
  scope: 'institution',
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const departmentAdmin: SuperAdmin = {
  ...admin,
  id: 'admin-2',
  scope: 'department',
}

const itCoordinator: User = {
  id: 't-003',
  fullName: 'Prof. Bryan M. Salazar',
  email: 'bry.mis@example.edu.ph',
  role: 'teacher',
  department: 'CCIS',
  isItCoordinator: true,
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const plainTeacher: User = {
  id: 't-001',
  fullName: 'Prof. Juan Miguel Dela Cruz',
  email: 'jmdelacruz@example.edu.ph',
  role: 'teacher',
  department: 'CCIS',
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const SETTING_VALUES: Record<string, string> = {
  institution_name: 'Example Campus',
  default_geofence_radius_meters: '40',
  default_qr_validity_minutes: '5',
  default_grace_period_minutes: '15',
  enrollment_code_expiry_days: '14',
  attendance_min_rate_percent: '75',
  allow_teacher_student_provisioning: 'false',
  ai_assistant_enabled: 'true',
  ai_assistant_teacher_enabled: 'true',
  ai_assistant_student_enabled: 'true',
  ai_base_url: 'https://opencode.ai/inference/go/openai/v1',
  ai_model: 'deepseek-v4.1-flash',
}

function settingsRows(overrides: Record<string, string> = {}) {
  return Object.entries({ ...SETTING_VALUES, ...overrides }).map(([key, value]) => ({
    key,
    value,
    updatedAt: '2026-10-27T00:00:00.000Z',
  }))
}

async function renderLoaded() {
  render(<InstitutionSettingsPage />)
  await waitFor(() =>
    expect(screen.getByLabelText('Institution name')).toHaveValue('Example Campus'),
  )
}

describe('Institution Settings tabs', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    navMock.tab = null
    apiMock.getCurrentUser.mockReturnValue(admin)
    apiMock.getSettings.mockResolvedValue(settingsRows())
    apiMock.getAiCapabilities.mockResolvedValue({
      enabled: true,
      policyBlocked: false,
      model: 'deepseek-v4.1-flash',
      maxMessageChars: 2_000,
    })
    apiMock.setSetting.mockImplementation(
      async (key: string, value: string) => ({
        key,
        value,
        updatedAt: '2026-10-27T00:00:00.000Z',
      }),
    )
  })

  afterEach(cleanup)

  it('renders the six categories with Institution selected by default', async () => {
    await renderLoaded()

    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Institution',
      'Sessions & attendance',
      'Accounts & access',
      'AI Assistant',
      'System',
      'Privacy (RA 10173)',
    ])
    expect(screen.getByRole('tab', { name: 'Institution' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    expect(
      screen.queryByLabelText('Default geofence radius (meters)'),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('switch', { name: 'AI assistant enabled' }),
    ).not.toBeInTheDocument()
  })

  it('falls back to Institution for an invalid tab deep link', async () => {
    navMock.tab = 'not-a-tab'

    await renderLoaded()

    expect(screen.getByRole('tab', { name: 'Institution' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    expect(navMock.replace).not.toHaveBeenCalled()
  })

  it('opens a deep-linked tab and updates the URL when switching', async () => {
    navMock.tab = 'sessions'

    render(<InstitutionSettingsPage />)

    expect(await screen.findByLabelText('Default geofence radius (meters)')).toHaveValue('40')
    expect(screen.getByRole('tab', { name: 'Sessions & attendance' })).toHaveAttribute(
      'aria-selected',
      'true',
    )

    fireEvent.click(screen.getByRole('tab', { name: 'Institution' }))

    expect(navMock.replace).toHaveBeenCalledWith('/faculty/settings?tab=institution', {
      scroll: false,
    })
    expect(await screen.findByLabelText('Institution name')).toBeInTheDocument()
  })

  it('moves selection with the arrow keys', async () => {
    await renderLoaded()

    fireEvent.keyDown(screen.getByRole('tablist'), { key: 'ArrowRight' })

    expect(navMock.replace).toHaveBeenCalledWith('/faculty/settings?tab=sessions', {
      scroll: false,
    })
    expect(screen.getByRole('tab', { name: 'Sessions & attendance' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
  })

  it('marks only the edited tab as unsaved and clears the dot after saving', async () => {
    await renderLoaded()

    fireEvent.change(screen.getByLabelText('Institution name'), {
      target: { value: 'PolyCheck University' },
    })

    expect(
      screen.getByRole('tab', { name: /Institution.*Unsaved changes/ }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('tab', { name: /Sessions & attendance.*Unsaved changes/ }),
    ).not.toBeInTheDocument()
    expect(screen.getByText('Save changes')).toBeEnabled()

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByText('Institution settings saved.')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Institution' })).toBeInTheDocument()
  })

  it('reports a partial save per key and keeps the failed key dirty', async () => {
    navMock.tab = 'sessions'
    apiMock.setSetting.mockImplementation(async (key: string, value: string) => {
      if (key === 'default_geofence_radius_meters') {
        throw new Error('Radius is out of range')
      }
      return { key, value, updatedAt: '2026-10-27T00:00:00.000Z' }
    })

    render(<InstitutionSettingsPage />)

    fireEvent.change(await screen.findByLabelText('Default geofence radius (meters)'), {
      target: { value: '55' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByText(/Saved \d+ of \d+ settings/)).toBeInTheDocument()
    expect(
      screen.getByText(/Default geofence radius \(meters\).*Radius is out of range/),
    ).toBeInTheDocument()
    expect(
      screen.queryByText('Session and attendance defaults saved.'),
    ).not.toBeInTheDocument()
    // The failed key was not written, so the tab keeps its dirty marker.
    expect(
      screen.getByRole('tab', { name: /Sessions & attendance.*Unsaved changes/ }),
    ).toBeInTheDocument()
  })

  it("saves only the active tab's keys", async () => {
    navMock.tab = 'sessions'

    render(<InstitutionSettingsPage />)

    fireEvent.change(await screen.findByLabelText('Default geofence radius (meters)'), {
      target: { value: '55' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() =>
      expect(apiMock.setSetting).toHaveBeenCalledTimes(TAB_SETTING_KEYS.sessions.length),
    )

    const savedKeys = apiMock.setSetting.mock.calls.map(([key]) => key as string)
    expect(new Set(savedKeys)).toEqual(new Set(TAB_SETTING_KEYS.sessions))
    expect(apiMock.setSetting).toHaveBeenCalledWith('default_geofence_radius_meters', '55')
    expect(apiMock.setSetting).not.toHaveBeenCalledWith(
      'institution_name',
      expect.anything(),
    )
    expect(apiMock.setSetting).not.toHaveBeenCalledWith('ai_model', expect.anything())
    expect(apiMock.getAiCapabilities).toHaveBeenCalledTimes(1)

    expect(await screen.findByText('Session and attendance defaults saved.')).toBeInTheDocument()
  })

  it('round-trips the accounts provisioning switch through its own save', async () => {
    navMock.tab = 'accounts'

    render(<InstitutionSettingsPage />)

    const provisioning = await screen.findByRole('switch', {
      name: 'Allow professor student provisioning',
    })
    expect(provisioning).toHaveAttribute('aria-checked', 'false')

    fireEvent.click(provisioning)
    expect(provisioning).toHaveAttribute('aria-checked', 'true')

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() =>
      expect(apiMock.setSetting).toHaveBeenCalledWith(
        'allow_teacher_student_provisioning',
        'true',
      ),
    )
    expect(apiMock.setSetting).toHaveBeenCalledTimes(TAB_SETTING_KEYS.accounts.length)
    expect(await screen.findByText('Account access settings saved.')).toBeInTheDocument()
  })

  it('dims role switches when the AI master switch is off and saves the whole AI tab', async () => {
    navMock.tab = 'ai'

    render(<InstitutionSettingsPage />)

    const master = await screen.findByRole('switch', { name: 'AI assistant enabled' })
    const teachers = screen.getByRole('switch', { name: 'Available to professors' })
    const students = screen.getByRole('switch', { name: 'Available to students' })
    expect(master).toHaveAttribute('aria-checked', 'true')
    expect(teachers).toBeEnabled()
    expect(students).toBeEnabled()

    fireEvent.click(master)

    expect(master).toHaveAttribute('aria-checked', 'false')
    expect(teachers).toBeDisabled()
    expect(students).toBeDisabled()
    expect(
      screen.getByText('Unsaved availability changes — save to apply.'),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() =>
      expect(apiMock.setSetting).toHaveBeenCalledTimes(TAB_SETTING_KEYS.ai.length),
    )

    const savedKeys = apiMock.setSetting.mock.calls.map(([key]) => key as string)
    expect(new Set(savedKeys)).toEqual(new Set(TAB_SETTING_KEYS.ai))
    expect(apiMock.setSetting).toHaveBeenCalledWith('ai_assistant_enabled', 'false')
    expect(apiMock.setSetting).toHaveBeenCalledWith('ai_assistant_teacher_enabled', 'true')
    expect(apiMock.setSetting).toHaveBeenCalledWith('ai_assistant_student_enabled', 'true')
    expect(apiMock.setSetting).not.toHaveBeenCalledWith('ai_api_key', expect.anything())

    await waitFor(() => expect(apiMock.getAiCapabilities).toHaveBeenCalledTimes(2))
    expect(await screen.findByText('Disabled for everyone.')).toBeInTheDocument()
  })

  it('keeps department administrators read-only across tabs', async () => {
    apiMock.getCurrentUser.mockReturnValue(departmentAdmin)
    navMock.tab = 'accounts'

    render(<InstitutionSettingsPage />)

    expect(
      await screen.findByText(/Administrators with a limited scope can view these institution-wide defaults/),
    ).toBeInTheDocument()

    const provisioning = await screen.findByRole('switch', {
      name: 'Allow professor student provisioning',
    })
    expect(provisioning).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()

    fireEvent.click(screen.getByRole('tab', { name: 'Institution' }))
    expect(await screen.findByLabelText('Institution name')).toBeDisabled()
  })

  it('saves the maintenance controls from the System tab', async () => {
    navMock.tab = 'system'

    render(<InstitutionSettingsPage />)

    const mode = await screen.findByRole('switch', { name: 'Maintenance mode' })
    expect(mode).toHaveAttribute('aria-checked', 'false')

    fireEvent.click(mode)
    expect(mode).toHaveAttribute('aria-checked', 'true')
    expect(
      screen.getByText(/Only super admins and IT coordinators can currently sign in/),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() =>
      expect(apiMock.setSetting).toHaveBeenCalledTimes(TAB_SETTING_KEYS.system.length),
    )
    expect(apiMock.setSetting).toHaveBeenCalledWith('maintenance_mode_enabled', 'true')
    const savedKeys = apiMock.setSetting.mock.calls.map(([key]) => key as string)
    expect(new Set(savedKeys)).toEqual(new Set(TAB_SETTING_KEYS.system))
    expect(await screen.findByText('System maintenance settings saved.')).toBeInTheDocument()
  })

  it('gives IT coordinators the System and Privacy tabs and keeps System editable', async () => {
    apiMock.getCurrentUser.mockReturnValue(itCoordinator)
    navMock.tab = 'system'

    render(<InstitutionSettingsPage />)

    const systemTab = await screen.findByRole('tab', { name: 'System' })
    expect(systemTab).toHaveAttribute('aria-selected', 'true')
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'System',
      'Privacy (RA 10173)',
    ])
    expect(screen.getByRole('switch', { name: 'Maintenance mode' })).toBeEnabled()
    expect(screen.getByLabelText('Maintenance announcement (optional)')).toBeEnabled()
  })

  it('shows IT coordinators the retention policy read-only and never sends it', async () => {
    apiMock.getCurrentUser.mockReturnValue(itCoordinator)
    navMock.tab = 'system'

    render(<InstitutionSettingsPage />)

    expect(await screen.findByLabelText('Geolocation retention (days)')).toBeDisabled()
    expect(screen.getByTestId('read-only-geolocation_retention_days')).toBeInTheDocument()
    expect(screen.getByLabelText('Scheduled start (optional)')).toBeEnabled()
    expect(screen.getByRole('switch', { name: 'End automatically at the end time' })).toBeEnabled()

    fireEvent.click(screen.getByRole('switch', { name: 'Maintenance mode' }))
    fireEvent.click(screen.getByRole('button', { name: /save/i }))
    await waitFor(() => expect(apiMock.setSetting).toHaveBeenCalled())
    const savedKeys = apiMock.setSetting.mock.calls.map(([key]) => key as string)
    expect(savedKeys).not.toContain('geolocation_retention_days')
    expect(savedKeys).toContain('maintenance_auto_end')
  })

  it('redirects IT coordinators from non-System/Privacy deep links to the System tab', async () => {
    apiMock.getCurrentUser.mockReturnValue(itCoordinator)
    navMock.tab = 'accounts'

    render(<InstitutionSettingsPage />)

    await waitFor(() =>
      expect(navMock.replace).toHaveBeenCalledWith('/faculty/settings?tab=system', {
        scroll: false,
      }),
    )
  })

  it('bounces teachers without an IT designation', async () => {
    apiMock.getCurrentUser.mockReturnValue(plainTeacher)

    render(<InstitutionSettingsPage />)

    await waitFor(() => expect(navMock.replace).toHaveBeenCalledWith('/faculty'))
  })

  describe('Privacy (RA 10173) tab', () => {
    const privacySnapshot = {
      retentionDays: 30,
      consent: { covered: 42, totalActive: 50, version: 'v2' },
      ephemeral: {
        lastRunAt: '2026-11-01T22:35:12.000Z',
        recordsShredded: 7,
        attemptsShredded: 3,
      },
      dataInventory: [],
      breaches: [],
    }

    it('deep-links for super admins and renders the live attestation values', async () => {
      navMock.tab = 'privacy'
      apiMock.getPrivacyCenter.mockResolvedValue(privacySnapshot)

      render(
        <NotificationProvider>
          <InstitutionSettingsPage />
        </NotificationProvider>,
      )

      expect(await screen.findByTestId('privacy-attestation')).toBeInTheDocument()
      expect(screen.getByRole('tab', { name: 'Privacy (RA 10173)' })).toHaveAttribute(
        'aria-selected',
        'true',
      )
      expect(navMock.replace).not.toHaveBeenCalled()

      const attestation = screen.getByTestId('privacy-attestation')
      expect(attestation).toHaveTextContent('0')
      expect(attestation).toHaveTextContent('rows live beyond retention')
      expect(attestation).toHaveTextContent('Verified by the nightly shred')

      expect(screen.getByText('Retention window').nextElementSibling).toHaveTextContent('30 days')
      expect(screen.getByText('Records shredded (last run)').nextElementSibling).toHaveTextContent('7')
      expect(screen.getByText('Attempts shredded (last run)').nextElementSibling).toHaveTextContent('3')
      expect(screen.getByText(/Retention is enforced nightly/)).toHaveTextContent(
        'coordinates past 30 days are shredded.',
      )

      expect(screen.getByRole('img', { name: 'Consent coverage 84 percent' })).toBeInTheDocument()
      expect(screen.getByText(/42 of 50 active accounts?/)).toBeInTheDocument()
      expect(screen.getByText(/Notice version/)).toHaveTextContent('v2')

      // The documented inventory, straight from the shared constant.
      expect(
        screen.getByText('Check-in GPS coordinates and accuracy (in-person sessions only)'),
      ).toBeInTheDocument()

      // Read-only: the privacy tab has no save row.
      expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'DPO summary (PDF)' })).toBeEnabled()
    })

    it('does not bounce IT coordinators from a privacy deep link', async () => {
      apiMock.getCurrentUser.mockReturnValue(itCoordinator)
      navMock.tab = 'privacy'
      apiMock.getPrivacyCenter.mockResolvedValue(privacySnapshot)

      render(<InstitutionSettingsPage />)

      expect(await screen.findByTestId('privacy-attestation')).toBeInTheDocument()
      expect(screen.getByRole('tab', { name: 'Privacy (RA 10173)' })).toHaveAttribute(
        'aria-selected',
        'true',
      )
      expect(navMock.replace).not.toHaveBeenCalled()
    })

    it('downloads the DPO one-pager through the documented docs path', async () => {
      navMock.tab = 'privacy'
      apiMock.getPrivacyCenter.mockResolvedValue(privacySnapshot)
      apiMock.downloadAssistantFile.mockResolvedValue(new Blob(['%PDF-fake']))

      render(
        <NotificationProvider>
          <InstitutionSettingsPage />
        </NotificationProvider>,
      )

      fireEvent.click(await screen.findByRole('button', { name: 'DPO summary (PDF)' }))

      await waitFor(() =>
        expect(apiMock.downloadAssistantFile).toHaveBeenCalledWith('/docs/dpo-summary?format=pdf'),
      )
      expect(await screen.findByText('DPO summary downloaded')).toBeInTheDocument()
    })

    it('renders unknown shred counts when no run is visible and offers retry after failures', async () => {
      navMock.tab = 'privacy'
      apiMock.getPrivacyCenter
        .mockRejectedValueOnce(new Error('Snapshot unavailable'))
        .mockResolvedValueOnce({
          ...privacySnapshot,
          ephemeral: { lastRunAt: null, recordsShredded: null, attemptsShredded: null },
        })

      render(
        <NotificationProvider>
          <InstitutionSettingsPage />
        </NotificationProvider>,
      )

      expect(await screen.findByRole('alert')).toHaveTextContent('Snapshot unavailable')

      fireEvent.click(screen.getByRole('button', { name: /retry/i }))

      expect(await screen.findByTestId('privacy-attestation')).toHaveTextContent(
        'Verification pending — no shred run recorded on this instance yet.',
      )
      expect(screen.getByText('Records shredded (last run)').nextElementSibling).toHaveTextContent(
        'Unknown',
      )
    })
  })
})
