import type { SubjectLifecycle } from "./subject-lifecycle";
import type {
  ReportClassQuery,
  ReportClassRow,
  ReportOverview,
  ReportPage,
  ReportStudentQuery,
  ReportStudentRow,
} from "./report-insights";
import type {
  CreateRoomInput,
  Room,
  RoomAvailabilityQuery,
  RoomAvailabilityResult,
  RoomAvailabilityWindow,
  RoomAvailabilityWindowResult,
  RoomBooking,
  RoomStatusEntry,
  RoomSwapCandidate,
  RoomSwapRequest,
  UpdateRoomInput,
} from "./room";
import type {
  ClassDetailsInput,
  ClassDetailsView,
  MonitoringFormPreview,
  MonitoringFormSettingsInput,
} from "./monitoring-form";
import type {
  AttendanceImportAnalysis,
  AttendanceImportAnalyzeInput,
  AttendanceImportCapabilities,
  AttendanceImportCommitResult,
  AttendanceImportFileResult,
  AttendanceImportHistoryEntry,
  AttendanceImportPageReading,
  AttendanceImportPlan,
  AttendanceImportPreview,
  AttendanceImportUndoResult,
} from "./attendance-import";
import type {
  User,
  Student,
  Teacher,
  Subject,
  Section,
  EnrollCandidatePage,
  Session,
  SessionMode,
  AttendanceRecord,
  AttendanceSummary,
  AttendanceStatus,
  StudentDisputeReason,
  Enrollment,
  SectionRole,
  SectionRoleType,
  SessionPermission,
  ProofOfClass,
  QacSection,
  HostSessionState,
  HostStartInput,
  HostStartResult,
} from "./index";
import type { FakeGpsAttempt, RecordTimeline, ScanAttemptView } from "./attendance";
import type { LedgerLastCheck, LedgerVerifyResult } from "../utils/ledger";
import type {
  AdminOverview,
  AdminUserFilters,
  AdminUserPage,
  AssignableRole,
  CreateAdminInput,
  ServerStatusSnapshot,
  UpdateUserInput,
} from "./dashboard";
import type {
  AtRiskPage,
  AtRiskPageQuery,
  DisputePage,
  DisputePageQuery,
  ExcusePage,
  ExcusePageQuery,
  TermList,
} from "./list-filters";
import type {
  ProfessorSchedule,
  ScheduleClassInput,
  ScheduleMode,
  SchedulePreview,
  SchedulePreviewRequest,
  ScheduleProfessor,
  ScheduleSaveRequest,
  ScheduleSaveResult,
} from "./class-schedule";
import type {
  EnrollImportRequest,
  EnrollImportResult,
  EnrollImportRow,
  ImportJobStatus,
  StudentImportRequest,
  StudentImportResult,
} from "./bulk-import";
import type {
  AiCapabilities,
  AiChatSendInput,
  AiChatSendResult,
  AiChatThread,
  AiThreadSummary,
} from "./ai";
import type { AttendanceStanding } from "./standing";
import type {
  AppNotification,
  NotificationReadInput,
  PushTokenInput,
} from "./notification";
import type { StudentAtRisk, AtRiskReferral, ReferralStatus } from "./at-risk";
import type { MaintenanceStatus } from "./maintenance";
import type { ExcuseDecision, ExcuseReason } from "./attendance";
import type {
  CreateSystemReportInput,
  SystemReport,
  SystemReportFilters,
  SystemReportPage,
  SystemReportStats,
  UpdateSystemReportStatusInput,
} from "./system-report";
import type { PrivacyCenterSnapshot } from "./privacy";
import type { MfaBackupCodes, MfaEmailCodeResult, MfaSetupStart, MfaStatus } from "./mfa";
import type {
  ItAccountAction,
  ItAccountActionResult,
  ItAccountDetail,
  ItActivityPage,
  ItActivityQuery,
  ItOverview,
  ItAccountPage,
  ItAccountQuery,
  ItDiagnostics,
  ItSessionPage,
  ItSessionQuery,
} from "./it-operations";
import type {
  MeetingAttendanceReport,
  MeetingConnectionStatus,
  MeetingProvider,
  MeetingUploadInput,
} from "./meeting-attendance";

/**
 * Statuses `UpdateAttendanceStatusDto` and `CreateManualAttendanceDto` accept.
 * `excused` is only reachable through the excuse workflow, so a manual edit can
 * never produce a backend 400.
 */
export type EditableAttendanceStatus = Exclude<AttendanceStatus, "excused">;

/**
 * Statuses `ResolveDisputeDto.newStatus` accepts. A resolved dispute ends as a real decision, so the override
 * is narrower than a manual edit: only present, late or absent.
 */
export type ResolvableAttendanceStatus = Extract<
  AttendanceStatus,
  "present" | "late" | "absent"
>;

