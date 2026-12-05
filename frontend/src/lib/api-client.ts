import {
  classifyAttendanceSyncError,
  createSimulatedNetworkOutage,
  decodeTokenPayload,
  getRecentCampusDateRange,
  haversineDistance,
  isOutageArmed,
  isWithinGeofence,
  signQRToken,
  verifyQRToken,
  verifyActivatedQrToken,
  originalQrToken,
  parseActivatedQrProof,
  hashMeetingPin,
  verifyMeetingPin,
  type ItAccountAction,
  type ItAccountActionResult,
  type ItAccountPage,
  type ItAccountQuery,
  type ItAccountDetail,
  type ItActivityPage,
  type ItActivityQuery,
  type ItOverview,
  type MeetingAttendanceReport,
  type MeetingConnectionStatus,
  type MeetingProvider,
  type MeetingUploadInput,
  type ItDiagnostics,
  type ItSessionPage,
  type ItSessionQuery,
  type MfaBackupCodes,
  type MfaEmailCodeResult,
  type MfaMethod,
  type MfaSetupStart,
  type MfaStatus,
  type AttendanceImportAnalysis,
  type AttendanceImportAnalyzeInput,
  type AttendanceImportCapabilities,
  type AttendanceImportCommitResult,
  type AttendanceImportFileResult,
  type AttendanceImportHistoryEntry,
  type AttendanceImportPageReading,
  type AttendanceImportPlan,
  type AttendanceImportPreview,
  type AttendanceImportUndoResult,
  type User,
  type Subject,
  type Section,
  type Session,
  type AttendanceRecord,
  type AttendanceSummary,
  type AttendanceStatus,
  type EditableAttendanceStatus,
  type ResolvableAttendanceStatus,
  type Student,
  type Teacher,
  type Enrollment,
  type StudentDisputeReason,
  type SectionRole,
  type SectionRoleType,
  type SessionPermission,
  type HostSessionState,
  type HostStartInput,
  type HostStartResult,
  type ProofOfClass,
  type QacSection,
  type CalendarEvent,
  type CreateSubjectInput,
  type UpdateSubjectInput,
  type CreateRoomInput,
  type Room,
  type RoomAvailabilityQuery,
  type RoomAvailabilityResult,
  type RoomAvailabilityWindow,
  type RoomAvailabilityWindowResult,
  type RoomBooking,
  type RoomSwapCandidate,
  type RoomSwapRequest,
  type RoomStatusEntry,
  type UpdateRoomInput,
  hasCheckedIn,
  type RescheduleSessionInput,
  type SubjectLifecycle,
  type CreateSectionInput,
  type CreateSessionInput,
  type SubmitAttendanceResult,
  type EnrollStudentInput,
  type BulkSessionInput,
  type CreateTeacherInput,
  type CreateStudentInput,
  type ResetUserPasswordResult,
  type ScanEvidenceInput,
  type AttendanceReport,
  type AttendanceReportFilters,
  type ReportClassQuery,
  type ReportClassRow,
  type ReportOverview,
  type ReportPage,
  type ReportStudentQuery,
  type ReportStudentRow,
  type DashboardOverview,
  type ApiClient,
  type InstitutionBranding,
  type PrivacyNotice,
  type AuditLogFilters,
  type AuditLogPage,
  type StudentImportRequest,
  type StudentImportResult,
  type ImportJobStatus,
  type EnrollImportRequest,
  type EnrollImportResult,
  type EnrollImportRow,
  type AdminOverview,
  type AdminUserFilters,
  type AtRiskPage,
  type AtRiskPageQuery,
  type DisputePage,
  type DisputePageQuery,
  type ExcusePage,
  type ExcusePageQuery,
  type TermList,
  type ProfessorSchedule,
  type ScheduleClassInput,
  type ScheduleMode,
  type SchedulePreview,
  type SchedulePreviewRequest,
  type ScheduleProfessor,
  type ScheduleSaveRequest,
  type ScheduleSaveResult,
  type AdminUserPage,
  type AssignableRole,
  type CreateAdminInput,
  type ServerStatusSnapshot,
  type UpdateUserInput,
  type AiCapabilities,
  type AiChatSendInput,
  type AiChatSendResult,
  type AiChatThread,
  type AiThreadSummary,
  type AttendanceStanding,
  type AppNotification,
  type NotificationReadInput,
  type PushTokenInput,
  type StudentAtRisk,
  type AtRiskReferral,
  type ReferralStatus,
  type ExcuseDecision,
  type ExcuseReason,
  type CreateTeacherResult,
  type CreateStudentResult,
  type TeacherResetStudentPasswordResult,
  type EmergencyDeviceReleaseInput,
  type EmergencyDeviceReleaseResult,
  type UnregisterDeviceResult,
  type UpdateContactsInput,
  type SystemReport,
  type SystemReportFilters,
  type SystemReportPage,
  type SystemReportStats,
  type CreateSystemReportInput,
  type UpdateSystemReportStatusInput,
  type GenerateCheckpointQrInput,
  type TeacherActivationLocation,
  type MaintenanceStatus,
  type ScanAttemptView,
  type FakeGpsAttempt,
  type EnrollCandidatePage,
  type RecordTimeline,
  type LedgerLastCheck,
  type LedgerVerifyResult,
  type PrivacyCenterSnapshot,
  type ClassDetailsInput,
  type ClassDetailsView,
  type MonitoringFormPreview,
  type MonitoringFormSettingsInput,
} from "@polycheck/shared";
import {
  getOrCreateTeacherSigningKey,
  isSigningKeyProvisioned,
  markSigningKeyProvisioned,
} from "./signing-key";
import { API_BASE } from "./api-config";
import { getOrCreateWebInstallationId } from "./device-id";
import {
  cacheAttendanceRecords,
  cacheRoster,
  cacheSections,
  cacheSessions,
  removeCachedSession,
  cacheSubjects,
  drainOfflineQueue,
  enqueueOfflineOperation,
  getCachedAttendanceForSession,
  getCachedAttendanceRecords,
  getCachedRoster,
  getCachedSection,
  getCachedSections,
  getCachedSession,
  getCachedSessions,
  getCachedSessionsSavedAt,
  getCachedSubjects,
  getEnrolledSectionIds,
  getPendingSyncCount,
  getServerClockOffset,
  initializeOfflineStore,
  persistOfflineStorage,
  removeCachedAttendanceLeg,
  removeCachedRecord,
  replaceCachedAttendanceForStudent,
  setEnrolledSectionIds,
  setOfflineOwner,
  setPreparedAt,
  setServerClockOffset,
  wipeOfflineStore,
} from "./offline/store";
import type { OfflineOperationKind } from "./offline/db";
import { clearApiCache } from "./pwa/register-sw";

const STORAGE_KEY = "polycheck-user";
const REQUEST_TIMEOUT_MS = 15_000;
/** Checking the sign-in on a page load, when an account is already saved on this device. */
const RESTORE_TIMEOUT_MS = 6_000;
/** A list screen that already shows a saved copy stops waiting sooner. */
const SESSION_LIST_TIMEOUT_MS = 5_000;

export interface SessionListData {
  sessions: Session[];
  subjects: Subject[];
  sections: Section[];
  /** When this copy was saved (or fetched). */
  savedAt: string | null;
}
const EXPORT_TIMEOUT_MS = 30_000;

/**
 * Mirrors the backend web scan policy (`MAX_WEB_LOCATION_ACCURACY_METERS`).
 * The older 50 m client cap silently rejected every indoor scan the server
 * would have accepted.
 */
const WEB_MAX_LOCATION_ACCURACY_METERS = 500;

/** Shown before a user-initiated logout would discard unsynced check-ins. */
export function formatPendingQueueLogoutWarning(pendingCount: number): string {
  return pendingCount === 1
    ? "1 check-in has not been synced to the server. Sign out and discard it?"
    : `${pendingCount} check-ins have not been synced to the server. Sign out and discard them?`;
}

export interface LogoutOptions {
  armDeviceCooldown?: boolean;
  /**
   * Set only after the user explicitly confirmed discarding unsynced evidence.
   * Ignored for programmatic termination (`armDeviceCooldown: false`), which
   * always keeps the queue so the next login can drain it.
   */
  discardOfflineQueue?: boolean;
}

export interface LogoutOutcome {
  /** False only when a caller-supplied confirm declined the logout. */
  loggedOut: boolean;
  pendingSyncCount: number;
  /** True when unsynced queue rows and their keys survived the logout. */
  queuePreserved: boolean;
}

/**
 * One occupied occurrence inside a `409 room_conflict` body (W5/D-B). Shape
 * mirrors the backend `RoomConflict`; the class forms list them in the
 * "room is reserved" dialog.
 */
export interface RoomOverlapConflict {
  roomId: string;
  roomCode: string;
  date: string;
  startTime: string;
  endTime: string;
  subjectName: string;
  sectionLabel: string;
  teacherName: string;
  live: boolean;
  sectionId: string;
}

export class ApiHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly remainingMinutes?: number,
    readonly distanceMeters?: number,
    readonly allowedDistanceMeters?: number,
    readonly canRequestOverride?: boolean,
    readonly estimatedEnd?: string,
    readonly remainingSeconds?: number,
    readonly activeDeviceKind?: "mobile" | "web" | null,
    readonly activeSessionLastActiveAt?: string,
    /** Parsed 409 `room_conflict` body (W5); absent on every other error. */
    readonly conflicts?: RoomOverlapConflict[],
    /** 401 `mfa_required`: what the second sign-in step needs. */
    readonly mfa?: MfaChallengeInfo,
  ) {
    super(message);
    this.name = "ApiHttpError";
  }
}

/** The second step of a staff sign-in, from a 401 `mfa_required` answer. */
export interface MfaChallengeInfo {
  token: string;
  methods: MfaMethod[];
  emailHint?: string;
}

function parseMfaChallenge(err: Record<string, unknown>): MfaChallengeInfo | undefined {
  if (err.code !== "mfa_required" || typeof err.mfaToken !== "string") return undefined;
  const methods = Array.isArray(err.mfaMethods)
    ? (err.mfaMethods.filter((m) => m === "totp" || m === "backup_code" || m === "email") as MfaMethod[])
    : ["totp" as const];
  return {
    token: err.mfaToken,
    methods,
    ...(typeof err.emailHint === "string" ? { emailHint: err.emailHint } : {}),
  };
}

function itQuery(query: object): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query as Record<string, unknown>)) {
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

/** Re-reads the profile so `mfaEnabled` / `mfaSetupRequired` follow a change without a reload. */
async function refreshProfileAfterMfaChange(): Promise<void> {
  try {
    const user = await get<User>("/auth/me");
    currentUser = user;
    saveUser(user);
  } catch {
    /* The next session check picks it up. */
  }
}

export function isAuthRejection(error: unknown): error is ApiHttpError {
  return (
    error instanceof ApiHttpError &&
    (error.status === 401 || error.status === 403)
  );
}

function loadUser(): User | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as User;
  } catch {
    return null;
  }
}

/**
 * WEB-13: `restoreSession` polls every 60 s (SessionGuard). It used to persist
 * and dispatch `polycheck-auth-changed` on every poll, handing every listener a
 * brand-new object identity - which refetched the fully paginated users
 * console once a minute. An identical revalidation reuses the cached object and
 * emits nothing.
 *
 * The comparison is a stable (key-sorted) deep equality rather than a
 * hand-picked field list: any field whose value actually changed must reach
 * consumers (department/scope changes gate navigation, delegated permissions
 * gate buttons, consent fields gate the consent wall), while a byte-identical
 * profile - the normal 60 s poll - must not.
 */
function stableProfileKey(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableProfileKey).join(",")}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${stableProfileKey(record[key])}`)
    .join(",")}}`;
}

export function isSameProfile(a: User | null, b: User | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return stableProfileKey(a) === stableProfileKey(b);
}

function saveUser(user: User | null) {
  if (typeof window === "undefined") return;
  try {
    if (user) localStorage.setItem(STORAGE_KEY, JSON.stringify(user));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* Storage may be blocked; in-memory auth state is still authoritative. */
  }
  try {
    // Auth consumers must be notified even when privacy settings or a storage
    // quota error prevented persistence. In particular, a 401 must immediately
    // unmount protected content based on the in-memory currentUser value.
    window.dispatchEvent(new Event("polycheck-auth-changed"));
  } catch {
    /* A non-browser test shim may not implement dispatchEvent. */
  }
}

/** Persist refreshed fields without telling listeners (no identity change). */
function persistProfileSilently(user: User): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(user));
  } catch {
    /* Storage may be blocked; the cached object still serves this tab. */
  }
}

let currentUser: User | null = loadUser();

// `auth:session-replaced` is broadcast to the whole user room, including the
// browser that just performed the replacement login — and the WebSocket event
// can beat the login's own HTTP response on the wire (so a probe fired too
// early would still carry the pre-login cookie). Only an in-flight login
// mutes the monitor's destructive path; once the login response completed the
// fresh cookie is applied and a probe is authoritative.
let loginStartedAt = 0;

function noteLoginStarted() {
  loginStartedAt = Date.now();
}

function clearLoginInFlight() {
  loginStartedAt = 0;
}

export function isOwnLoginInFlight(now = Date.now()): boolean {
  return loginStartedAt > 0 && now - loginStartedAt < 30_000;
}

function recentDateRange(days = 30) {
  return getRecentCampusDateRange(days);
}

/**
 * Screens with a term filter mean what they show: "All dates" must not become the last 30 days.
 * The server then covers the whole report range. Calls without a term keep the recent default.
 */
function reportQuery(filters: AttendanceReportFilters) {
  const fallback = filters.term ? {} : recentDateRange();
  return { ...fallback, ...filters };
}

function queryPath(
  path: string,
  values: Record<string, string | number | undefined>,
) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values))
    if (value !== undefined && value !== "") params.set(key, String(value));
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

async function authHeaders(): Promise<Record<string, string>> {
  return { "Content-Type": "application/json" };
}

