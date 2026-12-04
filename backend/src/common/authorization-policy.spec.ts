import { ROLES_KEY } from './decorators/roles.decorator'
import { REQUIRED_DESIGNATIONS_KEY } from './decorators/require-designation.decorator'
import { AttendanceController } from '../attendance/attendance.controller'
import { DisputesController } from '../disputes/disputes.controller'
import { ProofsController } from '../proofs/proofs.controller'
import { SectionsController } from '../sections/sections.controller'
import { SessionsController } from '../sessions/sessions.controller'
import { RoomSwapsController } from '../rooms/room-swaps.controller'
import { SubjectsController } from '../subjects/subjects.controller'
import { UsersController } from '../users/users.controller'
import { AuditLogsController } from '../audit-logs/audit-logs.controller'
import { ItOperationsController } from '../it-operations/it-operations.controller'
import { DashboardController } from '../dashboard/dashboard.controller'
import { SettingsController } from '../settings/settings.controller'
import { ReportsController } from '../reports/reports.controller'
import { ClassSchedulesController } from '../class-schedules/class-schedules.controller'

type ControllerMethod = (...args: never[]) => unknown

const rolesFor = (method: ControllerMethod): string[] => Reflect.getMetadata(ROLES_KEY, method) ?? []
const designationsFor = (method: ControllerMethod): string[] =>
  Reflect.getMetadata(REQUIRED_DESIGNATIONS_KEY, method) ?? []