export interface CreateSubjectInput {
  name: string;
  code: string;
  description?: string;
}

export interface UpdateSubjectInput {
  name?: string;
  code?: string;
  description?: string;
}

export interface CreateTeacherInput {
  fullName: string;
  email: string;
  /** Optional. When omitted the server generates a temporary password and returns it once. */
  password?: string;
  department?: string;
}

export interface CreateStudentInput {
  fullName: string;
  studentId: string;
  email?: string;
  /** Optional. When omitted the server generates a temporary password and returns it once. */
  password?: string;
  program: string;
  yearLevel: number;
  /** Optional: the campus has no departments; the server defaults it to the course code. */
  department?: string;
}

export interface CreateTeacherResult extends Teacher {
  /** Present only when the server generated the credential; shown exactly once. */
  temporaryPassword?: string;
  /** When the temporary password stops working (super admin setting); null = never. Older servers omit it. */
  temporaryPasswordExpiresAt?: string | null;
}

export interface CreateStudentResult extends Student {
  /** Present only when the server generated the credential; shown exactly once. */
  temporaryPassword?: string;
  /** When the temporary password stops working (super admin setting); null = never. Older servers omit it. */
  temporaryPasswordExpiresAt?: string | null;
}

export interface ResetUserPasswordResult {
  message: string;
  userId: string;
  /** Present only when the server generated the credential; shown exactly once. */
  temporaryPassword?: string;
  /** When the temporary password stops working (super admin setting); null = never. Older servers omit it. */
  temporaryPasswordExpiresAt?: string | null;
}

export type EmergencyDeviceReleaseReason =
  "dead_battery" | "lost_or_damaged" | "borrowed_device" | "other";

export interface EmergencyDeviceReleaseInput {
  sectionId: string;
  reason: EmergencyDeviceReleaseReason;
  note?: string;
}

export interface EmergencyDeviceReleaseResult {
  user: User;
  clearedCooldown: boolean;
  /** Alias of `clearedCooldown`, named for the cooldown-focused release UI. */
  hadCooldown?: boolean;
  /** Whether the student had a device binding before the release. */
  hadBinding?: boolean;
  message: string;
}

export interface TeacherResetStudentPasswordResult {
  userId: string;
  /** Server-generated temporary password; shown exactly once. */
  temporaryPassword: string;
  /** When the temporary password stops working (super admin setting); null = never. Older servers omit it. */
  temporaryPasswordExpiresAt?: string | null;
  message: string;
}

export interface UnregisterDeviceResult {
  user: User;
  cooldownHours: number;
  cooldownUntil: string;
  message: string;
}

export interface UpdateContactsInput {
  /** Empty string clears the stored value. */
  contactEmail?: string;
  /** Empty string clears the stored value. */
  contactPhone?: string;
}

export interface DelegatedTeacherPermissions {
  canResetStudentPasswords: boolean;
  canEmergencyUnbindDevices: boolean;
}

export interface CreateSectionInput {
  subjectId: string;
  section: string;
  /** Campus program/course code (e.g. 'BSIT'); required by the web form. */
  course?: string;
  room: string;
  /** Catalog room link for the default room; the server writes `room` from it. */
  roomId?: string;
  schedule: {
    day: string;
    startTime: string;
    endTime: string;
    room?: string;
    roomId?: string;
  }[];
  semester: string;
}

export interface CreateSessionInput {
  sectionId: string;
  subjectName: string;
  date: string;
  startTime: string;
  endTime: string;
  room?: string;
  /** Catalog room link; the server writes `room` from it. */
  roomId?: string;
  mode?: SessionMode;
  /** Optional - set at QR generation time. Defaults to 15 if omitted. */
  qrValidityMinutes?: number;
  /** Optional - set at QR generation time. Defaults to 15 if omitted. */
  gracePeriodMinutes?: number;
  /** Online checkpoint timer defaults (60-3600 seconds: 1 to 60 minutes). */
  startQrValiditySeconds?: number;
  startGraceMinutes?: number;
  endQrValiditySeconds?: number;
  geofence?: { latitude: number; longitude: number; radiusMeters: number };
  teacherId: string;
  /** Confirms using a room another class is scheduled in then (the server audits it). */
  allowRoomOverlap?: boolean;
  /** Online classes only. */
  onlinePlatform?: string;
  meetingLink?: string;
  isRescheduled?: boolean;
  rescheduledFromDate?: string;
  originalScheduleTime?: string;
  originalRoom?: string;
}

export interface SubmitAttendanceResult {
  success: boolean;
  status: AttendanceStatus;
  reason?: string;
  message?: string;
}

/**
 * Payload of the `attendance:updated` session-room event. `studentName` is an
 * additive enrichment (F1 kiosk ticker); existing consumers keep working.
 */