/**
 * When the last request failed for lack of a connection. While it is recent, reads give up after a few seconds
 * instead of fifteen, so a weak or dead connection falls back to the saved copy quickly. Any answer from the server
 * clears it.
 */
let lastNetworkFailureAt = 0;
const SHAKY_WINDOW_MS = 30_000;
const SHAKY_READ_TIMEOUT_MS = 4_000;

/** True while the connection has just failed (or the browser says it is offline). */
export function connectionLooksDown(): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  return Date.now() - lastNetworkFailureAt < SHAKY_WINDOW_MS;
}

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init?: RequestInit,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<Response> {
  // F7 outage simulator killswitch — every request path begins here.
  if (isOutageArmed()) throw createSimulatedNetworkOutage();
  // The browser already knows there is no network: fail at once so the caller uses its saved copy or queue.
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    lastNetworkFailureAt = Date.now();
    throw new TypeError("You are offline.");
  }
  const isRead = !init?.method || init.method.toUpperCase() === "GET";
  const shaky = Date.now() - lastNetworkFailureAt < SHAKY_WINDOW_MS;
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(
    () => {
      timedOut = true;
      controller.abort();
    },
    isRead && shaky ? Math.min(timeoutMs, SHAKY_READ_TIMEOUT_MS) : timeoutMs,
  );
  const externalSignal = init?.signal;
  const forwardAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener("abort", forwardAbort, { once: true });
  }
  try {
    const response = await fetch(input, { ...init, signal: controller.signal });
    lastNetworkFailureAt = 0;
    return response;
  } catch (error) {
    // A page closing (its own abort) says nothing about the connection; a timeout or a refused connection does.
    const externalTimeout = (externalSignal?.reason as { name?: string } | undefined)?.name === "TimeoutError";
    if (timedOut || externalTimeout || !externalSignal?.aborted) lastNetworkFailureAt = Date.now();
    throw error;
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener("abort", forwardAbort);
  }
}

async function handleResponse<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    if (res.status === 401) {
      currentUser = null;
      saveUser(null);
    }
    // Two-step sign-in must be set up first: flag the cached profile so the session guard shows the setup
    // screen instead of a page full of refusals.
    if (res.status === 403 && err.code === "mfa_setup_required" && currentUser && !currentUser.mfaSetupRequired) {
      currentUser = { ...currentUser, mfaSetupRequired: true };
      saveUser(currentUser);
    }
    const message = Array.isArray(err.message)
      ? err.message.join(". ")
      : err.message;
    const code = typeof err.code === "string" ? err.code : undefined;
    const remainingMinutes =
      typeof err.remainingMinutes === "number"
        ? err.remainingMinutes
        : undefined;
    const distanceMeters =
      typeof err.distanceMeters === "number" ? err.distanceMeters : undefined;
    const allowedDistanceMeters =
      typeof err.allowedDistanceMeters === "number"
        ? err.allowedDistanceMeters
        : undefined;
    const canRequestOverride =
      typeof err.canRequestOverride === "boolean"
        ? err.canRequestOverride
        : undefined;
    const estimatedEnd =
      typeof err.estimatedEnd === "string" ? err.estimatedEnd : undefined;
    const remainingSeconds =
      typeof err.remainingSeconds === "number"
        ? err.remainingSeconds
        : undefined;
    const activeDeviceKind =
      err.activeDeviceKind === "mobile" || err.activeDeviceKind === "web"
        ? err.activeDeviceKind
        : err.activeDeviceKind === null
          ? null
          : undefined;
    const activeSessionLastActiveAt =
      typeof err.activeSessionLastActiveAt === "string"
        ? err.activeSessionLastActiveAt
        : undefined;
    // 409 room_conflict (W5): the reservations in the way ride the error body so
    // the dialog can say who has the room and when.
    const conflicts = Array.isArray(err.conflicts)
      ? (err.conflicts as RoomOverlapConflict[])
      : undefined;
    // Maintenance is a cross-cutting state, not a page-local error: publish it
    // before throwing so the global overlay can render even when the caller
    // catches and ignores the failure.
    if (
      res.status === 503 &&
      code === "system_maintenance" &&
      typeof window !== "undefined"
    ) {
      try {
        window.dispatchEvent(
          new CustomEvent("polycheck-maintenance", {
            detail: { message: message || "", estimatedEnd },
          }),
        );
      } catch {
        /* dispatchEvent may be unavailable in non-browser test shims */
      }
    }
    throw new ApiHttpError(
      message || "Request failed",
      res.status,
      code,
      remainingMinutes,
      distanceMeters,
      allowedDistanceMeters,
      canRequestOverride,
      estimatedEnd,
      remainingSeconds,
      activeDeviceKind,
      activeSessionLastActiveAt,
      conflicts,
    );
  }
  return res.json();
}

async function get<T>(path: string, signal?: AbortSignal, cache?: RequestCache): Promise<T> {
  const res = await fetchWithTimeout(`${API_BASE}${path}`, {
    headers: await authHeaders(),
    credentials: "include",
    signal,
    ...(cache ? { cache } : {}),
  });
  return handleResponse<T>(res);
}

