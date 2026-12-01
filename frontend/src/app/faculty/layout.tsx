import { SessionGuard } from '@/components/auth/SessionGuard'
import { AppShell } from '@/components/layout/AppShell'
import { AssistantLauncher } from '@/components/Assistant/AssistantLauncher'

export default function FacultyLayout({ children }: { children: React.ReactNode }) {
  return (
    <SessionGuard area="faculty">
      <AppShell>{children}</AppShell>
      <AssistantLauncher />
    </SessionGuard>
  )
}