export interface AttendanceUpdatedEvent {
  recordId: string;
  sessionId: string;
  sectionId: string;
  studentId: string;
  studentName?: string;
  status: string;
  timestamp: string;
}

export type ScanInputChannel = "camera" | "image" | "manual";

export interface DeviceSecurityEvidence {
  rootDetected?: boolean;
  hookDetected?: boolean;
  emulatorDetected?: boolean;
}

export interface ScanEvidenceInput {
  clientAttemptId: string;
  accuracyMeters?: number;
  locationCapturedAt?: string;
  mocked?: boolean;
  inputChannel: ScanInputChannel;
  deviceSecurity?: DeviceSecurityEvidence;
  /** Meeting PIN for online checkpoints; never persisted or logged server-side. */
  pin?: string;
}

/** Optional teacher activation evidence for in-person sessions (V4). Absent
 * coordinates keep today's behavior (offline-first activation); an off-campus
 * fix requires the explicit override flag. Online sessions must never send
 * coordinates (RA 10173 zero-GPS). */
export interface TeacherActivationLocation {
  latitude?: number;
  longitude?: number;
  override?: boolean;
}

export interface GenerateCheckpointQrInput {
  sessionId: string;
  checkpoint: "start" | "end";
  validitySeconds: number;
  graceMinutes?: number;
  regenerate?: boolean;
  /** Plaintext PIN, hashed locally; never transmitted. */
  pin?: string;
  teacherLocation?: TeacherActivationLocation;
}

export interface PrivacyNotice {
  version: string;
  url: string;
  summary: string;
}

export interface DisputeInput {
  recordId: string;
  reason: StudentDisputeReason;
  description: string;
}

export interface EnrollStudentInput {
  sectionId: string;
  studentId: string;
  studentName: string;
  /** The professor confirmed adding a student whose program is not the section's course. */
  allowDifferentProgram?: boolean;
}

export interface BulkSessionSlot {
  day: string;
  startTime: string;
  endTime: string;
}

export interface BulkSessionInput {
  sectionId: string;
  subjectName: string;
  startDate: string;
  endDate: string;
  /**
   * Slot-aware bulk creation: one entry per class meeting, each with its own
   * times. When present it overrides `daysOfWeek` + the global time pair.
   */
  slots?: BulkSessionSlot[];
  /** Legacy shape (still valid, still used by the Android composer). */
  daysOfWeek?: string[];
  startTime?: string;
  endTime?: string;
  room?: string;
  /** Catalog room link; the server writes `room` from it. */
  roomId?: string;
  mode?: SessionMode;
  /** Optional - set at QR generation time. Defaults to 15 if omitted. */
  qrValidityMinutes?: number;
  /** Optional - set at QR generation time. Defaults to 15 if omitted. */
  gracePeriodMinutes?: number;
  startQrValiditySeconds?: number;
  startGraceMinutes?: number;
  endQrValiditySeconds?: number;
  geofence?: { latitude: number; longitude: number; radiusMeters: number };
  teacherId: string;
  /** Confirms using a room another class is scheduled in at some of these times (the server audits it). */
  allowRoomOverlap?: boolean;
  /** Online classes only; the same meeting is used for every class created. */
  onlinePlatform?: string;
  meetingLink?: string;
}

export interface CalendarEvent {
  id: string;
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  room?: string;
  sectionId: string;
  subjectName: string;
  sectionName: string;
  type: "session" | "schedule";
  status?: "active" | "inactive" | "completed" | "moved";
  studentStatus?: "present" | "late" | "absent";
  attendanceCounts?: {
    present: number;
    late: number;
    absent: number;
    disputed: number;
  };
  teacherName?: string;
  subjectCode?: string;
  isRescheduled?: boolean;
  rescheduledFromDate?: string;
  rescheduledTo?: {
    date: string;
    startTime: string;
    endTime: string;
    room?: string;
  };
}

export interface AttendanceReportFilters {
  startDate?: string;
  endDate?: string;
  teacherId?: string;
  subjectId?: string;
  sectionId?: string;
  sessionId?: string;
  /** Admin-only department filter for institution-wide reports. */
  department?: string;
  /** Course (program code) filter; narrows within the caller's scope, never widens it. */
  course?: string;
  /** `current`, `all`, or a term key. */
  term?: string;
  /** Only face-to-face or only online classes. */
  mode?: SessionMode;
}

export interface AttendanceReportSummary extends AttendanceSummary {
  pending: number;
}

export interface AttendanceReport {
  range: { startDate: string; endDate: string };
  totals: {
    totalRecords: number;
    totalSessions: number;
    present: number;
    late: number;
    absent: number;
    pending: number;
    disputed: number;
    excused: number;
    incomplete: number;
  };
  summaries: AttendanceReportSummary[];
  /** The term the report was limited to, or null. Older servers send nothing. */
  appliedTerm?: string | null;
  /** The institution's required attendance rate. */
  thresholdPercent?: number;
}