async function post<T>(
  path: string,
  body?: unknown,
  idempotencyKey?: string,
): Promise<T> {
  const res = await fetchWithTimeout(`${API_BASE}${path}`, {
    method: "POST",
    credentials: "include",
    headers: {
      ...(await authHeaders()),
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return handleResponse<T>(res);
}

/** For requests that legitimately take long: reading a file, AI reading, saving an import. */
async function postSlow<T>(path: string, body: unknown, timeoutMs: number): Promise<T> {
  const multipart = typeof FormData !== "undefined" && body instanceof FormData;
  const res = await fetchWithTimeout(
    `${API_BASE}${path}`,
    {
      method: "POST",
      credentials: "include",
      // The browser writes the multipart boundary itself.
      headers: multipart ? {} : await authHeaders(),
      body: multipart ? body : JSON.stringify(body),
    },
    timeoutMs,
  );
  return handleResponse<T>(res);
}

const importPath = (sectionId: string, action: string) =>
  `/attendance-import/${encodeURIComponent(sectionId)}/${action}`;

async function patch<T>(
  path: string,
  body?: unknown,
  idempotencyKey?: string,
): Promise<T> {
  const res = await fetchWithTimeout(`${API_BASE}${path}`, {
    method: "PATCH",
    credentials: "include",
    headers: {
      ...(await authHeaders()),
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return handleResponse<T>(res);
}

async function put<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetchWithTimeout(`${API_BASE}${path}`, {
    method: "PUT",
    credentials: "include",
    headers: await authHeaders(),
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return handleResponse<T>(res);
}

async function del<T>(path: string): Promise<T> {
  const res = await fetchWithTimeout(`${API_BASE}${path}`, {
    method: "DELETE",
    credentials: "include",
    headers: await authHeaders(),
  });
  return handleResponse<T>(res);
}

/**
 * No usable answer from the server: no connection, a timeout, or the proxy saying the server is down. A
 * maintenance answer is a real answer (the maintenance screen shows), and so is any other server error.
 */
function serverUnreachable(error: unknown): boolean {
  if (!(error instanceof ApiHttpError)) return true;
  return [502, 503, 504].includes(error.status) && error.code !== "system_maintenance";
}

export function isNetworkFailure(error: unknown): boolean {
  // Typed API errors are authoritative server answers; anything else (abort,
  // DNS, CORS, offline) is a connectivity failure that may fall back to cache.
  if (error instanceof ApiHttpError) return error.status >= 500;
  return true;
}

const hasSigningKey = (session: Session, token: string) =>
  Boolean(
    session.teacherPublicKey ||
    session.hostPublicKey ||
    (session.qrIssuerPublicKey && parseActivatedQrProof(token)),
  );

/**
 * Server-authorized QR proofs survive a change to the professor's device key.
 * Legacy and locally activated QRs still use the cached professor or host key.
 */
function verifySessionToken(token: string, session: Session) {
  const proof = parseActivatedQrProof(token);
  if (proof && session.qrIssuerPublicKey)
    return verifyActivatedQrToken(token, session.qrIssuerPublicKey);
  const original = proof?.teacherToken ?? token;
  for (const key of [session.teacherPublicKey, session.hostPublicKey]) {
    const payload = key ? verifyQRToken(original, key) : null;
    if (payload) return payload;
  }
  return null;
}

function tokenMatchesSession(payload: NonNullable<ReturnType<typeof verifySessionToken>>, session: Session) {
  return payload.sessionId === session.id &&
    payload.sectionId === session.sectionId &&
    payload.teacherId === session.teacherId &&
    payload.mode === (session.mode ?? "in_person");
}

async function verifiesOfflinePin(
  payload: NonNullable<ReturnType<typeof verifySessionToken>>,
  pin: string | undefined,
) {
  return !payload.pinRequired || Boolean(pin && payload.pinHash && await verifyMeetingPin(pin, payload.pinHash));
}

async function trustedNow(): Promise<number> {
  const offset = await getServerClockOffset().catch(() => null);
  return Date.now() + (offset ?? 0);
}

/**
 * The public key persists server-side and provisioning is rate limited, so
 * upload it only once per browser/account. A key that already matches the
 * cached session is known to the server, enabling fully offline QR use.
 */
async function ensureTeacherSigningKeyProvisioned(
  user: User,
  session: Session,
  key: { publicKey: string },
  force = false,
): Promise<void> {
  if (!force) {
    if (session.teacherPublicKey && session.teacherPublicKey === key.publicKey) {
      await markSigningKeyProvisioned(user.id);
      return;
    }
    if (await isSigningKeyProvisioned(user.id)) return;
  }
  try {
    await post("/auth/provision-key", { publicKey: key.publicKey });
    await markSigningKeyProvisioned(user.id);
  } catch (error) {
    if (!isNetworkFailure(error)) throw error;
    // Typed 4xx on purpose: callers' offline-activation catch treats
    // network-shaped failures as "activate locally", but an unprovisioned
    // signing key would make every queued scan fail server-side verification.
    // This precondition must fail closed.
    throw new ApiHttpError(
      "Connect to the internet once to register this device before generating offline QR codes.",
      400,
    );
  }
}

const RECEIPT_POLL_ATTEMPTS = 4;
const RECEIPT_POLL_DELAY_MS = 600;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * WEB-12 helpers: the optimistic record a queued scan stands for. Neither the
 * attendance_scan nor the legacy scan_attempt payload carries a checkpoint
 * (both must stay byte-safe against the backend's `forbidNonWhitelisted` DTO),
 * so online legs are identified from the signed token the scan already queued.
 */
function scanCheckpoint(payload: Record<string, unknown>): "start" | "end" | null {
  const checkpoint = payload.checkpoint;
  if (checkpoint === "start" || checkpoint === "end") return checkpoint;
  const recordId = typeof payload.recordId === "string" ? payload.recordId : "";
  const match = /:(start|end)$/.exec(recordId);
  if (match) return match[1] as "start" | "end";
  const token = typeof payload.qrToken === "string" ? payload.qrToken : "";
  if (!token) return null;
  return decodeTokenPayload(token)?.checkpoint ?? null;
}

/** An attempt saved from outside the class area never had an optimistic record of its own. */
async function wasSavedFromOutside(payload: Record<string, unknown>): Promise<boolean> {
  const { lat, lon } = payload;
  if (typeof lat !== "number" || typeof lon !== "number") return false;
  const geofence = (await getCachedSession(String(payload.sessionId)))?.geofence;
  return Boolean(
    geofence &&
      haversineDistance(lat, lon, geofence.latitude, geofence.longitude) > geofence.radiusMeters,
  );
}

function optimisticRecordId(payload: Record<string, unknown>): string | null {
  return typeof payload.recordId === "string" && payload.recordId
    ? payload.recordId
    : null;
}

/**
 * Authenticated assistant file download (AI1). Uses the same cookie session and
 * timeout as the CSV export path and surfaces the server's message on failure.
 */
export function fetchAttendanceExportPreview(path: string, signal?: AbortSignal) {
  return get<import('@polycheck/shared').AttendanceExportPreview>(path, signal, 'no-store')
}

export async function downloadAssistantFile(
  downloadPath: string,
  timeoutMs: number = EXPORT_TIMEOUT_MS,
): Promise<Blob> {
  const res = await fetchWithTimeout(
    `${API_BASE}${downloadPath}`,
    { headers: await authHeaders(), credentials: "include" },
    timeoutMs,
  );
  if (!res.ok) {
    const error = await res.json().catch(() => ({ message: res.statusText }));
    throw new Error(
      Array.isArray(error.message)
        ? error.message.join(". ")
        : error.message || "Download failed",
    );
  }
  return res.blob();
}

/**
 * Signs the browser out and reports what happened to the offline queue. Queued
 * evidence is never destroyed silently: rows survive unless the user explicitly
 * confirmed discarding them, and programmatic termination (a replaced/revoked
 * session) always preserves them so the next login can drain.
 */
async function performLogout(options: LogoutOptions): Promise<{
  pendingSyncCount: number;
  queuePreserved: boolean;
}> {
  const armDeviceCooldown = options.armDeviceCooldown !== false;
  // An unknown queue state counts as "may hold evidence": fail closed.
  let pendingSyncCount = 0;
  let queueStateKnown = true;
  try {
    pendingSyncCount = await getPendingSyncCount();
  } catch (error) {
    queueStateKnown = false;
    console.warn(
      "[offline] Pending check-ins could not be read; preserving the offline queue on logout.",
      error,
    );
  }
  const queuePreserved =
    !armDeviceCooldown ||
    !queueStateKnown ||
    (pendingSyncCount > 0 && options.discardOfflineQueue !== true);

  currentUser = null;
  saveUser(null);
  if (queuePreserved) {
    // Release the in-memory owner so this signed-out tab cannot read the
    // encrypted caches; the rows and their keys stay for the next login.
    setOfflineOwner(null);
  } else {
    await wipeOfflineStore().catch((error: unknown) => {
      console.warn("[offline] Offline storage wipe failed during logout.", error);
    });
  }
  // The Cache API ignores the session cookie, so a cached API body would be
  // served to the next account on this browser.
  await clearApiCache();
  try {
    await fetchWithTimeout(`${API_BASE}/auth/logout`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        armDeviceCooldown
          ? {
              deviceId: getOrCreateWebInstallationId(),
              armDeviceCooldown: true,
            }
          : { armDeviceCooldown: false },
      ),
    });
  } catch {
    /* Local logout still succeeds when the server is unavailable. */
  }
  return { pendingSyncCount, queuePreserved };
}

const apiBase = {
  getPrivacyNotice(): Promise<PrivacyNotice> {
    return get("/auth/privacy-notice");
  },

  async acceptPrivacyConsent(version: string): Promise<User> {
    const user = await post<User>("/auth/privacy-consent", { version });
    currentUser = user;
    saveUser(user);
    return user;
  },

  async loginStudent(
    studentId: string,
    password?: string,
  ): Promise<User | null> {
    noteLoginStarted();
    try {
      const res = await fetchWithTimeout(`${API_BASE}/auth/login/student`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId,
          password: password ?? "",
          deviceId: getOrCreateWebInstallationId(),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ message: "Login failed" }));
        const msg = Array.isArray(err.message)
          ? err.message.join(". ")
          : err.message || "Login failed";
        const code = typeof err.code === "string" ? err.code : undefined;
        const estimatedEnd =
          typeof err.estimatedEnd === "string" ? err.estimatedEnd : undefined;
        const remainingMinutes =
          typeof err.remainingMinutes === "number"
            ? err.remainingMinutes
            : undefined;
        const remainingSeconds =
          typeof err.remainingSeconds === "number"
            ? err.remainingSeconds
            : undefined;
        const activeDeviceKind =
          err.activeDeviceKind === "mobile" || err.activeDeviceKind === "web"
            ? err.activeDeviceKind
            : err.activeDeviceKind === null
              ? null
              : undefined;
        const activeSessionLastActiveAt =
          typeof err.activeSessionLastActiveAt === "string"
            ? err.activeSessionLastActiveAt
            : undefined;
        throw new ApiHttpError(
          msg,
          res.status,
          code,
          remainingMinutes,
          undefined,
          undefined,
          undefined,
          estimatedEnd,
          remainingSeconds,
          activeDeviceKind,
          activeSessionLastActiveAt,
        );
      }
      const data = await res.json();
      currentUser = data.user as User;
      saveUser(currentUser);
      // Account switch: drop any API body a previous account left in the
      // service-worker cache before this session starts reading.
      void clearApiCache();
      void initializeOfflineStore(currentUser.id).catch(() => undefined);
      return currentUser;
    } finally {
      // Covers success, rejected credentials, and network failures alike: the
      // in-flight stamp only exists to shield the pre-cookie wire race while
      // the login response is still travelling.
      clearLoginInFlight();
    }
  },

  async loginFaculty(
    email: string,
    password?: string,
    options: { mfaCode?: string } = {},
  ): Promise<User | null> {
    noteLoginStarted();
    try {
      const res = await fetchWithTimeout(`${API_BASE}/auth/login/faculty`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password: password ?? "",
          ...(options.mfaCode ? { mfaCode: options.mfaCode } : {}),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ message: "Login failed" }));
        const msg = Array.isArray(err.message)
          ? err.message.join(". ")
          : err.message || "Login failed";
        const code = typeof err.code === "string" ? err.code : undefined;
        const estimatedEnd =
          typeof err.estimatedEnd === "string" ? err.estimatedEnd : undefined;
        throw new ApiHttpError(
          msg,
          res.status,
          code,
          typeof err.remainingMinutes === "number" ? err.remainingMinutes : undefined,
          undefined,
          undefined,
          undefined,
          estimatedEnd,
          undefined,
          undefined,
          undefined,
          undefined,
          parseMfaChallenge(err),
        );
      }
      const data = await res.json();
      currentUser = data.user as User;
      saveUser(currentUser);
      // Account switch: drop any API body a previous account left in the
      // service-worker cache before this session starts reading.
      void clearApiCache();
      void initializeOfflineStore(currentUser.id).catch(() => undefined);
      return currentUser;
    } finally {
      clearLoginInFlight();
    }
  },

  /**
   * Signs the browser out. The shared client contract types this as
   * `Promise<void>`; callers that need the queue outcome use
   * `requestUserLogout()`, which asks before discarding unsynced evidence.
   */
  async logout(options: LogoutOptions = {}): Promise<void> {
    await performLogout(options);
  },

  /**
   * Unsynced check-in count for the blocking logout confirmation. Degrades to
   * 0 (with a log) when IndexedDB is unavailable; `logout()` still preserves
   * the queue in that case because it re-reads the store and fails closed.
   */
  async pendingOfflineSyncCount(): Promise<number> {
    try {
      return await getPendingSyncCount();
    } catch (error) {
      console.warn(
        "[offline] Pending check-ins could not be read; treating as none.",
        error,
      );
      return 0;
    }
  },

  getCurrentUser(): User | null {
    if (!currentUser) currentUser = loadUser();
    return currentUser;
  },

  hasCurrentUser(): boolean {
    return currentUser !== null;
  },

  async getTrustedTimestamp(): Promise<string> {
    return new Date(await trustedNow()).toISOString();
  },

  async refreshServerClockOffset(): Promise<void> {
    try {
      const startedAt = Date.now();
      const health = await get<{ timestamp: string }>("/health", undefined, "no-store");
      const completedAt = Date.now();
      const serverTime = new Date(health.timestamp).getTime();
      if (Number.isFinite(serverTime)) {
        await setServerClockOffset(serverTime - (startedAt + completedAt) / 2);
      }
    } catch {
      // Offline: the last cached offset remains valid for seven days.
    }
  },

  async restoreSession(): Promise<User | null> {
    const cached = loadUser();
    if (
      typeof navigator !== "undefined" &&
      navigator.onLine === false &&
      cached
    ) {
      currentUser = cached;
      void initializeOfflineStore(cached.id).catch(() => undefined);
      return cached;
    }
    try {
      // With an account already on this device, a slow check must not hold the page: it gives up sooner and the
      // saved account is used (below).
      const fetched = await get<User>(
        "/auth/me",
        cached ? AbortSignal.timeout(RESTORE_TIMEOUT_MS) : undefined,
      );
      if (isSameProfile(currentUser, fetched)) {
        // WEB-13: keep the cached identity (no event, no users-page refetch);
        // refresh the persisted copy quietly in case a secondary field moved.
        persistProfileSilently(fetched);
        // The offline owner is module state, not persisted identity: a reload
        // starts with `activeOwnerId === null`, so skipping the bind here would
        // make every cached read return [] and every queue write throw until a
        // later login. Binding is idempotent, so it runs on every revalidation.
        void initializeOfflineStore(fetched.id).catch(() => undefined);
        return currentUser;
      }
      currentUser = fetched;
      saveUser(currentUser);
      // Account switch: drop any API body a previous account left in the
      // service-worker cache before this session starts reading.
      void clearApiCache();
      void initializeOfflineStore(currentUser.id).catch(() => undefined);
      return currentUser;
    } catch (error) {
      if (isAuthRejection(error)) {
        currentUser = null;
        saveUser(null);
        setOfflineOwner(null);
        return null;
      }
      // No answer from the server (offline, weak Wi-Fi, the server down) proves nothing about the sign-in: keep
      // working with the account on this device, as when the browser says it is offline. The next successful
      // check, or any 401, still signs it out.
      if (cached && serverUnreachable(error)) {
        currentUser = cached;
        void initializeOfflineStore(cached.id).catch(() => undefined);
        return cached;
      }
      throw error;
    }
  },

  async changePassword(
    currentPassword: string | undefined,
    newPassword: string,
  ): Promise<User> {
    const updated = await post<User>("/auth/change-password", {
      ...(currentPassword ? { currentPassword } : {}),
      newPassword,
    });
    currentUser = updated;
    saveUser(updated);
    return updated;
  },

  // ── Subjects ──
  async getSubjects(): Promise<Subject[]> {
    try {
      const subjects = await get<Subject[]>("/subjects");
      await cacheSubjects(subjects).catch(() => undefined);
      return subjects;
    } catch (error) {
      if (!isNetworkFailure(error)) throw error;
      return getCachedSubjects();
    }
  },
  getSubject(id: string): Promise<Subject> {
    return get(`/subjects/${id}`);
  },
  createSubject(data: CreateSubjectInput): Promise<Subject> {
    return post("/subjects", data);
  },
  /** Active subjects without sections — the catalog teachers adopt from. */
  getSubjectCatalog(q?: string): Promise<Subject[]> {
    return get(queryPath("/subjects/catalog", { q }));
  },
  /** Institution super admin: shares a professor's subject with every professor. */
  approveSubject(id: string): Promise<Subject> {
    return post(`/subjects/${encodeURIComponent(id)}/approve`, {});
  },
  /** Teacher-creator or institution super admin; duplicate code → 409. */
  updateSubject(id: string, data: UpdateSubjectInput): Promise<Subject> {
    return patch(`/subjects/${encodeURIComponent(id)}`, data);
  },

  // ── Room catalog + availability (W5, online-only reads) ──
  /** Active rooms; `includeInactive` is honored for super admins only. */
  getRooms(includeInactive = false): Promise<Room[]> {
    return get(includeInactive ? "/rooms?includeInactive=1" : "/rooms");
  },
  getRoomAvailability(query: RoomAvailabilityQuery & { excludeSectionId?: string }): Promise<RoomAvailabilityResult[]> {
    // Explicit record: interfaces without index signatures are not assignable
    // to `Record<string, string | number | undefined>` when spread. The
    // runtime query also accepts `excludeSectionId` (backend DTO) so a room's
    // own section never shows as an occupant; the shared contract type stays
    // untouched (method bivariance keeps the client assignable).
    return get(
      queryPath("/rooms/availability", {
        date: query.date,
        startTime: query.startTime,
        endTime: query.endTime,
        roomId: query.roomId,
        excludeSectionId: query.excludeSectionId,
      }),
    );
  },
  /** Bulk preflight (≤40 windows); same room entries per window. */
  checkRoomAvailability(
    windows: RoomAvailabilityWindow[],
    roomId?: string,
    excludeSectionId?: string,
  ): Promise<RoomAvailabilityWindowResult[]> {
    return post("/rooms/availability", {
      windows,
      ...(roomId ? { roomId } : {}),
      ...(excludeSectionId ? { excludeSectionId } : {}),
    });
  },
  getRoomStatuses(): Promise<RoomStatusEntry[]> {
    return get("/rooms/status");
  },
  getRoomSwapCandidates(sessionId: string): Promise<RoomSwapCandidate[]> {
    return get(queryPath("/room-swaps/candidates", { sessionId }));
  },
  getRoomSwaps(): Promise<RoomSwapRequest[]> {
    return get("/room-swaps");
  },
  requestRoomSwap(
    sessionId: string,
    targetSessionId: string,
  ): Promise<RoomSwapRequest> {
    return post("/room-swaps", { sessionId, targetSessionId });
  },
  answerRoomSwap(
    requestId: string,
    action: "accept" | "decline" | "cancel",
  ): Promise<RoomSwapRequest> {
    return post(`/room-swaps/${encodeURIComponent(requestId)}/${action}`, {});
  },
  getRoomSchedule(roomId: string, date: string): Promise<RoomBooking[]> {
    return get(queryPath(`/rooms/${encodeURIComponent(roomId)}/schedule`, { date }));
  },
  createRoom(data: CreateRoomInput): Promise<Room> {
    return post("/rooms", data);
  },
  updateRoom(id: string, data: UpdateRoomInput): Promise<Room> {
    return patch(`/rooms/${encodeURIComponent(id)}`, data);
  },
  deleteRoom(id: string): Promise<void> {
    return del(`/rooms/${encodeURIComponent(id)}`);
  },
  // ── Subject archive ──
  getArchivedSubjects(): Promise<Subject[]> {
    return get("/subjects?archived=true");
  },
  getSubjectLifecycle(id: string): Promise<SubjectLifecycle> {
    return get(`/subjects/${encodeURIComponent(id)}/lifecycle`);
  },
  archiveSubject(id: string): Promise<SubjectLifecycle> {
    return post(`/subjects/${encodeURIComponent(id)}/archive`);
  },
  restoreSubject(id: string): Promise<SubjectLifecycle> {
    return post(`/subjects/${encodeURIComponent(id)}/restore`);
  },

  // ── Attendance import ──
  getAttendanceImportCapabilities(sectionId: string): Promise<AttendanceImportCapabilities> {
    return get(importPath(sectionId, "capabilities"));
  },
  readAttendanceImportFile(sectionId: string, file: Blob, fileName: string): Promise<AttendanceImportFileResult> {
    const form = new FormData();
    form.append("file", file, fileName);
    return postSlow(importPath(sectionId, "file"), form, 90_000);
  },
  readAttendanceImportPage(
    sectionId: string,
    input: { imageDataUrl: string; pageNumber: number; noticeVersion: string },
  ): Promise<AttendanceImportPageReading> {
    return postSlow(importPath(sectionId, "read-page"), input, 100_000);
  },
  analyzeAttendanceImport(sectionId: string, input: AttendanceImportAnalyzeInput): Promise<AttendanceImportAnalysis> {
    return postSlow(importPath(sectionId, "analyze"), input, 45_000);
  },
  previewAttendanceImport(sectionId: string, plan: AttendanceImportPlan): Promise<AttendanceImportPreview> {
    return postSlow(importPath(sectionId, "preview"), plan, 45_000);
  },
  saveAttendanceImport(
    sectionId: string,
    plan: AttendanceImportPlan,
    checksum: string,
  ): Promise<AttendanceImportCommitResult> {
    return postSlow(importPath(sectionId, "save"), { plan, checksum }, 90_000);
  },
  getAttendanceImports(sectionId: string): Promise<AttendanceImportHistoryEntry[]> {
    return get(importPath(sectionId, "history"));
  },
  undoAttendanceImport(sectionId: string, importId: string): Promise<AttendanceImportUndoResult> {
    return postSlow(importPath(sectionId, `${encodeURIComponent(importId)}/undo`), {}, 90_000);
  },

  // ── Monitoring forms ──
  getMonitoringForm(sectionId: string, month?: string): Promise<MonitoringFormPreview> {
    const query = month ? `?month=${encodeURIComponent(month)}` : "";
    return get(`/monitoring-form/sections/${encodeURIComponent(sectionId)}${query}`);
  },
  async saveMonitoringFormSettings(sectionId: string, input: MonitoringFormSettingsInput): Promise<void> {
    await patch(`/monitoring-form/sections/${encodeURIComponent(sectionId)}`, input);
  },
  getClassDetails(sessionId: string): Promise<ClassDetailsView> {
    return get(`/monitoring-form/sessions/${encodeURIComponent(sessionId)}`);
  },
  saveClassDetails(sessionId: string, input: ClassDetailsInput): Promise<ClassDetailsView> {
    return patch(`/monitoring-form/sessions/${encodeURIComponent(sessionId)}`, input);
  },

  // ── Sections ──
  async getSections(subjectId?: string): Promise<Section[]> {
    try {
      const sections = await get<Section[]>(
        `/sections${subjectId ? `?subjectId=${subjectId}` : ""}`,
      );
      await cacheSections(sections).catch(() => undefined);
      return sections;
    } catch (error) {
      if (!isNetworkFailure(error)) throw error;
      const cached = await getCachedSections();
      return subjectId
        ? cached.filter((section) => section.subjectId === subjectId)
        : cached;
    }
  },
  async getSection(id: string): Promise<Section> {
    try {
      const section = await get<Section>(`/sections/${id}`);
      await cacheSections([section]).catch(() => undefined);
      return section;
    } catch (error) {
      if (!isNetworkFailure(error)) throw error;
      const cached = await getCachedSection(id);
      if (!cached)
        throw new Error("Section is not available offline. Sync before class.");
      return cached;
    }
  },
  createSection(data: CreateSectionInput): Promise<Section> {
    return post("/sections", data);
  },
  async getSectionStudents(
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
  > {
    try {
      const students = await get<
        (Student & {
          attendance: {
            present: number;
            late: number;
            absent: number;
            disputed: number;
          };
        })[]
      >(`/sections/${sectionId}/students`);
      await cacheRoster(sectionId, students).catch(() => undefined);
      return students;
    } catch (error) {
      if (!isNetworkFailure(error)) throw error;
      const cached = await getCachedRoster(sectionId);
      return cached.map((student) => ({
        ...student,
        attendance: { present: 0, late: 0, absent: 0, disputed: 0 },
      }));
    }
  },
  async getStudentsForSection(sectionId: string): Promise<Student[]> {
    try {
      const students = await get<Student[]>(`/sections/${sectionId}/students`);
      await cacheRoster(sectionId, students).catch(() => undefined);
      return students;
    } catch (error) {
      if (!isNetworkFailure(error)) throw error;
      return getCachedRoster(sectionId);
    }
  },
  async getStudentSections(studentId: string): Promise<Section[]> {
    // `/sections` is role-scoped server-side; the argument stays for the
    // shared ApiClient contract.
    void studentId;
    try {
      const sections = await get<Section[]>("/sections");
      await cacheSections(sections).catch(() => undefined);
      await setEnrolledSectionIds(sections.map((section) => section.id)).catch(
        () => undefined,
      );
      return sections;
    } catch (error) {
      if (!isNetworkFailure(error)) throw error;
      const sectionIds = await getEnrolledSectionIds();
      const cached = await getCachedSections();
      return cached.filter((section) => sectionIds.includes(section.id));
    }
  },
  resetEnrollmentCode(sectionId: string): Promise<{ enrollmentCode: string }> {
    return post(`/sections/${sectionId}/enrollment-code/reset`);
  },
  disableEnrollmentCode(sectionId: string): Promise<void> {
    return post(`/sections/${sectionId}/enrollment-code/disable`);
  },
  removeStudentFromSection(
    sectionId: string,
    studentId: string,
  ): Promise<boolean> {
    return del(`/sections/${sectionId}/students/${studentId}`);
  },
  getEnrollments(sectionId?: string): Promise<Enrollment[]> {
    return sectionId
      ? get(`/sections/${sectionId}/enrollments`)
      : get("/enrollments");
  },
  enrollByCode(enrollmentCode: string): Promise<Enrollment> {
    return post("/sections/enroll-by-code", { enrollmentCode });
  },

  // ── Sessions ──
  async getSessions(sectionId?: string): Promise<Session[]> {
    try {
      const sessions = await get<Session[]>(
        `/sessions${sectionId ? `?sectionId=${sectionId}` : ""}`,
      );
      await cacheSessions(sessions).catch(() => undefined);
      return sessions;
    } catch (error) {
      if (!isNetworkFailure(error)) throw error;
      return getCachedSessions(sectionId);
    }
  },
  /**
   * The classes, subjects and sections saved on this device, for showing a list at once. Never touches the
   * network; null when nothing is saved for this account.
   */
  async getSavedSessionList(): Promise<SessionListData | null> {
    try {
      const [sessions, subjects, sections, savedAt] = await Promise.all([
        getCachedSessions(),
        getCachedSubjects(),
        getCachedSections(),
        getCachedSessionsSavedAt(),
      ]);
      if (sessions.length === 0 && subjects.length === 0 && sections.length === 0) return null;
      return { sessions, subjects, sections, savedAt };
    } catch {
      return null;
    }
  },
  /**
   * The same lists from the server. Gives up after `timeoutMs` so a weak connection falls back to the saved copy
   * quickly, and saves the answer to the device after returning it.
   */
  async fetchSessionList(term?: string | null, timeoutMs = SESSION_LIST_TIMEOUT_MS): Promise<SessionListData> {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      throw new Error("You are offline.");
    }
    const signal = AbortSignal.timeout(timeoutMs);
    const [sessions, subjects, sections] = await Promise.all([
      // Only the chosen term's classes come down; the server used to send every class ever.
      get<Session[]>(term ? `/sessions?term=${encodeURIComponent(term)}` : "/sessions", signal),
      get<Subject[]>("/subjects", signal),
      get<Section[]>("/sections", signal),
    ]);
    void Promise.all([cacheSessions(sessions), cacheSubjects(subjects), cacheSections(sections)]).catch(
      () => undefined,
    );
    return { sessions, subjects, sections, savedAt: new Date().toISOString() };
  },
  async getSession(id: string): Promise<Session> {
    try {
      const session = await get<Session>(`/sessions/${id}`);
      await cacheSessions([session]).catch(() => undefined);
      return session;
    } catch (error) {
      if (!isNetworkFailure(error)) throw error;
      const cached = await getCachedSession(id);
      if (!cached)
        throw new Error("Session is not available offline. Sync before class.");
      return cached;
    }
  },
  async rescheduleSession(
    sessionId: string,
    data: RescheduleSessionInput,
  ): Promise<Session> {
    const session = await patch<Session>(
      `/sessions/${encodeURIComponent(sessionId)}`,
      data,
    );
    await cacheSessions([session]).catch(() => undefined);
    return session;
  },
  /** Cancels a class that has not started. The reason is required and goes to the audit log. */
  async cancelSession(
    sessionId: string,
    reason: string,
  ): Promise<{ id: string; cancelled: boolean }> {
    const result = await post<{ id: string; cancelled: boolean }>(
      `/sessions/${encodeURIComponent(sessionId)}/cancel`,
      { reason },
    );
    try {
      await removeCachedSession(sessionId);
    } catch {
      // The cache only matters offline; the class is already cancelled.
    }
    return result;
  },
  createSession(data: CreateSessionInput): Promise<Session> {
    const { teacherId, ...body } = data;
    void teacherId;
    return post("/sessions", body);
  },
  async generateQrCode(
    sessionId: string,
    validityMinutes: number,
    gracePeriodMinutes?: number,
    teacherLocation?: TeacherActivationLocation,
    options?: { allowCodeEntry?: boolean },
  ): Promise<Session> {
    if (
      validityMinutes < 1 ||
      validityMinutes > 15 ||
      (gracePeriodMinutes ?? 0) > 60
    ) {
      throw new Error(
        "QR validity must be 1-15 minutes and grace must be 0-60 minutes",
      );
    }
    const user = this.getCurrentUser();
    if (!user || user.role !== "teacher")
      throw new Error("A teacher account is required to sign QR tokens");
    const [session, key] = await Promise.all([
      this.getSession(sessionId),
      getOrCreateTeacherSigningKey(user.id),
    ]);
    const effectiveGrace =
      gracePeriodMinutes ?? Math.min(session.gracePeriodMinutes, 60);
    if (effectiveGrace < 0 || effectiveGrace > 60)
      throw new Error("QR grace must be 0-60 minutes");
    const issuedAt = await trustedNow();
    const token = signQRToken(
      {
        version: 1,
        sessionId: session.id,
        sectionId: session.sectionId,
        teacherId: user.id,
        teacherName: user.fullName,
        issuedAt,
        validityMinutes,
        gracePeriodMinutes: effectiveGrace,
        mode: "in_person",
        pinRequired: false,
        ...(options?.allowCodeEntry ? { allowCodeEntry: true } : {}),
      },
      key.secretKey,
    );
    try {
      await ensureTeacherSigningKeyProvisioned(user, session, key);
      const activated = await post<Session>(`/sessions/${sessionId}/activate`, {
        validityMinutes,
        gracePeriodMinutes: effectiveGrace,
        token,
        ...(session.qrIssuerPublicKey ? { offlineProof: true } : {}),
        // V4 anti-ghost-professor evidence; absent fix keeps today's behavior.
        ...(teacherLocation?.latitude !== undefined &&
        teacherLocation?.longitude !== undefined
          ? {
              latitude: teacherLocation.latitude,
              longitude: teacherLocation.longitude,
              ...(teacherLocation.override
                ? { overrideTeacherLocation: true }
                : {}),
            }
          : {}),
      });
      await cacheSessions([activated]).catch(() => undefined);
      return activated;
    } catch (error) {
      if (
        error instanceof ApiHttpError &&
        (error.message.includes("signature is invalid") ||
          error.message.includes("signing key"))
      ) {
        await ensureTeacherSigningKeyProvisioned(user, session, key, true);
        const retried = await post<Session>(`/sessions/${sessionId}/activate`, {
          validityMinutes,
          gracePeriodMinutes: effectiveGrace,
          token,
          ...(session.qrIssuerPublicKey ? { offlineProof: true } : {}),
          ...(teacherLocation?.latitude !== undefined &&
          teacherLocation?.longitude !== undefined
            ? {
                latitude: teacherLocation.latitude,
                longitude: teacherLocation.longitude,
                ...(teacherLocation.override
                  ? { overrideTeacherLocation: true }
                  : {}),
              }
            : {}),
        });
        await cacheSessions([retried]).catch(() => undefined);
        return retried;
      }
      if (!isNetworkFailure(error)) throw error;
      const activated: Session = {
        ...session,
        isActive: true,
        qrToken: token,
        qrGeneratedAt: new Date(issuedAt).toISOString(),
        qrTokenExpiresAt: new Date(
          issuedAt + validityMinutes * 60_000,
        ).toISOString(),
        qrValidityMinutes: validityMinutes,
        gracePeriodMinutes: effectiveGrace,
        teacherPublicKey: key.publicKey,
      };
      await enqueueOfflineOperation("session_activation", {
        sessionId,
        validityMinutes,
        gracePeriodMinutes: effectiveGrace,
        token,
      });
      await cacheSessions([activated]).catch(() => undefined);
      return activated;
    }
  },
  async generateCheckpointQrCode(
    input: GenerateCheckpointQrInput,
  ): Promise<Session> {
    const {
      sessionId,
      checkpoint,
      validitySeconds,
      graceMinutes,
      pin,
      regenerate,
    } = input;
    if (
      !Number.isInteger(validitySeconds) ||
      validitySeconds < 60 ||
      validitySeconds > 3600
    ) {
      throw new Error("An online QR timer runs for 1 to 60 minutes");
    }
    const effectiveGrace = checkpoint === "start" ? (graceMinutes ?? 0) : 0;
    if (checkpoint === "start" && (effectiveGrace < 0 || effectiveGrace > 60)) {
      throw new Error("Check-in grace must be 0-60 minutes");
    }
    const user = this.getCurrentUser();
    if (!user || user.role !== "teacher")
      throw new Error("A teacher account is required to sign QR tokens");
    const [session, key] = await Promise.all([
      this.getSession(sessionId),
      getOrCreateTeacherSigningKey(user.id),
    ]);
    if (session.mode !== "online") {
      throw new Error(
        "Start/end checkpoint QR codes are only available for online sessions",
      );
    }
    const pinRequired = typeof pin === "string" && pin.length > 0;
    const pinHash = pinRequired
      ? (await hashMeetingPin(pin)).serialized
      : undefined;
    const issuedAt = await trustedNow();
    const token = signQRToken(
      {
        version: 1,
        sessionId: session.id,
        sectionId: session.sectionId,
        teacherId: user.id,
        teacherName: user.fullName,
        issuedAt,
        validityMinutes: Math.ceil(validitySeconds / 60),
        gracePeriodMinutes: effectiveGrace,
        mode: "online",
        checkpoint,
        pinRequired,
        ...(pinHash ? { pinHash } : {}),
        validitySeconds,
      },
      key.secretKey,
    );
    const activatedAtIso = new Date(issuedAt).toISOString();
    const expiresAtIso = new Date(
      issuedAt + validitySeconds * 1000,
    ).toISOString();
    try {
      await ensureTeacherSigningKeyProvisioned(user, session, key);
      const activated = await post<Session>(`/sessions/${sessionId}/activate`, {
        checkpoint,
        validitySeconds,
        ...(checkpoint === "start"
          ? { gracePeriodMinutes: effectiveGrace }
          : {}),
        ...(regenerate ? { regenerate: true } : {}),
        token,
        ...(session.qrIssuerPublicKey ? { offlineProof: true } : {}),
      });
      await cacheSessions([activated]).catch(() => undefined);
      return activated;
    } catch (error) {
      if (
        error instanceof ApiHttpError &&
        (error.message.includes("signature is invalid") ||
          error.message.includes("signing key"))
      ) {
        await ensureTeacherSigningKeyProvisioned(user, session, key, true);
        const retried = await post<Session>(`/sessions/${sessionId}/activate`, {
          checkpoint,
          validitySeconds,
          ...(checkpoint === "start"
            ? { gracePeriodMinutes: effectiveGrace }
            : {}),
          ...(regenerate ? { regenerate: true } : {}),
          token,
          ...(session.qrIssuerPublicKey ? { offlineProof: true } : {}),
        });
        await cacheSessions([retried]).catch(() => undefined);
        return retried;
      }
      if (!isNetworkFailure(error)) throw error;
      const activated: Session = {
        ...session,
        isActive: true,
        teacherPublicKey: key.publicKey,
        pinRequired: session.pinRequired || pinRequired,
        ...(checkpoint === "start"
          ? {
              startQrToken: token,
              startQrGeneratedAt: activatedAtIso,
              startTokenExpiresAt: expiresAtIso,
              startQrValiditySeconds: validitySeconds,
              startGraceMinutes: effectiveGrace,
            }
          : {
              endQrToken: token,
              endQrGeneratedAt: activatedAtIso,
              endTokenExpiresAt: expiresAtIso,
              endQrValiditySeconds: validitySeconds,
              endGraceMinutes: 0,
            }),
      };
      await enqueueOfflineOperation("session_activation", {
        sessionId,
        checkpoint,
        validitySeconds,
        gracePeriodMinutes: effectiveGrace,
        regenerate: regenerate ?? false,
        token,
      });
      await cacheSessions([activated]).catch(() => undefined);
      return activated;
    }
  },
  async endSession(sessionId: string): Promise<Session> {
    try {
      const ended = await post<Session>(`/sessions/${sessionId}/end`);
      await cacheSessions([ended]).catch(() => undefined);
      return ended;
    } catch (error) {
      if (!isNetworkFailure(error)) throw error;
      const session = await getCachedSession(sessionId);
      if (!session) throw new Error("Session is not available offline");
      const ended = {
        ...session,
        isActive: false,
        endedAt: new Date(await trustedNow()).toISOString(),
      };
      await enqueueOfflineOperation("session_end", { sessionId });
      await cacheSessions([ended]).catch(() => undefined);
      return ended;
    }
  },
  getSectionSessions(sectionId: string): Promise<Session[]> {
    return this.getSessions(sectionId);
  },

  // ── Attendance ──
  async getAttendanceRecords(
    sessionId?: string,
    startDate?: string,
    endDate?: string,
  ): Promise<AttendanceRecord[]> {
    const scope = sessionId
      ? { sessionId, limit: 1000 }
      : startDate && endDate
        ? { startDate, endDate, limit: 1000 }
        : { ...recentDateRange(31), limit: 1000 };
    try {
      const records = await get<AttendanceRecord[]>(
        queryPath("/attendance", scope),
      );
      await cacheAttendanceRecords(records).catch(() => undefined);
      return records;
    } catch (error) {
      if (!isNetworkFailure(error)) throw error;
      if (sessionId) return getCachedAttendanceForSession(sessionId);
      const cached = await getCachedAttendanceRecords();
      return cached.sort(
        (left, right) =>
          new Date(right.timestamp).getTime() -
          new Date(left.timestamp).getTime(),
      );
    }
  },
  getAttendanceSummaries(teacherId?: string): Promise<AttendanceSummary[]> {
    return get(
      queryPath("/attendance/summaries", { ...recentDateRange(), teacherId }),
    );
  },
  getAttendanceReport(
    filters: AttendanceReportFilters = {},
  ): Promise<AttendanceReport> {
    return get(
      queryPath("/attendance/report", reportQuery(filters)),
    );
  },
  getReportOverview(filters: AttendanceReportFilters = {}): Promise<ReportOverview> {
    return get(queryPath("/attendance/report/overview", reportQuery(filters)));
  },
  getReportClasses(
    filters: AttendanceReportFilters = {},
    view: ReportClassQuery = {},
  ): Promise<ReportPage<ReportClassRow>> {
    return get(queryPath("/attendance/report/classes", { ...reportQuery(filters), ...view }));
  },
  getReportStudents(
    filters: AttendanceReportFilters = {},
    view: ReportStudentQuery = {},
  ): Promise<ReportPage<ReportStudentRow>> {
    const { belowOnly, ...rest } = view;
    return get(
      queryPath("/attendance/report/students", {
        ...reportQuery(filters),
        ...rest,
        belowOnly: belowOnly ? "true" : undefined,
      }),
    );
  },
  getDashboardOverview(
    filters: Pick<AttendanceReportFilters, "startDate" | "endDate" | "term"> = {},
  ): Promise<DashboardOverview> {
    return get(queryPath("/dashboard/overview", filters));
  },
  getAdminOverview(): Promise<AdminOverview> {
    return get("/dashboard/admin-overview");
  },
  getServerStatus(): Promise<ServerStatusSnapshot> {
    return get("/dashboard/server-status");
  },
  async getAttendanceForStudent(
    studentId: string,
  ): Promise<AttendanceRecord[]> {
    try {
      const records = await get<AttendanceRecord[]>(
        `/attendance/student/${studentId}`,
      );
      await replaceCachedAttendanceForStudent(studentId, records).catch(
        () => undefined,
      );
      return records;
    } catch (error) {
      if (!isNetworkFailure(error)) throw error;
      return getCachedAttendanceRecords(studentId);
    }
  },
  async getStudentAttendanceForSection(
    studentId: string,
    sectionId: string,
  ): Promise<AttendanceRecord[]> {
    try {
      const records = await get<AttendanceRecord[]>(
        `/attendance/student/${studentId}?sectionId=${sectionId}`,
      );
      await replaceCachedAttendanceForStudent(studentId, records).catch(
        () => undefined,
      );
      return records;
    } catch (error) {
      if (!isNetworkFailure(error)) throw error;
      const cached = await getCachedAttendanceRecords(studentId);
      return cached.filter((record) => record.sectionId === sectionId);
    }
  },
  async addAttendanceRecord(
    record: Omit<AttendanceRecord, "status"> & {
      status: EditableAttendanceStatus;
    },
  ): Promise<AttendanceRecord> {
    const payload = {
      sessionId: record.sessionId,
      sectionId: record.sectionId,
      studentId: record.studentId,
      status: record.status,
    };
    try {
      const created = await post<AttendanceRecord>("/attendance", payload);
      await cacheAttendanceRecords([created]).catch(() => undefined);
      return created;
    } catch (error) {
      if (!isNetworkFailure(error)) throw error;
      const optimistic: AttendanceRecord = {
        ...record,
        id: crypto.randomUUID(),
        isSynced: false,
        manuallySet: true,
      };
      await enqueueOfflineOperation("attendance_manual", {
        record: optimistic,
      });
      await cacheAttendanceRecords([optimistic]).catch(() => undefined);
      return optimistic;
    }
  },
  async updateAttendanceStatus(
    recordId: string,
    status: EditableAttendanceStatus,
  ): Promise<AttendanceRecord> {
    try {
      const updated = await patch<AttendanceRecord>(
        `/attendance/${recordId}/status`,
        { status },
      );
      await cacheAttendanceRecords([updated]).catch(() => undefined);
      return updated;
    } catch (error) {
      if (!isNetworkFailure(error)) throw error;
      const cached = await getCachedAttendanceRecords();
      const existing = cached.find((record) => record.id === recordId);
      const optimistic: AttendanceRecord = {
        ...(existing ?? {
          id: recordId,
          sessionId: "",
          sectionId: "",
          studentId: "",
          studentName: "",
          timestamp: new Date().toISOString(),
          status,
          coordinates: { latitude: 0, longitude: 0 },
          deviceId: "offline-web",
        }),
        status,
        isSynced: false,
        manuallySet: true,
      };
      await enqueueOfflineOperation("attendance_status", {
        recordId,
        status,
        sessionId: optimistic.sessionId,
      });
      await cacheAttendanceRecords([optimistic]).catch(() => undefined);
      return optimistic;
    }
  },
  async submitScan(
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
  ): Promise<AttendanceRecord | { error: string }> {
    const payload = {
      sessionId,
      ...(lat !== null ? { lat } : {}),
      ...(lon !== null ? { lon } : {}),
      deviceId,
      qrToken,
      scannedAt: scannedAt ?? new Date().toISOString(),
      ...evidence,
      ...(pin ? { pin } : {}),
    };
    try {
      const result = await post<AttendanceRecord | { error: string }>(
        "/attendance/scan",
        payload,
      );
      if (!("error" in result))
        await cacheAttendanceRecords([result]).catch(() => undefined);
      return result;
    } catch (error) {
      if (!isNetworkFailure(error)) throw error;
      if (!qrToken) return { error: "QR token is required" };
      const cachedSession = await getCachedSession(sessionId);
      // The cached `/health` offset is part of the offline contract: token
      // bounds are server-clock values and the raw device clock can be minutes
      // off, so a missing session/key/offset fails closed with the not-synced
      // message instead of reporting a misleading signature error.
      const clockOffset = await getServerClockOffset();
      // A class this device has not saved yet (created after it last went online) cannot be checked here. The
      // check-in is still saved and the server checks it when the device reconnects: better a saved check-in that
      // is checked later than a student turned away in the classroom.
      if (!cachedSession || !hasSigningKey(cachedSession, qrToken) || clockOffset === null) {
        const unknownPayload = decodeTokenPayload(qrToken);
        if (!unknownPayload || unknownPayload.sessionId !== sessionId) {
          return {
            error:
              "That does not look like a PolyCheck class QR code. Scan the one on your professor's screen.",
          };
        }
        if (!(await verifiesOfflinePin(unknownPayload, pin)))
          return { error: "The meeting PIN could not be verified offline." };
        const unknownOnline = (unknownPayload.mode ?? "in_person") === "online";
        if (!unknownOnline) {
          if (lat === null || lon === null)
            return { error: "Location is required for in-person attendance." };
          if ((evidence?.accuracyMeters ?? 0) > WEB_MAX_LOCATION_ACCURACY_METERS)
            return { error: "Location accuracy is too poor to verify attendance" };
        }
        await enqueueOfflineOperation("attendance_scan", payload);
        const pendingRecord: AttendanceRecord = {
          id: unknownOnline
            ? `offline:${sessionId}:${studentId}:${unknownPayload.checkpoint ?? "start"}`
            : `offline:${sessionId}:${studentId}`,
          sessionId,
          sectionId: unknownPayload.sectionId,
          studentId,
          studentName,
          timestamp: payload.scannedAt,
          status: "pending",
          coordinates: unknownOnline
            ? { latitude: null, longitude: null }
            : { latitude: lat, longitude: lon },
          deviceId,
          tokenSnapshot: qrToken,
          isSynced: false,
        };
        await cacheAttendanceRecords([pendingRecord]).catch(() => undefined);
        return pendingRecord;
      }
      const tokenPayload = verifySessionToken(qrToken, cachedSession);
      if (!tokenPayload) return { error: "This QR code is not from your professor's class. Scan the one on the screen." };
      if (!tokenMatchesSession(tokenPayload, cachedSession))
        return { error: "This QR code is for a different class. Scan the one on your professor's screen." };
      if (!await verifiesOfflinePin(tokenPayload, pin))
        return { error: "The meeting PIN could not be verified offline." };
      const online = tokenPayload.mode === "online";
      const checkpoint = tokenPayload.checkpoint;
      const capturedAt = new Date(payload.scannedAt).getTime();
      // Server-clock view of the scan (null offsets already failed closed).
      const trustedCapturedAt = capturedAt + clockOffset;
      if (cachedSession.endedAt && trustedCapturedAt > new Date(cachedSession.endedAt).getTime())
        return { error: "Session was not active at scan time" };
      const locationTime = evidence?.locationCapturedAt
        ? new Date(evidence.locationCapturedAt).getTime()
        : undefined;
      const validityMs =
        tokenPayload.validitySeconds !== undefined
          ? tokenPayload.validitySeconds * 1000
          : tokenPayload.validityMinutes * 60_000;
      const validityEnd = tokenPayload.issuedAt + validityMs;
      const graceEnd =
        validityEnd +
        (checkpoint === "end" ? 0 : tokenPayload.gracePeriodMinutes * 60_000);
      if (!online && evidence?.mocked === true)
        return { error: "Mocked locations are not accepted" };
      // Set when the phone is outside the class area: the attempt is still
      // saved, so the server can keep it as evidence for the instructor.
      let outsideMessage: string | null = null;
      if (!online) {
        if (lat === null || lon === null || !cachedSession.geofence) {
          return { error: "Location is required for in-person attendance." };
        }
        const { radiusMeters } = cachedSession.geofence;
        const distance = haversineDistance(
          lat,
          lon,
          cachedSession.geofence.latitude,
          cachedSession.geofence.longitude,
        );
        if (distance > radiusMeters) {
          outsideMessage = `You are outside the session geofence (${Math.round(distance)} m away, allowed ${radiusMeters} m).`;
        }
        if (
          (evidence?.accuracyMeters ?? 0) > WEB_MAX_LOCATION_ACCURACY_METERS &&
          // A rough fix still proves it when even the error cannot reach the area.
          distance - (evidence?.accuracyMeters ?? 0) <= radiusMeters
        )
          return {
            error: "Location accuracy is too poor to verify attendance",
          };
        if (
          locationTime !== undefined &&
          (!Number.isFinite(locationTime) || Math.abs(capturedAt - locationTime) > 2 * 60_000)
        ) {
          return {
            error:
              "Location fix is stale. Acquire a fresh location and try again.",
          };
        }
      }
      if (
        !Number.isFinite(capturedAt) ||
        trustedCapturedAt < tokenPayload.issuedAt - 30_000 ||
        trustedCapturedAt > graceEnd
      ) {
        return { error: "The QR attendance window has expired" };
      }
      if (outsideMessage) {
        await enqueueOfflineOperation("attendance_scan", {
          ...payload,
          scannedAt: new Date(trustedCapturedAt).toISOString(),
          ...(locationTime !== undefined
            ? { locationCapturedAt: new Date(locationTime + clockOffset).toISOString() }
            : {}),
        });
        return {
          error: `${outsideMessage} You are not checked in. This attempt and your location are saved on this device and will be sent to your instructor when you reconnect.`,
        };
      }
      const existing = await getCachedAttendanceForSession(sessionId);
      // The roster's `pending` rows are cached too; they are not check-ins.
      const alreadySaved = existing.some(
        (record) =>
          record.studentId === studentId &&
          hasCheckedIn(record, online, checkpoint),
      );
      if (alreadySaved) {
        return {
          error:
            "Attendance for this session was already saved on this device.",
        };
      }
      const trustedScannedAt = new Date(trustedCapturedAt).toISOString();
      await enqueueOfflineOperation("attendance_scan", {
        ...payload,
        scannedAt: trustedScannedAt,
        ...(!online && locationTime !== undefined
          ? { locationCapturedAt: new Date(locationTime + clockOffset).toISOString() }
          : {}),
      });
      // Matches the server: `capturedAt <= validityEnd ? present : late`, using
      // the offset-corrected capture time rather than the raw device clock.
      const legStatus: AttendanceStatus =
        trustedCapturedAt <= validityEnd ? "present" : "late";
      const record: AttendanceRecord = {
        id: online
          ? `offline:${sessionId}:${studentId}:${checkpoint ?? "start"}`
          : `offline:${sessionId}:${studentId}`,
        sessionId,
        sectionId: tokenPayload.sectionId,
        studentId,
        studentName,
        timestamp: trustedScannedAt,
        // Online rows stay pending between checkpoints until the session closes.
        status: online ? "pending" : legStatus,
        coordinates: online
          ? { latitude: null, longitude: null }
          : { latitude: lat, longitude: lon },
        deviceId,
        tokenSnapshot: qrToken,
        isSynced: false,
        ...(online
          ? checkpoint === "end"
            ? {
                checkOutTime: trustedScannedAt,
                checkOutStatus: "present" as const,
              }
            : { checkInTime: trustedScannedAt, checkInStatus: legStatus }
          : {}),
      };
      await cacheAttendanceRecords([record]).catch(() => undefined);
      return record;
    }
  },
  async checkAttendance(
    sessionId: string,
    studentId: string,
    lat: number | null,
    lon: number | null,
    qrToken?: string,
    scannedAt?: string,
    pin?: string,
  ): Promise<SubmitAttendanceResult> {
    void studentId;
    const payload = {
      sessionId,
      ...(lat !== null ? { lat } : {}),
      ...(lon !== null ? { lon } : {}),
      qrToken,
      scannedAt,
      ...(pin ? { pin } : {}),
    };
    try {
      return await post("/attendance/check", payload);
    } catch (error) {
      if (!isNetworkFailure(error)) throw error;
      const session = await getCachedSession(sessionId);
      const clockOffset = await getServerClockOffset();
      if (!session || !qrToken || !hasSigningKey(session, qrToken) || clockOffset === null) {
        return {
          success: false,
          status: "absent",
          reason: "not_synced",
          message:
            "Session security time and class data are not available offline. Sync before class.",
        };
      }
      const tokenPayload = verifySessionToken(qrToken, session);
      if (!tokenPayload || !tokenMatchesSession(tokenPayload, session)) {
        return {
          success: false,
          status: "disputed",
          reason: "invalid_signature",
          message: "QR token signature is invalid",
        };
      }
      const online = tokenPayload.mode === "online";
      if (
        !online &&
        (lat === null ||
          lon === null ||
          !session.geofence ||
          !isWithinGeofence(
            lat,
            lon,
            session.geofence.latitude,
            session.geofence.longitude,
            session.geofence.radiusMeters,
          ))
      ) {
        return {
          success: false,
          status: "absent",
          reason: "outside_geofence",
          message: "You are outside the session geofence",
        };
      }
      // The device clock is only a capture source; window/endedAt/status
      // decisions all run on the `/health`-corrected time (a null offset
      // already failed closed as `not_synced` above).
      const capturedAt =
        new Date(scannedAt ?? Date.now()).getTime() + clockOffset;
      if (session.endedAt && capturedAt > new Date(session.endedAt).getTime())
        return {
          success: false,
          status: "absent",
          reason: "session_inactive",
          message: "Session was not active at scan time",
        };
      const validityMs =
        tokenPayload.validitySeconds !== undefined
          ? tokenPayload.validitySeconds * 1000
          : tokenPayload.validityMinutes * 60_000;
      const validityEnd = tokenPayload.issuedAt + validityMs;
      const graceEnd =
        validityEnd +
        (tokenPayload.checkpoint === "end"
          ? 0
          : tokenPayload.gracePeriodMinutes * 60_000);
      if (
        !Number.isFinite(capturedAt) ||
        capturedAt < tokenPayload.issuedAt - 30_000 ||
        capturedAt > graceEnd
      ) {
        return {
          success: false,
          status: "absent",
          reason: "qr_expired",
          message: "The QR attendance window has expired",
        };
      }
      if (!await verifiesOfflinePin(tokenPayload, pin))
        return { success: false, status: "absent", message: "The meeting PIN could not be verified offline." };
      await enqueueOfflineOperation("scan_attempt", {
        ...payload,
        scannedAt: new Date(capturedAt).toISOString(),
      });
      const status = capturedAt <= validityEnd ? "present" : "late";
      return {
        success: true,
        status,
        message:
          online && tokenPayload.checkpoint === "end"
            ? "Check-out saved offline and queued for sync."
            : status === "present"
              ? "Check-in saved offline and queued for sync."
              : "Late check-in saved offline and queued for sync.",
      };
    }
  },

  // ── Disputes ──
  getDisputedRecords(
    sessionId?: string,
    filters?: { search?: string; status?: "pending" | "resolved" | "all" },
  ): Promise<AttendanceRecord[]> {
    let path = "/disputes";
    const params = new URLSearchParams();
    if (sessionId) params.set("sessionId", sessionId);
    // WEB-04: the backend defaults to `pending` when `status` is absent, so
    // `all` must be forwarded explicitly - omitting it silently kept the
    // Resolved History tab empty.
    if (filters?.status) params.set("status", filters.status);
    if (filters?.search) params.set("search", filters.search);
    const qs = params.toString();
    if (qs) path += `?${qs}`;
    return get(path);
  },
  resolveDispute(
    recordId: string,
    resolution: "accept" | "reject" | "override",
    newStatus?: ResolvableAttendanceStatus,
  ): Promise<AttendanceRecord> {
    return post(`/disputes/${recordId}/resolve`, { resolution, newStatus });
  },
  submitDispute(data: {
    recordId: string;
    reason: StudentDisputeReason;
    description: string;
  }): Promise<AttendanceRecord> {
    return post("/disputes", data);
  },

  // ── Forensics (F8/F9) ──
  async getScanAttempts(sessionId?: string): Promise<ScanAttemptView[]> {
    const qs = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : "";
    return get(`/attendance/attempts${qs}`);
  },
  resolveClassCode(code: string): Promise<{ token: string }> {
    return post("/attendance/code", { code });
  },
  getFakeGpsAttempts(): Promise<FakeGpsAttempt[]> {
    return get("/attendance/fake-gps");
  },
  getRecordTimeline(recordId: string): Promise<RecordTimeline> {
    return get(`/attendance/records/${encodeURIComponent(recordId)}/timeline`);
  },
  async verifyLedger(): Promise<LedgerVerifyResult> {
    return post("/audit-logs/ledger/verify");
  },
  async getLastLedgerCheck(): Promise<LedgerLastCheck | null> {
    const reply = await get<{ lastCheck: LedgerLastCheck | null }>("/audit-logs/ledger/last");
    return reply?.lastCheck ?? null;
  },

  // ── Excuses (Wave 4) ──
  requestExcuse(
    recordId: string,
    input: { reason: ExcuseReason; description: string; evidenceData?: string },
  ): Promise<AttendanceRecord> {
    return post(
      `/attendance/records/${encodeURIComponent(recordId)}/excuse`,
      input,
    );
  },
  listExcuses(
    filters: {
      status?: "requested" | "approved" | "rejected";
      sectionId?: string;
      startDate?: string;
      endDate?: string;
    } = {},
  ): Promise<AttendanceRecord[]> {
    return get(queryPath("/attendance/excuses", { ...filters }));
  },
  decideExcuse(
    recordId: string,
    decision: ExcuseDecision,
    note?: string,
  ): Promise<AttendanceRecord> {
    return post(
      `/attendance/records/${encodeURIComponent(recordId)}/excuse/decision`,
      { decision, note },
    );
  },
  getScheduleMode(): Promise<ScheduleMode> {
    return get("/class-schedules/mode");
  },
  getScheduleProfessors(term?: string): Promise<ScheduleProfessor[]> {
    return get(queryPath("/class-schedules/professors", { term }));
  },
  getProfessorSchedule(teacherId: string, term?: string): Promise<ProfessorSchedule> {
    return get(
      queryPath(`/class-schedules/professors/${encodeURIComponent(teacherId)}`, { term }),
    );
  },
  previewClassSchedule(request: SchedulePreviewRequest): Promise<SchedulePreview> {
    return post("/class-schedules/preview", request);
  },
  saveClassSchedule(request: ScheduleSaveRequest): Promise<ScheduleSaveResult> {
    return post("/class-schedules", request);
  },
  addScheduledClass(input: ScheduleClassInput): Promise<ScheduleSaveResult> {
    return post("/class-schedules/classes", input);
  },
  editScheduledClass(sectionId: string, input: ScheduleClassInput): Promise<ScheduleSaveResult> {
    return patch(`/class-schedules/classes/${encodeURIComponent(sectionId)}`, input);
  },
  removeScheduledClass(sectionId: string): Promise<{ message: string }> {
    return del(`/class-schedules/classes/${encodeURIComponent(sectionId)}`);
  },
  getTerms(): Promise<TermList> {
    return get("/sections/terms");
  },
  getAtRiskPage(
    query: AtRiskPageQuery = {},
    options: { signal?: AbortSignal } = {},
  ): Promise<AtRiskPage> {
    return get(queryPath("/attendance/at-risk/page", { ...query }), options.signal);
  },
  getDisputePage(
    query: DisputePageQuery = {},
    options: { signal?: AbortSignal } = {},
  ): Promise<DisputePage> {
    return get(queryPath("/disputes/page", { ...query }), options.signal);
  },
  getExcusePage(
    query: ExcusePageQuery = {},
    options: { signal?: AbortSignal } = {},
  ): Promise<ExcusePage> {
    return get(queryPath("/attendance/excuses/page", { ...query }), options.signal);
  },
  getAtRiskStudents(
    filters: { sectionId?: string; course?: string; limit?: number } = {},
  ): Promise<StudentAtRisk[]> {
    return get(queryPath("/attendance/at-risk", { ...filters }));
  },
  generateAtRiskReferral(input: {
    studentId: string;
    sectionId: string;
    note?: string;
  }): Promise<AtRiskReferral> {
    return post("/attendance/at-risk/referrals", input);
  },
  getAtRiskReferrals(
    filters: { status?: ReferralStatus; sectionId?: string } = {},
  ): Promise<AtRiskReferral[]> {
    return get(queryPath("/attendance/at-risk/referrals", { ...filters }));
  },
  updateAtRiskReferral(
    id: string,
    input: { status: ReferralStatus; note?: string },
  ): Promise<AtRiskReferral> {
    return patch(`/attendance/at-risk/referrals/${encodeURIComponent(id)}`, input);
  },

  // ── Notifications (Wave 4) ──
  getNotifications(
    filters: { unreadOnly?: boolean; limit?: number } = {},
  ): Promise<AppNotification[]> {
    return get(
      queryPath("/notifications", {
        unreadOnly: filters.unreadOnly ? "true" : undefined,
        limit: filters.limit,
      }),
    );
  },
  getUnreadNotificationCount(): Promise<number> {
    return get("/notifications/unread-count");
  },
  markNotificationsRead(
    input: NotificationReadInput = { all: true },
  ): Promise<number> {
    return post("/notifications/read", input);
  },
  registerPushToken(input: PushTokenInput): Promise<boolean> {
    return post("/notifications/push-token", input);
  },

  // ── Users ──
  getStudents(): Promise<Student[]> {
    return get("/users/students");
  },
  getStudent(id: string): Promise<Student> {
    return get(`/users/${id}`);
  },
  getTeachers(): Promise<Teacher[]> {
    return get("/users/teachers");
  },
  getUsers(
    filters: AdminUserFilters = {},
    options: { signal?: AbortSignal } = {},
  ): Promise<AdminUserPage> {
    return get(
      queryPath("/users", {
        role: filters.role,
        q: filters.q,
        department: filters.department,
        status: filters.status,
        activation: filters.activation,
        course: filters.course,
        yearLevel: filters.yearLevel,
        sectionId: filters.sectionId,
        limit:
          filters.limit === undefined
            ? undefined
            : Math.min(Math.max(1, Math.trunc(filters.limit)), 100),
        offset: filters.offset,
      }),
      options.signal,
    );
  },
  updateUser(id: string, input: UpdateUserInput): Promise<User> {
    return patch(`/users/${id}`, input);
  },
  changeUserRole(id: string, role: AssignableRole): Promise<User> {
    return patch(`/users/${id}/role`, { role });
  },
  createAdmin(input: CreateAdminInput): Promise<User> {
    return post("/users/admins", input);
  },
  createTeacher(data: CreateTeacherInput): Promise<CreateTeacherResult> {
    return post("/users/teachers", data);
  },
  createStudent(data: CreateStudentInput): Promise<CreateStudentResult> {
    return post("/users/students", data);
  },
  resetUserPassword(
    id: string,
    password?: string,
  ): Promise<ResetUserPasswordResult> {
    return patch(
      `/users/${id}/password`,
      password === undefined ? {} : { password },
    );
  },
  // ── Shared import column-mapping profiles (headers and positions only) ──
  getImportMappingProfile(
    mode: "students" | "enrollments",
    fingerprint: string,
  ): Promise<{ mapping: Record<string, number> | null }> {
    return get(
      queryPath("/import-profiles", { mode, fingerprint }),
    );
  },
  saveImportMappingProfile(input: {
    mode: "students" | "enrollments";
    fingerprint: string;
    headers: string[];
    mapping: object;
  }): Promise<{ saved: true }> {
    return put("/import-profiles", input);
  },

  // ── Email activation (web-only: the link opens in any phone browser) ──
  activationValidate(token: string): Promise<ActivationValidateResult> {
    return post("/activation/validate", { token });
  },
  activationComplete(input: {
    token: string;
    studentId: string;
    password: string;
  }): Promise<ActivationCompleteResult> {
    return post("/activation/complete", input);
  },
  activationRequestLink(input: {
    studentId: string;
    email: string;
  }): Promise<{ ok: true }> {
    return post("/activation/request-link", input);
  },
  // ── Forgot password (web-only: the emailed link opens in any browser) ──
  passwordResetRequest(studentId: string): Promise<PasswordResetRequestResult> {
    return post("/password-reset/request", { studentId });
  },
  passwordResetValidate(token: string): Promise<{ valid: boolean }> {
    return post("/password-reset/validate", { token });
  },
  passwordResetComplete(input: {
    token: string;
    password: string;
  }): Promise<{ ok: true; alreadyReset?: true }> {
    return post("/password-reset/complete", input);
  },
  getActivationStatus(): Promise<ActivationStatus> {
    return get("/users/activation/status");
  },
  resendActivation(
    id: string,
  ): Promise<{ queued: boolean; alreadyQueued: boolean }> {
    return post(`/users/${encodeURIComponent(id)}/activation/resend`);
  },
  resendPendingActivation(): Promise<ResendPendingActivationResult> {
    return post("/users/activation/resend-pending");
  },
  // ── Two-step sign-in (staff) ──
  getMfaStatus(): Promise<MfaStatus> {
    return get("/auth/mfa");
  },

  startMfaSetup(): Promise<MfaSetupStart> {
    return post("/auth/mfa/setup", {});
  },

  async enableMfa(code: string): Promise<MfaBackupCodes> {
    const result = await post<MfaBackupCodes>("/auth/mfa/enable", { code });
    await refreshProfileAfterMfaChange();
    return result;
  },

  async disableMfa(code: string): Promise<MfaStatus> {
    const result = await post<MfaStatus>("/auth/mfa/disable", { code });
    await refreshProfileAfterMfaChange();
    return result;
  },

  regenerateMfaBackupCodes(code: string): Promise<MfaBackupCodes> {
    return post("/auth/mfa/backup-codes", { code });
  },

  requestMfaEmailCode(mfaToken: string): Promise<MfaEmailCodeResult> {
    return post("/auth/mfa/email-code", { mfaToken });
  },

  resetUserMfa(id: string, reason: string): Promise<User> {
    return post(`/users/${id}/mfa/reset`, { reason });
  },

  // ── IT coordinator console ──
  getItAccounts(query: ItAccountQuery = {}): Promise<ItAccountPage> {
    return get(`/it/accounts${itQuery(query)}`);
  },

  runItAccountAction(id: string, action: ItAccountAction, reason: string): Promise<ItAccountActionResult> {
    const path = { disable: "disable", enable: "enable", sign_out: "sign-out", reset_password: "reset-password" }[action];
    return post(`/it/accounts/${encodeURIComponent(id)}/${path}`, { reason });
  },

  getItSessions(query: ItSessionQuery = {}): Promise<ItSessionPage> {
    return get(`/it/sessions${itQuery(query)}`);
  },

  endItSession(id: string, reason: string): Promise<{ ended: boolean }> {
    return post(`/it/sessions/${encodeURIComponent(id)}/end`, { reason });
  },

  getItDiagnostics(): Promise<ItDiagnostics> {
    return get("/it/diagnostics");
  },

  getItOverview(): Promise<ItOverview> {
    return get("/it/overview");
  },

  getItAccount(id: string): Promise<ItAccountDetail> {
    return get(`/it/accounts/${encodeURIComponent(id)}`);
  },

  getItActivity(query: ItActivityQuery = {}): Promise<ItActivityPage> {
    return get(`/it/activity${itQuery(query)}`);
  },

  // ── Meeting attendance (Google Meet, Microsoft Teams): a report only ──

  getMeetingReports(sessionId: string): Promise<MeetingAttendanceReport[]> {
    return get(`/meeting-attendance/sessions/${encodeURIComponent(sessionId)}`);
  },

  uploadMeetingReport(sessionId: string, input: MeetingUploadInput): Promise<MeetingAttendanceReport> {
    return post(`/meeting-attendance/sessions/${encodeURIComponent(sessionId)}/upload`, input);
  },

  fetchMeetingReport(sessionId: string): Promise<MeetingAttendanceReport> {
    return post(`/meeting-attendance/sessions/${encodeURIComponent(sessionId)}/fetch`, {});
  },

  deleteMeetingReport(reportId: string): Promise<{ deleted: boolean }> {
    return del(`/meeting-attendance/reports/${encodeURIComponent(reportId)}`);
  },

  getMeetingConnections(): Promise<MeetingConnectionStatus[]> {
    return get("/meeting-attendance/connections");
  },

  connectMeetingAccount(provider: MeetingProvider, returnTo?: string): Promise<{ authorizeUrl: string }> {
    return post(`/meeting-attendance/connections/${provider}`, returnTo ? { returnTo } : {});
  },

  disconnectMeetingAccount(provider: MeetingProvider): Promise<{ disconnected: boolean }> {
    return del(`/meeting-attendance/connections/${provider}`);
  },

  setUserStatus(id: string, isActive: boolean): Promise<User> {
    return patch(`/users/${id}/status`, { isActive });
  },
  teacherResetStudentPassword(
    studentId: string,
    sectionId: string,
  ): Promise<TeacherResetStudentPasswordResult> {
    return post(`/users/students/${studentId}/teacher-reset-password`, {
      sectionId,
    });
  },
  emergencyReleaseDevice(
    studentId: string,
    input: EmergencyDeviceReleaseInput,
  ): Promise<EmergencyDeviceReleaseResult> {
    return post(`/users/students/${studentId}/device-release`, input);
  },
  unregisterDevice(deviceId: string): Promise<UnregisterDeviceResult> {
    return post("/users/me/device/unregister", { deviceId });
  },
  async updateContacts(input: UpdateContactsInput): Promise<User> {
    const updated = await patch<User>("/users/me/contacts", input);
    // The reply leaves out the privacy consent, scope and permission fields, so
    // merge it over the signed-in profile instead of replacing it, and update
    // the in-memory copy too (it is what pages read while you move around).
    const current = this.getCurrentUser();
    if (!current || current.id !== updated.id) return updated;
    currentUser = { ...current, ...updated };
    saveUser(currentUser);
    return currentUser;
  },

  // ── System issue & feedback reporting (SR) ──
  createSystemReport(input: CreateSystemReportInput): Promise<SystemReport> {
    return post("/reports", input);
  },
  getMySystemReports(): Promise<SystemReport[]> {
    return get("/reports/my");
  },
  getSystemReports(
    filters: SystemReportFilters = {},
    options: { signal?: AbortSignal } = {},
  ): Promise<SystemReportPage> {
    return get(
      queryPath("/reports", {
        category: filters.category,
        severity: filters.severity,
        status: filters.status,
        role: filters.role,
        search: filters.search,
        startDate: filters.startDate,
        endDate: filters.endDate,
        limit: filters.limit,
        offset: filters.offset,
      }),
      options.signal,
    );
  },
  getSystemReportStats(): Promise<SystemReportStats> {
    return get("/reports/stats");
  },
  getSystemReport(id: string): Promise<SystemReport> {
    return get(`/reports/${id}`);
  },
  updateSystemReportStatus(
    id: string,
    input: UpdateSystemReportStatusInput,
  ): Promise<SystemReport> {
    return patch(`/reports/${id}/status`, input);
  },

  importStudents(data: StudentImportRequest): Promise<StudentImportResult> {
    return post("/users/students/import", data, data.idempotencyKey);
  },
  getStudentImportJob(jobId: string): Promise<ImportJobStatus> {
    return get(`/users/students/import/jobs/${jobId}`);
  },
  previewEnrollImport(
    sectionId: string,
    rows: EnrollImportRow[],
  ): Promise<EnrollImportResult> {
    return post(`/sections/${sectionId}/enrollments/import`, {
      mode: "validate",
      rows,
    });
  },
  importSectionEnrollments(
    sectionId: string,
    data: EnrollImportRequest,
  ): Promise<EnrollImportResult> {
    return post(
      `/sections/${sectionId}/enrollments/import`,
      data,
      data.idempotencyKey,
    );
  },
  getSettings(): Promise<{ key: string; value: string; updatedAt: string }[]> {
    return get("/settings");
  },
  setSetting(
    key: string,
    value: string,
  ): Promise<{ key: string; value: string; updatedAt: string }> {
    return put(`/settings/${encodeURIComponent(key)}`, { value });
  },
  /** Public institution identity; a failure never breaks a page, callers keep their last-known branding. */
  async getBranding(): Promise<InstitutionBranding | null> {
    try {
      return await get("/branding");
    } catch {
      return null;
    }
  },
  setBrandingLogo(dataUrl: string): Promise<InstitutionBranding> {
    return put("/branding/logo", { dataUrl });
  },
  clearBrandingLogo(): Promise<InstitutionBranding> {
    return del("/branding/logo");
  },
  async getMaintenanceStatus(): Promise<MaintenanceStatus> {
    try {
      return await get("/maintenance/status");
    } catch {
      // The public probe must never take a page down; treat any failure as
      // "state unknown, assume not in maintenance" and let real 503s drive
      // the overlay when they occur.
      return { enabled: false };
    }
  },
  getAuditLogs(filters: AuditLogFilters = {}): Promise<AuditLogPage> {
    const { includeRoutine, ...rest } = filters;
    return get(queryPath("/audit-logs", { ...rest, includeRoutine: includeRoutine ? "true" : undefined }));
  },
  getMyAttendance(studentId: string): Promise<AttendanceRecord[]> {
    return this.getAttendanceForStudent(studentId);
  },
  async getMySubjects(studentId: string): Promise<Subject[]> {
    void studentId;
    return this.getSubjects();
  },

  // ── Section Roles ──
  assignSectionRole(
    sectionId: string,
    studentId: string,
    role: SectionRoleType,
  ): Promise<SectionRole> {
    return post("/section-roles", { sectionId, studentId, role });
  },
  removeSectionRole(
    sectionId: string,
    studentId: string,
    role: SectionRoleType,
  ): Promise<boolean> {
    return del(`/section-roles/${sectionId}/${studentId}/${role}`);
  },
  getSectionRoles(sectionId: string): Promise<SectionRole[]> {
    return get(`/section-roles/${sectionId}`);
  },
  getStudentRoles(studentId: string): Promise<SectionRole[]> {
    return get(`/section-roles/student/${studentId}`);
  },

  // ── Session Permissions ──
  grantSessionPermission(
    sectionId: string,
    studentId: string,
    durationHours?: number,
    sessionLimit?: number,
  ): Promise<SessionPermission> {
    return post("/session-permissions", {
      sectionId,
      studentId,
      durationHours,
      sessionLimit,
    });
  },
  getHostSession(sessionId: string): Promise<HostSessionState> {
    return get(`/sessions/${sessionId}/host`);
  },
  startHostSession(
    sessionId: string,
    input: HostStartInput,
  ): Promise<HostStartResult> {
    return post(`/sessions/${sessionId}/host/start`, input);
  },
  endHostSession(sessionId: string): Promise<HostSessionState> {
    return post(`/sessions/${sessionId}/host/end`, {});
  },
  revokeSessionPermission(
    sectionId: string,
    studentId: string,
  ): Promise<boolean> {
    return del(`/session-permissions/${sectionId}/${studentId}`);
  },
  checkSessionPermission(
    sectionId: string,
    studentId: string,
  ): Promise<boolean> {
    return get(`/session-permissions/check/${sectionId}/${studentId}`);
  },
  getActiveSessionPermissions(sectionId: string): Promise<SessionPermission[]> {
    return get(`/session-permissions/${sectionId}`);
  },

  // ── Proof of Class ──
  uploadProofOfClass(data: {
    sectionId: string;
    sessionId: string;
    photoData: string;
    description?: string;
    uploadedBy: string;
    uploadedByStudentName: string;
  }): Promise<ProofOfClass> {
    return post("/proofs", {
      sectionId: data.sectionId,
      sessionId: data.sessionId,
      photoData: data.photoData,
      description: data.description,
    });
  },
  getMyQacSections(): Promise<QacSection[]> {
    return get("/proofs/qac/mine");
  },
  /** A section's held classes with their photo counts, for choosing what goes in the photo PDF. */
  getPhotoSessions(sectionId: string): Promise<import('@polycheck/shared').PhotoSession[]> {
    return get(`/docs/proof-photos/sessions?sectionId=${encodeURIComponent(sectionId)}`);
  },
  getProofsOfClass(sessionId: string): Promise<ProofOfClass[]> {
    return get(`/proofs/${sessionId}`);
  },
  deleteProofOfClass(proofId: string): Promise<boolean> {
    return del(`/proofs/${proofId}`);
  },

  // ── Miscellaneous ──
  getEnrollCandidates(
    sectionId: string,
    query: string,
    options: { signal?: AbortSignal } = {},
  ): Promise<EnrollCandidatePage> {
    return get(
      `/sections/${encodeURIComponent(sectionId)}/enroll-candidates?q=${encodeURIComponent(query.trim())}`,
      options.signal,
    );
  },
  enrollStudent(data: EnrollStudentInput): Promise<boolean> {
    const { sectionId, ...body } = data;
    return post(`/sections/${sectionId}/enroll-student`, body);
  },
  getCalendarEvents(
    userId: string,
    startDate: string,
    endDate: string,
  ): Promise<CalendarEvent[]> {
    return get(`/calendar/events?startDate=${startDate}&endDate=${endDate}`);
  },
  /** One professor's class meetings, for an administrator. */
  getProfessorCalendar(teacherId: string, startDate: string, endDate: string): Promise<CalendarEvent[]> {
    return get(queryPath("/calendar/events", { startDate, endDate, teacherId }));
  },
  createBulkSessions(data: BulkSessionInput): Promise<Session[]> {
    const { teacherId, ...body } = data;
    void teacherId;
    return post("/sessions/bulk", body);
  },
  async syncOfflineQueue(): Promise<void> {
    const user = this.getCurrentUser();
    if (!user) return;
    await initializeOfflineStore(user.id);
    type ScanSyncResult =
      AttendanceRecord | { error: string; retryable?: boolean };
    type ScanSyncResponse =
      | { queued: false; results: ScanSyncResult[] }
      | { queued: true; receiptId: string };
    type ScanSyncStatus =
      | { state: "completed"; results: ScanSyncResult[] }
      | { state: "pending" | "failed" };

    const awaitCompletion = async (
      response: ScanSyncResponse,
    ): Promise<ScanSyncResult | null> => {
      if (!response.queued) return response.results[0] ?? null;
      for (let attempt = 0; attempt < RECEIPT_POLL_ATTEMPTS; attempt += 1) {
        const completion = await get<ScanSyncStatus>(
          `/sync/attendance/batches/${response.receiptId}`,
        );
        if (completion.state === "completed")
          return completion.results[0] ?? null;
        if (completion.state === "failed") {
          throw new ApiHttpError("Attendance sync job failed", 500);
        }
        await delay(RECEIPT_POLL_DELAY_MS * (attempt + 1));
      }
      return null;
    };

    await drainOfflineQueue(
      async (kind: OfflineOperationKind, payload, operationId) => {
        try {
          if (kind === "attendance_scan") {
            const response = await post<ScanSyncResponse>(
              "/sync/attendance/batches",
              {
                records: [payload],
              },
            );
            const result = await awaitCompletion(response);
            if (!result)
              return {
                outcome: "pending",
                error: "Awaiting server confirmation",
              };
            if ("error" in result) {
              const classified =
                result.retryable === false
                  ? { outcome: "terminal" as const, error: result.error }
                  : classifyAttendanceSyncError(result.error);
              if (
                classified.outcome === "terminal" &&
                !(await wasSavedFromOutside(payload))
              ) {
                // Terminal evidence will never sync, so drop the optimistic
                // cached row: keeping it would make the "already saved on this
                // device" guard block every retry of that checkpoint (RN MP5).
                // WEB-12: only this checkpoint's leg is dropped — the other
                // leg may still be queued and must stay visible.
                await removeCachedAttendanceLeg(
                  String(payload.sessionId),
                  user.id,
                  {
                    checkpoint: scanCheckpoint(payload),
                    recordId: optimisticRecordId(payload),
                  },
                );
              }
              return classified;
            }
            await removeCachedAttendanceLeg(
              String(payload.sessionId),
              user.id,
              {
                checkpoint: scanCheckpoint(payload),
                recordId: optimisticRecordId(payload),
              },
            );
            await cacheAttendanceRecords([{ ...result, isSynced: true }]);
            return { outcome: "synced" };
          }
          if (kind === "scan_attempt") {
            // WEB-02 (with ING-04): `/attendance/check` is validate-only on the
            // control plane, so replaying a queued check-in there could lose
            // it. Both processes commit `/attendance/scan`, and the queued
            // payload is already the live scan body — submit it unchanged.
            const result = await post<AttendanceRecord | { error: string }>(
              "/attendance/scan",
              payload,
              operationId,
            );
            if (result && typeof result === "object" && "error" in result) {
              return {
                outcome: "terminal",
                error: String(result.error || "Check-in rejected"),
              };
            }
            await removeCachedAttendanceLeg(
              String(payload.sessionId),
              user.id,
              {
                checkpoint: scanCheckpoint(payload),
                recordId: optimisticRecordId(payload),
              },
            );
            if (result) await cacheAttendanceRecords([{ ...result, isSynced: true }]);
            return;
          }
          if (kind === "session_activation") {
            const sessionId = String(payload.sessionId);
            const checkpoint =
              payload.checkpoint === "start" || payload.checkpoint === "end"
                ? payload.checkpoint
                : undefined;
            const activated = await post<Session>(
              `/sessions/${sessionId}/activate`,
              checkpoint
                ? {
                    checkpoint,
                    validitySeconds: payload.validitySeconds,
                    ...(checkpoint === "start"
                      ? { gracePeriodMinutes: payload.gracePeriodMinutes }
                      : {}),
                    ...(payload.regenerate ? { regenerate: true } : {}),
                    token: payload.token,
                  }
                : {
                    validityMinutes: payload.validityMinutes,
                    gracePeriodMinutes: payload.gracePeriodMinutes,
                    token: payload.token,
                  },
              operationId,
            );
            await cacheSessions([activated]).catch(() => undefined);
            return;
          }
          if (kind === "session_end") {
            const ended = await post<Session>(
              `/sessions/${String(payload.sessionId)}/end`,
              undefined,
              operationId,
            );
            await cacheSessions([ended]).catch(() => undefined);
            return;
          }
          if (kind === "attendance_manual") {
            const record = payload.record as AttendanceRecord;
            const created = await post<AttendanceRecord>(
              "/attendance",
              {
                sessionId: record.sessionId,
                sectionId: record.sectionId,
                studentId: record.studentId,
                status: record.status,
              },
              operationId,
            );
            await removeCachedRecord(record.id);
            await cacheAttendanceRecords([{ ...created, isSynced: true }]);
            return;
          }
          if (kind === "attendance_status") {
            const updated = await patch<AttendanceRecord>(
              `/attendance/${String(payload.recordId)}/status`,
              { status: payload.status },
              operationId,
            );
            await cacheAttendanceRecords([{ ...updated, isSynced: true }]);
            return;
          }
          return {
            outcome: "terminal",
            error: "Unknown offline operation. Contact support.",
          };
        } catch (error) {
          if (
            error instanceof ApiHttpError &&
            error.status === 409 &&
            (kind === "session_activation" || kind === "session_end")
          ) {
            // Read from the server: cached local state cannot prove a commit.
            try {
              const session = await get<Session>(
                `/sessions/${String(payload.sessionId)}`,
              );
              const checkpoint =
                payload.checkpoint === "start" || payload.checkpoint === "end"
                  ? payload.checkpoint
                  : undefined;
              const committed =
                kind === "session_activation"
                  ? checkpoint === "end"
                    ? Boolean(
                        payload.token && originalQrToken(session.endQrToken ?? "") === payload.token,
                      )
                    : checkpoint === "start"
                      ? Boolean(
                          payload.token &&
                          originalQrToken(session.startQrToken ?? "") === payload.token,
                        )
                      : Boolean(
                          payload.token && originalQrToken(session.qrToken ?? "") === payload.token,
                        )
                  : Boolean(session.endedAt);
              if (committed) {
                await cacheSessions([session]).catch(() => undefined);
                return { outcome: "synced" };
              }
              const changed =
                kind === "session_activation"
                  ? checkpoint === "end"
                    ? Boolean(session.endQrToken || session.endedAt)
                    : checkpoint === "start"
                      ? Boolean(session.startQrToken || session.endedAt)
                      : Boolean(session.qrToken || session.endedAt)
                  : Boolean(session.endedAt);
              if (changed) {
                return {
                  outcome: "terminal",
                  error:
                    "Session changed on the server. Review it with your instructor.",
                };
              }
              return {
                outcome: "retryable",
                error: "Session operation is still in progress",
              };
            } catch (reconciliationError) {
              error = reconciliationError;
            }
          }
          const message =
            error instanceof Error ? error.message : "Sync failed";
          if (
            error instanceof ApiHttpError &&
            [400, 403, 404, 410, 422].includes(error.status)
          ) {
            return { outcome: "terminal", error: message };
          }
          return { outcome: "retryable", error: message };
        }
      },
    );
  },
  /**
   * Saves everything a class needs offline: the trusted clock, the classes, sections and subjects, and the
   * student's own records. Resolves `prepared: false` when there was no connection (nothing is lost; the saved
   * copy stays as it was).
   */
  async preSyncOfflineData(): Promise<{ prepared: boolean }> {
    const user = this.getCurrentUser();
    if (!user) return { prepared: false };
    await initializeOfflineStore(user.id);
    try {
      const startedAt = Date.now();
      const health = await get<{ timestamp: string }>("/health", undefined, "no-store");
      const completedAt = Date.now();
      const serverTime = new Date(health.timestamp).getTime();
      if (Number.isFinite(serverTime)) {
        await setServerClockOffset(serverTime - (startedAt + completedAt) / 2);
      }
      await this.syncOfflineQueue();
      await Promise.all([
        this.getSubjects(),
        user.role === "student"
          ? this.getStudentSections(user.id)
          : this.getSections(),
        this.getSessions(),
        ...(user.role === "student" ? [this.getMyAttendance(user.id)] : []),
      ]);
      await persistOfflineStorage();
      // The lists fall back to the saved copy on a network failure instead of throwing; a failure during the run
      // means part of it was not refreshed, so it does not count as prepared.
      if (lastNetworkFailureAt >= startedAt) return { prepared: false };
      await setPreparedAt();
      return { prepared: true };
    } catch (error) {
      if (!isNetworkFailure(error)) throw error;
      return { prepared: false };
    }
  },
  async exportAttendanceCsv(
    filters: AttendanceReportFilters = {},
  ): Promise<string> {
    const path = queryPath("/reports/export", reportQuery(filters));
    const res = await fetchWithTimeout(
      `${API_BASE}${path}`,
      { headers: await authHeaders(), credentials: "include" },
      EXPORT_TIMEOUT_MS,
    );
    if (!res.ok) {
      const error = await res.json().catch(() => ({ message: res.statusText }));
      throw new Error(
        Array.isArray(error.message)
          ? error.message.join(". ")
          : error.message || "Export failed",
      );
    }
    return res.text();
  },
  search(
    query: string,
  ): Promise<{
    students: Student[];
    sections: Section[];
    sessions: Session[];
  }> {
    return get(`/search?q=${encodeURIComponent(query)}`);
  },

  // ── AI assistant (AI0/AI2/AI3) ──
  getAiCapabilities(): Promise<AiCapabilities> {
    return get("/ai/capabilities");
  },
  acceptAiTerms(version: string): Promise<AiCapabilities> {
    return post("/ai/terms/accept", { version });
  },
  sendAiChatMessage(data: AiChatSendInput): Promise<AiChatSendResult> {
    return post("/ai/chat", data);
  },
  getAiThread(threadId: string): Promise<AiChatThread> {
    return get(`/ai/threads/${encodeURIComponent(threadId)}`);
  },
  listAiThreads(): Promise<AiThreadSummary[]> {
    return get("/ai/threads");
  },
  deleteAiThread(threadId: string): Promise<boolean> {
    return del(`/ai/threads/${encodeURIComponent(threadId)}`);
  },

  // ── Standing evaluation (AI4) ──
  getMyStanding(): Promise<AttendanceStanding[]> {
    return get("/me/standing");
  },

  // ── RA 10173 privacy center (F6, IT-suite surface) ──
  getPrivacyCenter(): Promise<PrivacyCenterSnapshot> {
    return get("/settings/privacy-center");
  },
};