describe('role capability policy', () => {
  it.each([
    SectionsController.prototype.create,
    SectionsController.prototype.update,
    SectionsController.prototype.remove,
    SectionsController.prototype.enrollStudent,
    SectionsController.prototype.removeStudent,
    SectionsController.prototype.resetEnrollmentCode,
    SectionsController.prototype.disableEnrollmentCode,
    SessionsController.prototype.create,
    SessionsController.prototype.createBulk,
    SessionsController.prototype.activate,
    SessionsController.prototype.end,
    AttendanceController.prototype.createManual,
    AttendanceController.prototype.updateStatus,
    DisputesController.prototype.resolve,
    ProofsController.prototype.upload,
    ProofsController.prototype.remove,
  ])('does not grant super_admin an operational classroom mutation', (method) => {
    expect(rolesFor(method as ControllerMethod)).not.toContain('super_admin')
  })

  // plan/admin-schedule-flow-plan.md: the office plans class schedules. Professors never
  // use these routes; the service also limits writes to the institution administrator.
  it.each([
    ClassSchedulesController.prototype.professors,
    ClassSchedulesController.prototype.professorSchedule,
    ClassSchedulesController.prototype.preview,
    ClassSchedulesController.prototype.save,
    ClassSchedulesController.prototype.addClass,
    ClassSchedulesController.prototype.editClass,
    ClassSchedulesController.prototype.removeClass,
  ])('keeps class schedule administration to administrators (%p)', (method) => {
    expect(rolesFor(method as ControllerMethod)).toEqual(['super_admin'])
  })

  // plan/subject-catalog-rooms-plan.md §4.2: the subject CATALOG is owned by
  // the institution super admin, so its writes are teacher + super_admin.
  it.each([
    SubjectsController.prototype.create,
    SubjectsController.prototype.update,
    SubjectsController.prototype.archive,
    SubjectsController.prototype.restore,
  ])('grants the super_admin the subject catalog lifecycle (%p)', (method) => {
    expect(rolesFor(method as ControllerMethod)).toEqual(['teacher', 'super_admin'])
  })

  it.each([
    [DashboardController.prototype.serverStatusSnapshot, 'it_operations'],
    [SettingsController.prototype.set, 'it_operations'],
    [SettingsController.prototype.privacyCenter, 'it_operations'],
    [ReportsController.prototype.stats, 'it_operations'],
    [ReportsController.prototype.list, 'it_operations'],
    [ReportsController.prototype.findOne, 'it_operations'],
    [ReportsController.prototype.updateStatus, 'it_operations'],
  ])('opens %p to teachers only through the required designation', (method, designation) => {
    expect(rolesFor(method as ControllerMethod).sort()).toEqual(['super_admin', 'teacher'])
    expect(designationsFor(method as ControllerMethod)).toEqual([designation])
  })

  // There is no registrar role: only administrators create and manage accounts.
  it.each([
    UsersController.prototype.findAll,
    UsersController.prototype.findTeachers,
    UsersController.prototype.createTeacher,
    UsersController.prototype.createStudent,
    UsersController.prototype.importStudents,
    UsersController.prototype.importJobStatus,
    UsersController.prototype.activationStatus,
    UsersController.prototype.resendActivation,
    UsersController.prototype.resendPendingActivation,
    UsersController.prototype.resetPassword,
    UsersController.prototype.setStatus,
    UsersController.prototype.update,
    UsersController.prototype.changeRole,
    UsersController.prototype.createAdmin,
    DashboardController.prototype.adminOverview,
  ])('keeps %p restricted to super_admin', (method) => {
    expect(rolesFor(method as ControllerMethod)).toEqual(['super_admin'])
    expect(designationsFor(method as ControllerMethod)).toEqual([])
  })

  // IT coordinators answer for system integrity: they read the audit log and check the ledger (read-only).
  it.each([AuditLogsController.prototype.list, AuditLogsController.prototype.verifyLedger])(
    'opens %p to IT coordinators and super admins only',
    (method) => {
      expect(rolesFor(method as ControllerMethod)).toEqual(['teacher', 'super_admin'])
      expect(designationsFor(method as ControllerMethod)).toEqual(['it_operations'])
    },
  )

  it('keeps the IT console behind the IT designation', () => {
    expect(Reflect.getMetadata(ROLES_KEY, ItOperationsController)).toEqual(['teacher', 'super_admin'])
    expect(Reflect.getMetadata(REQUIRED_DESIGNATIONS_KEY, ItOperationsController)).toEqual(['it_operations'])
  })

  // Approval is the administrator's. Rooms are no longer reserved, so there is nothing to release.
  it('keeps subject approval with the super_admin', () => {
    expect(rolesFor(SubjectsController.prototype.approve as ControllerMethod)).toEqual(['super_admin'])
  })

  // A cancelled class leaves an audit entry the administrator reads, so only the class's professor may do it.
  it('keeps cancelling and moving a class with the professor', () => {
    expect(rolesFor(SessionsController.prototype.cancel as ControllerMethod)).toEqual(['teacher'])
    expect(rolesFor(SessionsController.prototype.reschedule as ControllerMethod)).toEqual(['teacher'])
  })

  // A swap changes another professor's class, so only professors take part; the administrator reads the audit log.
  it.each(['list', 'candidates', 'request', 'accept', 'decline', 'cancel'] as const)(
    'keeps room swap %s with professors only',
    (method) => {
      expect(rolesFor(RoomSwapsController.prototype[method] as ControllerMethod)).toEqual(['teacher'])
    },
  )

  it('keeps bulk section enrollment with the owning teacher only', () => {
    expect(rolesFor(SectionsController.prototype.importEnrollments as ControllerMethod)).toEqual(['teacher'])
  })

  it('keeps excuse requests student-only and decisions teacher-only', () => {
    expect(rolesFor(AttendanceController.prototype.requestExcuse as ControllerMethod)).toEqual(['student'])
    expect(rolesFor(AttendanceController.prototype.decideExcuse as ControllerMethod)).toEqual(['teacher'])
    expect(rolesFor(AttendanceController.prototype.excuses as ControllerMethod)).toEqual(['teacher', 'super_admin'])
    expect(rolesFor(AttendanceController.prototype.atRiskStudents as ControllerMethod)).toEqual([
      'teacher',
      'super_admin',
    ])
  })

  it('does not grant designations to student self-service routes', () => {
    expect(rolesFor(UsersController.prototype.unregisterDevice as ControllerMethod)).toEqual(['student'])
    expect(designationsFor(UsersController.prototype.unregisterDevice as ControllerMethod)).toEqual([])
  })
})