export interface DashboardOverview {
  counts: {
    faculty: number;
    students: number;
    subjects: number;
    sections: number;
    sessionsToday: number;
    pendingDisputes: number;
  };
  trendRange: { startDate: string; endDate: string };
  /** The term the trends cover, when a term was asked for. */
  appliedTerm?: string | null;
  trends: Array<{
    date: string;
    present: number;
    late: number;
    absent: number;
    disputed: number;
    excused: number;
    incomplete: number;
  }>;
  recentAttendance: Array<{
    id: string;
    sessionId: string;
    sectionId: string;
    studentName: string;
    subjectName: string;
    timestamp: string;
    status: AttendanceStatus;
  }>;
  recentDisputes: Array<{
    id: string;
    sectionId: string;
    studentName: string;
    timestamp: string;
    disputeReason?: string;
  }>;
}

export type AuditOutcome = "initiated" | "succeeded" | "failed";

export type AuditSeverity = "critical" | "review" | "normal";

export interface AuditLogEntry {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: User["role"] | string;
  action: string;
  entityType: string;
  entityId?: string;
  outcome: AuditOutcome;
  ipAddress?: string;
  createdAt: string;
  /** What happened, in plain words. The fields below are absent from older servers. */
  summary?: string;
  /** The class, student, subject or room it was about. */
  context?: string;
  /** What changed, or why it was refused. */
  detail?: string;
  /** Highlighted entries: rules broken, and changes made by hand. */
  severity?: AuditSeverity;
  /** Why it is highlighted. */
  flag?: string;
  /** The website page of the thing it was about. */
  href?: string;
}

export interface AuditLogFilters {
  page?: number;
  pageSize?: number;
  search?: string;
  action?: string;
  /** A key of `AUDIT_CATEGORIES`. */
  category?: string;
  actorRole?: "student" | "teacher" | "super_admin";
  outcome?: AuditOutcome;
  startDate?: string;
  endDate?: string;
  /** `flagged` lists every highlighted entry; `critical` only rules broken. */
  highlight?: "flagged" | "critical";
  /** Also list sign-ins, student check-ins and other everyday use. */
  includeRoutine?: boolean;
}

export interface AuditLogPage {
  items: AuditLogEntry[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  /** Highlighted entries that match the other filters. */
  attention?: { critical: number; review: number };
}

export interface ApiClient {
  getPrivacyNotice(): Promise<PrivacyNotice>;
  acceptPrivacyConsent(version: string): Promise<User>;
  loginStudent(studentId: string, password?: string): Promise<User | null>;
  /**
   * Staff sign-in. When the account uses two-step sign-in the first call fails with `mfa_required`
   * (see `MfaChallenge`); call again with the same email and password plus `mfaCode`.
   */
  loginFaculty(email: string, password?: string, options?: { mfaCode?: string }): Promise<User | null>;
  logout(): Promise<void>;
  restoreSession(): Promise<User | null>;
  changePassword(
    currentPassword: string | undefined,
    newPassword: string,
  ): Promise<User>;
  getCurrentUser(): User | null;

  getSubjects(): Promise<Subject[]>;
  getArchivedSubjects(): Promise<Subject[]>;
  getSubjectLifecycle(id: string): Promise<SubjectLifecycle>;
  archiveSubject(id: string): Promise<SubjectLifecycle>;
  /** Cancels the pending erasure and brings the subject back. */
  restoreSubject(id: string): Promise<SubjectLifecycle>;
  getSubject(id: string): Promise<Subject>;
  createSubject(data: CreateSubjectInput): Promise<Subject>;
  /** Active subjects without sections — the catalog teachers pick from. */
  getSubjectCatalog(q?: string): Promise<Subject[]>;
  /** Institution super admin: lets every professor use a subject a professor created. */
  approveSubject(id: string): Promise<Subject>;
  updateSubject(id: string, data: UpdateSubjectInput): Promise<Subject>;

  // ── Room catalog + availability ──
  getRooms(): Promise<Room[]>;
  /** Status of every active room (or one room) for a candidate date/time window. */
  getRoomAvailability(query: RoomAvailabilityQuery): Promise<RoomAvailabilityResult[]>;
  /** Bulk preflight for bulk-session creation (≤40 windows). */
  checkRoomAvailability(
    windows: RoomAvailabilityWindow[],
    roomId?: string,
  ): Promise<RoomAvailabilityWindowResult[]>;
  /** What every room is doing right now. Administrators also see inactive rooms. */
  getRoomStatuses(): Promise<RoomStatusEntry[]>;
  getRoomSchedule(roomId: string, date: string): Promise<RoomBooking[]>;
  /** Classes in another room at an overlapping time that this class could swap rooms with. */
  getRoomSwapCandidates(sessionId: string): Promise<RoomSwapCandidate[]>;
  /** Pending requests (asked and received) plus recently answered ones. */
  getRoomSwaps(): Promise<RoomSwapRequest[]>;
  /** Asks the other professor to exchange rooms. Nothing changes until they accept. */
  requestRoomSwap(sessionId: string, targetSessionId: string): Promise<RoomSwapRequest>;
  /** Accept or decline a request made to me, or cancel one I made. */
  answerRoomSwap(requestId: string, action: "accept" | "decline" | "cancel"): Promise<RoomSwapRequest>;
  createRoom(data: CreateRoomInput): Promise<Room>;
  updateRoom(id: string, data: UpdateRoomInput): Promise<Room>;
  deleteRoom(id: string): Promise<void>;