/**
 * `email`: a reset link was sent to the student's bound email. `unavailable`: no usable bound email for that
 * student number (the unknown-number and nothing-bound cases are indistinguishable by design).
 */
export interface PasswordResetRequestResult {
  ok: true;
  delivery: "email" | "unavailable";
}

export interface ActivationStatus {
  enabled: boolean;
  configured: boolean;
  driver: string;
}
export type ActivationValidateResult =
  | { valid: true; expiresAt: string }
  | { valid: false };
export interface ActivationCompleteResult {
  ok: true;
  alreadyActivated?: true;
}
export interface ResendPendingActivationResult {
  pending: number;
  queued: number;
  alreadyQueued: number;
  noEmail: number;
}

export const api = { ...apiBase, downloadAssistantFile };

/**
 * UI entry point for a user-initiated sign-out: consult the pending queue,
 * ask before destroying evidence, and only then discard it. `confirm` receives
 * the pending count so a page can render its own dialog instead of
 * `window.confirm`.
 */
export async function requestUserLogout(
  confirm: (pendingCount: number) => boolean = (pendingCount) =>
    typeof window === "undefined"
      ? true
      : window.confirm(formatPendingQueueLogoutWarning(pendingCount)),
): Promise<LogoutOutcome> {
  const pendingSyncCount = await apiBase.pendingOfflineSyncCount();
  if (pendingSyncCount > 0 && !confirm(pendingSyncCount)) {
    return { loggedOut: false, pendingSyncCount, queuePreserved: true };
  }
  const outcome = await performLogout({
    discardOfflineQueue: pendingSyncCount > 0,
  });
  return { loggedOut: true, ...outcome };
}

api satisfies ApiClient;