  getAttendanceImportCapabilities(sectionId: string): Promise<AttendanceImportCapabilities>;
  /** Reads an Excel, CSV or PDF file. Nothing is stored. */
  readAttendanceImportFile(sectionId: string, file: Blob, fileName: string): Promise<AttendanceImportFileResult>;
  /** Sends one prepared page image for AI reading. */
  readAttendanceImportPage(
    sectionId: string,
    input: { imageDataUrl: string; pageNumber: number; noticeVersion: string },
  ): Promise<AttendanceImportPageReading>;
  analyzeAttendanceImport(sectionId: string, input: AttendanceImportAnalyzeInput): Promise<AttendanceImportAnalysis>;
  previewAttendanceImport(sectionId: string, plan: AttendanceImportPlan): Promise<AttendanceImportPreview>;
  saveAttendanceImport(
    sectionId: string,
    plan: AttendanceImportPlan,
    checksum: string,
  ): Promise<AttendanceImportCommitResult>;
  getAttendanceImports(sectionId: string): Promise<AttendanceImportHistoryEntry[]>;
  undoAttendanceImport(sectionId: string, importId: string): Promise<AttendanceImportUndoResult>;

  // ── Class and faculty monitoring forms ──
  getMonitoringForm(sectionId: string, month?: string): Promise<MonitoringFormPreview>;
  /** Saves the professor's printed name and the section's usual online meeting. */
  saveMonitoringFormSettings(sectionId: string, input: MonitoringFormSettingsInput): Promise<void>;
  getClassDetails(sessionId: string): Promise<ClassDetailsView>;
  saveClassDetails(sessionId: string, input: ClassDetailsInput): Promise<ClassDetailsView>;

  getSections(subjectId?: string): Promise<Section[]>;
  getSection(id: string): Promise<Section>;
  createSection(data: CreateSectionInput): Promise<Section>;
  getSectionStudents(
    sectionId: string,
  ): Promise<
    (Student & {
      attendance: {
        present: number;
        late: number;
        absent: number;
        disputed: number;
      };
    })[]
  >;
  getStudentSections(studentId: string): Promise<Section[]>;
  getStudentsForSection(sectionId: string): Promise<Student[]>;
  resetEnrollmentCode(sectionId: string): Promise<{ enrollmentCode: string }>;
  disableEnrollmentCode(sectionId: string): Promise<void>;
  removeStudentFromSection(
    sectionId: string,
    studentId: string,
  ): Promise<boolean>;
  getEnrollments(sectionId?: string): Promise<Enrollment[]>;
  enrollByCode(enrollmentCode: string): Promise<Enrollment>;

  getSessions(sectionId?: string): Promise<Session[]>;
  getSession(id: string): Promise<Session>;
  createSession(data: CreateSessionInput): Promise<Session>;
  generateQrCode(
    sessionId: string,
    validityMinutes: number,
    gracePeriodMinutes?: number,
    teacherLocation?: TeacherActivationLocation,
    /** `allowCodeEntry`: students may type or upload this class's QR code (face-to-face classes; signed into the QR). */
    options?: { allowCodeEntry?: boolean },
  ): Promise<Session>;
  generateCheckpointQrCode(input: GenerateCheckpointQrInput): Promise<Session>;
  endSession(sessionId: string): Promise<Session>;
  /** Moves a class that has not started yet; it is then labelled Rescheduled. */
  rescheduleSession(sessionId: string, data: RescheduleSessionInput): Promise<Session>;
  /** Cancels a class that has not started. The reason (5-300 characters) is required and audited. */
  cancelSession(sessionId: string, reason: string): Promise<{ id: string; cancelled: boolean }>;

  getAttendanceRecords(sessionId?: string): Promise<AttendanceRecord[]>;
  getAttendanceSummaries(teacherId?: string): Promise<AttendanceSummary[]>;
  getAttendanceReport(
    filters?: AttendanceReportFilters,
  ): Promise<AttendanceReport>;
  getProfessorCalendar(teacherId: string, startDate: string, endDate: string): Promise<CalendarEvent[]>;
  getReportOverview(filters?: AttendanceReportFilters): Promise<ReportOverview>;
  getReportClasses(
    filters?: AttendanceReportFilters,
    view?: ReportClassQuery,
  ): Promise<ReportPage<ReportClassRow>>;
  getReportStudents(
    filters?: AttendanceReportFilters,
    view?: ReportStudentQuery,
  ): Promise<ReportPage<ReportStudentRow>>;
  getDashboardOverview(
    filters?: Pick<AttendanceReportFilters, "startDate" | "endDate" | "term">,
  ): Promise<DashboardOverview>;
  getAdminOverview(): Promise<AdminOverview>;
  getServerStatus(): Promise<ServerStatusSnapshot>;
  getAttendanceForStudent(studentId: string): Promise<AttendanceRecord[]>;
  getStudentAttendanceForSection(
    studentId: string,
    sectionId: string,
  ): Promise<AttendanceRecord[]>;
  addAttendanceRecord(
    record: Omit<AttendanceRecord, "status"> & {
      status: EditableAttendanceStatus;
    },
  ): Promise<AttendanceRecord>;
  updateAttendanceStatus(
    recordId: string,
    status: EditableAttendanceStatus,
  ): Promise<AttendanceRecord>;
  submitScan(
    sessionId: string,
    studentId: string,
    studentName: string,
    lat: number | null,
    lon: number | null,
    deviceId: string,
    qrToken: string,
    scannedAt?: string,
    evidence?: ScanEvidenceInput,
    pin?: string,
  ): Promise<AttendanceRecord | { error: string }>;
  checkAttendance(
    sessionId: string,
    studentId: string,
    lat: number | null,
    lon: number | null,
    qrToken?: string,
    scannedAt?: string,
    pin?: string,
  ): Promise<SubmitAttendanceResult>;

  getDisputedRecords(
    sessionId?: string,
    filters?: { search?: string; status?: "pending" | "resolved" | "all" },
  ): Promise<AttendanceRecord[]>;
  resolveDispute(
    recordId: string,
    resolution: "accept" | "reject" | "override",
    newStatus?: ResolvableAttendanceStatus,
  ): Promise<AttendanceRecord>;
  submitDispute(data: DisputeInput): Promise<AttendanceRecord>;

  // ── Forensics (F8/F9) ──
  getScanAttempts(sessionId?: string): Promise<ScanAttemptView[]>;
  /** The short class code a student typed (`K7MQ-2XPA`), turned back into the class's QR text. Needs internet. */
  resolveClassCode(code: string): Promise<{ token: string }>;
  /** Refused check-ins from phones faking their location, across the professor's classes (newest first). */
  getFakeGpsAttempts(): Promise<FakeGpsAttempt[]>;
  getRecordTimeline(recordId: string): Promise<RecordTimeline>;
  verifyLedger(): Promise<LedgerVerifyResult>;
  /** The latest tamper check, or null when none has run. */
  getLastLedgerCheck(): Promise<LedgerLastCheck | null>;

  // ── Excuses (Wave 4) ──
  requestExcuse(
    recordId: string,
    input: { reason: ExcuseReason; description: string; evidenceData?: string },
  ): Promise<AttendanceRecord>;
  listExcuses(filters?: {
    status?: "requested" | "approved" | "rejected";
    sectionId?: string;
    startDate?: string;
    endDate?: string;
  }): Promise<AttendanceRecord[]>;
  decideExcuse(
    recordId: string,
    decision: ExcuseDecision,
    note?: string,
  ): Promise<AttendanceRecord>;

  // ── Class schedules uploaded by the office (re-evaluation plan, section 5) ──
  getScheduleMode(): Promise<ScheduleMode>;
  getScheduleProfessors(term?: string): Promise<ScheduleProfessor[]>;
  getProfessorSchedule(teacherId: string, term?: string): Promise<ProfessorSchedule>;
  previewClassSchedule(request: SchedulePreviewRequest): Promise<SchedulePreview>;
  saveClassSchedule(request: ScheduleSaveRequest): Promise<ScheduleSaveResult>;
  addScheduledClass(input: ScheduleClassInput): Promise<ScheduleSaveResult>;
  editScheduledClass(
    sectionId: string,
    input: ScheduleClassInput,
  ): Promise<ScheduleSaveResult>;
  removeScheduledClass(sectionId: string): Promise<{ message: string }>;

  // ── Filtered lists (re-evaluation plan, section 6) ──
  getTerms(): Promise<TermList>;
  getAtRiskPage(query?: AtRiskPageQuery): Promise<AtRiskPage>;
  getDisputePage(query?: DisputePageQuery): Promise<DisputePage>;
  getExcusePage(query?: ExcusePageQuery): Promise<ExcusePage>;

  // ── At-risk oversight (Wave 4) ──
  getAtRiskStudents(filters?: {
    sectionId?: string;
    course?: string;
    limit?: number;
  }): Promise<StudentAtRisk[]>;

  // ── At-risk referrals / CHED notice (F5, WF-LD7) ──
  generateAtRiskReferral(input: {
    studentId: string;
    sectionId: string;
    note?: string;
  }): Promise<AtRiskReferral>;
  getAtRiskReferrals(filters?: { status?: ReferralStatus; sectionId?: string }): Promise<AtRiskReferral[]>;
  updateAtRiskReferral(id: string, input: { status: ReferralStatus; note?: string }): Promise<AtRiskReferral>;

  // ── Notifications (Wave 4) ──
  getNotifications(filters?: {
    unreadOnly?: boolean;
    limit?: number;
  }): Promise<AppNotification[]>;
  getUnreadNotificationCount(): Promise<number>;
  markNotificationsRead(input?: NotificationReadInput): Promise<number>;
  registerPushToken(input: PushTokenInput): Promise<boolean>;

  getStudents(): Promise<Student[]>;
  getStudent(id: string): Promise<Student>;
  getTeachers(): Promise<Teacher[]>;
  getUsers(filters?: AdminUserFilters): Promise<AdminUserPage>;
  updateUser(id: string, input: UpdateUserInput): Promise<User>;
  changeUserRole(id: string, role: AssignableRole): Promise<User>;
  createAdmin(input: CreateAdminInput): Promise<User>;
  createTeacher(data: CreateTeacherInput): Promise<CreateTeacherResult>;
  createStudent(data: CreateStudentInput): Promise<CreateStudentResult>;
  resetUserPassword(
    id: string,
    password?: string,
  ): Promise<ResetUserPasswordResult>;
  setUserStatus(id: string, isActive: boolean): Promise<User>;

  // ── Two-step sign-in (staff) ──
  getMfaStatus(): Promise<MfaStatus>;
  startMfaSetup(): Promise<MfaSetupStart>;
  /** Confirms the setup with a code from the app; returns the one-time backup codes. */
  enableMfa(code: string): Promise<MfaBackupCodes>;
  disableMfa(code: string): Promise<MfaStatus>;
  regenerateMfaBackupCodes(code: string): Promise<MfaBackupCodes>;
  /** During sign-in: email a code to the account (needs the `mfaToken` from the `mfa_required` answer). */
  requestMfaEmailCode(mfaToken: string): Promise<MfaEmailCodeResult>;
  /** Super admin: clear another staff account's two-step sign-in (lost phone). Signs that account out. */
  resetUserMfa(id: string, reason: string): Promise<User>;

  // ── IT coordinator operations (designation `it_operations`; super admins too) ──
  getItAccounts(query?: ItAccountQuery): Promise<ItAccountPage>;
  runItAccountAction(id: string, action: ItAccountAction, reason: string): Promise<ItAccountActionResult>;
  getItSessions(query?: ItSessionQuery): Promise<ItSessionPage>;
  endItSession(id: string, reason: string): Promise<{ ended: boolean }>;
  getItDiagnostics(): Promise<ItDiagnostics>;
  getItOverview(): Promise<ItOverview>;
  getItAccount(id: string): Promise<ItAccountDetail>;
  getItActivity(query?: ItActivityQuery): Promise<ItActivityPage>;
  getMeetingReports(sessionId: string): Promise<MeetingAttendanceReport[]>;
  uploadMeetingReport(sessionId: string, input: MeetingUploadInput): Promise<MeetingAttendanceReport>;
  fetchMeetingReport(sessionId: string): Promise<MeetingAttendanceReport>;
  deleteMeetingReport(reportId: string): Promise<{ deleted: boolean }>;
  getMeetingConnections(): Promise<MeetingConnectionStatus[]>;
  connectMeetingAccount(provider: MeetingProvider): Promise<{ authorizeUrl: string }>;
  disconnectMeetingAccount(provider: MeetingProvider): Promise<{ disconnected: boolean }>;

  // ── Account governance (GOV) ──
  teacherResetStudentPassword(
    studentId: string,
    sectionId: string,
  ): Promise<TeacherResetStudentPasswordResult>;
  emergencyReleaseDevice(
    studentId: string,
    input: EmergencyDeviceReleaseInput,
  ): Promise<EmergencyDeviceReleaseResult>;
  unregisterDevice(deviceId: string): Promise<UnregisterDeviceResult>;
  updateContacts(input: UpdateContactsInput): Promise<User>;

  // ── System issue & feedback reporting (SR) ──
  createSystemReport(input: CreateSystemReportInput): Promise<SystemReport>;
  getMySystemReports(): Promise<SystemReport[]>;
  getSystemReports(
    filters?: SystemReportFilters,
    options?: { signal?: AbortSignal },
  ): Promise<SystemReportPage>;
  getSystemReportStats(): Promise<SystemReportStats>;
  getSystemReport(id: string): Promise<SystemReport>;
  updateSystemReportStatus(
    id: string,
    input: UpdateSystemReportStatusInput,
  ): Promise<SystemReport>;

  // ── Bulk import ──
  importStudents(data: StudentImportRequest): Promise<StudentImportResult>;
  getStudentImportJob(jobId: string): Promise<ImportJobStatus>;
  previewEnrollImport(
    sectionId: string,
    rows: EnrollImportRow[],
  ): Promise<EnrollImportResult>;
  importSectionEnrollments(
    sectionId: string,
    data: EnrollImportRequest,
  ): Promise<EnrollImportResult>;
  getSettings(): Promise<{ key: string; value: string; updatedAt: string }[]>;
  setSetting(
    key: string,
    value: string,
  ): Promise<{ key: string; value: string; updatedAt: string }>;
  /** Public maintenance snapshot (no auth required; safe before login). */
  getMaintenanceStatus(): Promise<MaintenanceStatus>;
  getAuditLogs(filters?: AuditLogFilters): Promise<AuditLogPage>;
  getMyAttendance(studentId: string): Promise<AttendanceRecord[]>;
  getMySubjects(studentId: string): Promise<Subject[]>;

  getSectionSessions(sectionId: string): Promise<Session[]>;

  assignSectionRole(
    sectionId: string,
    studentId: string,
    role: SectionRoleType,
  ): Promise<SectionRole>;
  removeSectionRole(
    sectionId: string,
    studentId: string,
    role: SectionRoleType,
  ): Promise<boolean>;
  getSectionRoles(sectionId: string): Promise<SectionRole[]>;
  getStudentRoles(studentId: string): Promise<SectionRole[]>;

  /**
   * Lets a section president create and start up to `sessionLimit` sessions
   * (default 1) within `durationHours` (default 24).
   */
  grantSessionPermission(
    sectionId: string,
    studentId: string,
    durationHours?: number,
    sessionLimit?: number,
  ): Promise<SessionPermission>;

  /** President only: their session's controls and live list. */
  getHostSession(sessionId: string): Promise<HostSessionState>;
  startHostSession(sessionId: string, input: HostStartInput): Promise<HostStartResult>;
  endHostSession(sessionId: string): Promise<HostSessionState>;
  /** The signed-in student's QAC sections with today's classes. */
  getMyQacSections(): Promise<QacSection[]>;
  revokeSessionPermission(
    sectionId: string,
    studentId: string,
  ): Promise<boolean>;
  checkSessionPermission(
    sectionId: string,
    studentId: string,
  ): Promise<boolean>;
  getActiveSessionPermissions(sectionId: string): Promise<SessionPermission[]>;

  uploadProofOfClass(data: {
    sectionId: string;
    sessionId: string;
    photoData: string;
    description?: string;
    uploadedBy: string;
    uploadedByStudentName: string;
  }): Promise<ProofOfClass>;
  getProofsOfClass(sessionId: string): Promise<ProofOfClass[]>;
  deleteProofOfClass(proofId: string): Promise<boolean>;

  enrollStudent(data: EnrollStudentInput): Promise<boolean>;
  /** Students not yet in the section whose name, number or email matches (at least 2 characters). */
  getEnrollCandidates(sectionId: string, query: string, options?: { signal?: AbortSignal }): Promise<EnrollCandidatePage>;
  getCalendarEvents(
    userId: string,
    startDate: string,
    endDate: string,
  ): Promise<CalendarEvent[]>;
  createBulkSessions(data: BulkSessionInput): Promise<Session[]>;
  exportAttendanceCsv(filters?: AttendanceReportFilters): Promise<string>;
  search(
    query: string,
  ): Promise<{ students: Student[]; sections: Section[]; sessions: Session[] }>;

  // ── AI assistant (AI0) ──
  getAiCapabilities(): Promise<AiCapabilities>;
  /** Records that the signed-in person accepted this version of the AI terms. */
  acceptAiTerms(version: string): Promise<AiCapabilities>;
  sendAiChatMessage(data: AiChatSendInput): Promise<AiChatSendResult>;
  getAiThread(threadId: string): Promise<AiChatThread>;
  listAiThreads(): Promise<AiThreadSummary[]>;
  deleteAiThread(threadId: string): Promise<boolean>;

  // ── Standing evaluation (AI4) ──
  getMyStanding(): Promise<AttendanceStanding[]>;

  // ── RA 10173 privacy center (F6, IT-suite) ──
  getPrivacyCenter(): Promise<PrivacyCenterSnapshot>;
}

export interface RescheduleSessionInput {
  date: string;
  startTime: string;
  endTime: string;
  room?: string;
  /** Catalog room link; the server writes `room` from it. */
  roomId?: string;
  /** Confirms using a room another class is scheduled in then (the server audits it). */
  allowRoomOverlap?: boolean;
}
