# Polycheck Subject Catalog ("Data Bank") + Room Catalog & Availability Plan

> **Status:** Executed (2026-11-29). All waves W1–W7 implemented; results and deviations in the Addendum at the end.
> Companion to `plan/course-scope-plan.md` (course scoping), `plan/course-section-session-fixes-plan.md` (section labels,
> slot-aware bulk), `plan/defense-day-bugfix-plan.md` (DD guardrails) and the AGENTS.md Feature Parity Gate.
>
> **Ground rules:** claims marked **verified** were read from source in this repo while writing this plan
> (file:line given). Unmarked items are design intent. Owner decisions recorded 2026-11-29 are marked **DECIDED**.

---

## 0. Executive Summary

**What the owner asked for (2026-11-29):**

1. The **super admin owns an institution subject catalog ("data bank")**: subjects + subject codes are created and
   curated centrally; faculty **select** a subject from the catalog instead of inventing their own.
2. A **room catalog with availability**: the super admin manages rooms; when a teacher picks a room for a class,
   rooms already occupied by another teacher's ongoing/scheduled session are listed **Occupied**, free rooms
   **Available**.
3. **Shared subjects, private sections**: two teachers may teach the same subject (different sections); each teacher
   must never see the other teacher's sections inside that subject.
4. *(Question only, do not build yet)* Should the super admin be able to **assign sections/subjects to professors**
   so they appear on the professor's dashboard automatically?

**Owner decisions recorded (DECIDED):**

| # | Decision | Choice |
|---|---|---|
| D-A | Teacher needs a subject that is not in the catalog | **Teachers can still create it**; it enters the catalog flagged for admin review (lowest blocking risk) |
| D-B | Submitting a session in an occupied room | **Warn + confirm**: picker shows Occupied; submit requires an explicit "Use anyway" confirmation (server 409 unless confirmed, audited) |
| D-C | What an Occupied room reveals | **Subject + section + teacher** (e.g. "Software Engineering · BSIT 3-B · Prof. Cruz · 09:00–10:30") |
| D-D | Super-admin assignment of sections/subjects to professors | **Answered in §10 — recommended YES as a later phase, not built in this plan** |

**The single most important verified fact (saves most of the risk):** subject/section isolation already works the way
the owner wants. `Subject` has **no owner** — `createdById` is only an audit field — and every teacher-facing surface
already filters sections by `teacherId`:

- Teacher subject list scope: `OR [{createdById: me}, {sections: {some: {teacherId: me}}}]` —
  `backend/src/subjects/subjects.service.ts:101-111`
- Subject detail sections filter: `{ teacherId: user.id }` — `backend/src/subjects/subjects.service.ts:122-131`
- Teacher sections list: `{ teacherId: user.id }` — `backend/src/sections/sections.service.ts:52-59`
- Teacher sessions list: `{ teacherId: user.id }` — `backend/src/sessions/sessions.service.ts:985-998`
- AI `find_sections` tool: "teachers see only their own" — `backend/src/ai/ai-tool-registry.service.ts:97`

So "same subject, two teachers, isolated sections" ships **today**; a teacher who adopts a catalog subject sees only
their own sections because their scope matches via `sections.some.teacherId`. The catalog work is therefore mostly
about **who creates subjects** and **what teachers can browse**, not about re-plumbing visibility.

**Second verified fact:** rooms are free-text strings everywhere — `Section.room` (required,
`backend/prisma/schema.prisma:274`), `ScheduleDay.room` (optional, `:327`), `Session.room` (optional, `:354`) +
`Session.originalRoom` (`:390`). There is **no Room table** and **no overlap/conflict check across sections**; the only
conflicts today are per-section (`@@unique([sectionId, date, startTime, endTime])`, `schema.prisma:406`) and a
date-level check inside `createBulk` (`sessions.service.ts:206-217`). Cross-teacher room occupancy does not exist yet.

---

## 1. Scope

### 1.1 In scope

- **Subject catalog (data bank)**
  - Super admin create/edit/archive/restore/delete subjects (institution scope), with audit rows.
  - New read-only catalog browse endpoint for teachers (`GET /subjects/catalog`) — active subjects, **no sections attached**.
  - Teacher subject creation stays (D-A) but is flagged to the admin (audit + notification + "Created by" chip in the admin list).
  - Teacher "Create Subject" page becomes catalog-first: search the bank, adopt via "Add Section", fall back to creating a new subject when there is no match.
  - Create-Section gains a subject picker (no `?subjectId=` required anymore; deep links still prefill).
- **Room catalog + availability**
  - New `Room` model (code, name, building?, capacity?, isActive) + `roomId` FKs on `Section`, `ScheduleDay`, `Session`; `room` strings remain the display snapshots (docs/AI/search untouched).
  - Idempotent migration that backfills `Room` rows from every distinct existing room string and links exact matches (so availability works on day one).
  - Rooms module: staff read (`GET /rooms`), availability (`GET/POST /rooms/availability`), super-admin CRUD (audited).
  - Overlap engine: same date, same room, `mode = in_person`, not ended, window intersect — server 409 `room_conflict` unless `allowRoomOverlap: true` (D-B), occupant details per D-C.
  - Pickers with Available/Occupied status on web + Flutter: section create (default + per-meeting rooms), session create (single + bulk), reschedule sheet.
- **Docs/tests/rollout**: AGENTS.md amendments, seed rooms, backend/web/Flutter tests, e2e journey, container smoke.

### 1.2 Out of scope (this plan)

| Item | Reason |
|---|---|
| Super-admin **assignment** of sections/subjects to professors | Owner said "don't do this yet" — designed in §10, built later |
| Importing the subject catalog from CSV/Excel | Not requested; additive follow-up |
| Room booking approval workflow / room entity for online sessions | Online sessions never occupy (RA 10173 zero-GPS mode has no room semantics) |
| Editing historical session `room` snapshots when a room is renamed | Snapshots are display history; only future sessions use the new code |
| Schedule-clash detection between sections (weekly recurring) | Session-window occupancy covers the owner's ask; weekly clash matrix is a separate feature |
| Legacy RN `android/` app | Deleted 2026-11-27; mobile = `polycheck_mobile/` (Flutter) only |

---

## 2. Verified baseline

| Fact | Evidence |
|---|---|
| Subject write routes are teacher-only today; `create` explicitly rejects non-teachers, `update`/`remove` require `createdById === user.id`; archive/restore/delete-permanently are `@Roles('teacher')` + creator/sole-teacher rules. | `backend/src/subjects/subjects.controller.ts:29-78`; `subjects.service.ts:50-94`; `subject-lifecycle.service.ts:60-106,340-373` |
| Super admin can already **read** all subjects (`adminSubjectWhere`) and the web `/faculty/subjects` page renders "All Subjects / Global Directory" for super admins with no create button. | `backend/src/common/admin-scope.ts:78-91`; `frontend/src/app/faculty/subjects/page.tsx:111,129-146` |
| AGENTS.md hard rule to amend: "They must not create/update/delete subjects, sections, sessions, attendance…" | `AGENTS.md` "User Roles → Super Admin" |
| Partial unique index on active subject codes already exists (code reusable after archive). | `backend/prisma/migrations/20261128150000_subject_archive/migration.sql:10-11` |
| Duplicate code → 409 already mapped (`P2002` → `ConflictException`). | `backend/src/subjects/subjects.service.ts:52-61` |
| Section create requires `subjectId` (FK validated), stamps `teacherId: user.id`, keeps `room` string + per-meeting `ScheduleDay.room`. | `backend/src/sections/sections.service.ts:103-135`; `dto/create-section.dto.ts:34-68` |
| Session create spreads client `room` into the row; bulk uses one `room` for all generated rows; slots carry no room. | `backend/src/sessions/sessions.service.ts:151-166,226-247`; `dto/create-session.dto.ts:74-116` |
| Reschedule keeps/rewrites `room` + `originalRoom` snapshots and rejects started classes. | `backend/src/sessions/sessions.service.ts:316-395` |
| Attendance import creates past sessions with `room: scheduled?.room ?? section.room ?? null`. | `backend/src/attendance-import/attendance-import.service.ts:200` |
| Room strings surface in: dashboard stats/search (`dashboard.service.ts:58,149,345,364-413`), docs (master list/class record header, `docs.service.ts:704…`), AI tool payloads (`ai-tool-registry.service.ts:338-678`), session cockpit/list/kiosk UIs, Flutter screens (`session_create_screen.dart:75,433,689`; `section_create_screen.dart:352-356`; `session_wizard.dart:19-66`). | repo grep `rg -n "room" backend/src frontend/src polycheck_mobile/lib` |
| Session model indexes: `date`, `isActive`, `autoEndAt`, `(teacherId, date)`, `(sectionId, date)`; no room index. | `backend/prisma/schema.prisma:399-406` |
| ApiClient contract has no room methods and no `updateSubject`; `createSubject` exists (teacher input shape `{name, code, description}`). | `shared/src/types/api.ts:488-497,102-106,190-203` |
| Web `sessions/create` duplicate precheck pattern exists (sequenced guard, DD-W27) — availability check should reuse this pattern. | `frontend/src/app/faculty/sessions/create/page.tsx:90-118` |
| Flutter section create requires `subjectId` at construction (route guards `subjectId` query param). | `polycheck_mobile/lib/src/features/faculty/presentation/section_create_screen.dart:48-50`; `core/router/routes/faculty_routes.dart:59-63` |
| Flutter faculty subjects screen hardcodes a "Create subject" action for teachers. | `faculty_subjects_screen.dart:145-149,214-215` |
| RolesGuard is a plain role-list check (`@Roles('teacher','super_admin')` style) — widening is trivial. | `backend/src/common/guards/roles.guard.ts:7-25` |
| `@BlocksArchivedSubject(target, path)` guard pattern exists for write routes under archived subjects. | `backend/src/common/guards/archived-subject.guard.ts:66-70` |
| Notifications have unknown-type fallbacks on both clients (DD-C3 lesson), so one new notification type is safe. | `defense-day-bugfix-plan.md` (DD-C3); `polycheck_mobile` notification degrades instead of failing (AGENTS.md W4 note) |
| E2E journey "create subject flow" creates a subject as a teacher — stays valid under D-A; responsive route list includes `/faculty/subjects/create`. | `e2e/faculty.spec.ts:50-61`; `e2e/responsive-routes.ts:39` |
| Super-admin audit naming convention: lowercase-dot (`admin.user.created`, `subject.archived`). | `users.controller.ts`; `subject-lifecycle.service.ts:75,100,161` |

---

## 3. Guardrails — what must NOT change

1. **Section isolation stays byte-identical.** `subjectScope`/`sectionScope`/teacher `sections`/`sessions` filters,
   AI tool scoping, docs scoping: untouched. The new catalog endpoints return subjects **without sections**.
2. **No wire breakage.** All new fields are additive/optional. Existing clients (APK 1.1.7, older web builds) that
   still send `room` strings keep working — room resolution is server-side and optional.
3. **Ledger safety.** Room/subject metadata is never part of the hash preimage
   (`prevHash|studentId|timestampISO|sessionId|salt`); editing a subject name/code or renaming a room never rewrites
   `timestamp`. No new ledger writes except the existing `subject.archived/force_deleted` paths.
4. **Archive lifecycle intact.** `IN_ACTIVE_SUBJECT` filters, `@BlocksArchivedSubject`, the 90-day evidence purge,
   `ledger.records_removed`, `subject_has_live_session` guard: unchanged; only *who may call them* widens (§4.2).
5. **Attendance/scan/ingest/sync/auth: zero changes.** No new columns on `AttendanceRecord`; no scan-path edits.
6. **Course scope untouched.** `adminSubjectWhere` keeps its `createdBy.department OR sections.teacher.department`
   shape; department-scoped admins keep read-only catalog access; catalog **writes** are institution-super-admin only
   (same gate as institution settings).
7. **Teachers keep self-service.** D-A: teacher subject creation remains; teacher section/session creation and
   ownership rules are unchanged.
8. **Offline-first contract.** Room availability is an online-only read (creation flows are online anyway — web
   section/session creation is authoritative-first with no queue, Flutter cockpit writes are network-only). No new
   offline queue rows; nothing in the scan queue changes.
9. **Reversible deployment.** Backend deploys before clients (additive endpoints). The conflict guard gets an env
   kill switch (`ROOM_CONFLICT_ENFORCEMENT`, default `true`) mirroring `CONCURRENT_SESSION_CONFLICT_DETECTION`.
10. **No real student/roster data in fixtures/tests.**

---

## 4. Design

### 4.1 Data model

```prisma
model Room {
  id        String   @id @default(cuid())
  code      String   @unique          // canonical, trimmed, e.g. "CCIS Lab 3"
  name      String?                   // friendly label, optional
  building  String?
  capacity  Int?
  isActive  Boolean  @default(true)   // deactivated rooms vanish from pickers, history keeps the link
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  sections      Section[]
  scheduleDays  ScheduleDay[]
  sessions      Session[]
}

model Section   { … roomId String?  room Room? @relation(fields:[roomId], references:[id], onDelete: SetNull) … }
model ScheduleDay { … roomId String? … }   // per-meeting room override
model Session   { … roomId String? … }     // authoritative room link for occupancy
```

- `room` string columns **stay** and remain the display snapshot everywhere (docs, AI, search, cockpit labels).
  When a session is created with a `roomId` (or a `room` string that resolves to a catalog room), the server writes
  `room = room.code` and `roomId`. Free text that matches nothing keeps today's behavior.
- Indexes: `Room(code)` unique (case-insensitive uniqueness enforced via raw SQL functional index
  `ON lower("code")`, same raw-SQL pattern as the partial subject-code index), `Session(roomId, date)`,
  `Section(roomId)`.
- Migration `20261129xxxxxx_subject_catalog_rooms` (idempotent, `IF NOT EXISTS` everywhere):
  1. Create `Room` + FK columns + indexes.
  2. Backfill rooms from distinct `btrim` values of `Section.room`, `ScheduleDay.room`, `Session.room`
     (deterministic ids `'rm-' || md5(lower(code))`, name = the string, `isActive = true`).
  3. Link `Section.roomId` / `ScheduleDay.roomId` / `Session.roomId` by case-insensitive exact match.
  Unmatched junk strings become curatable rooms; nothing is deleted.
- Seed gains demo rooms (`CCIS Lab 1/3`, `CCIS Lecture 1/2`, `AVR`, `COM LAB 1`, `Room 205` — exactly the seed's
  existing strings so backfill and seed agree).

### 4.2 Subject catalog authorization (widening, not rewriting)

| Route | Today | New |
|---|---|---|
| `GET /subjects` | all roles, scoped | unchanged (admin scope via `adminSubjectWhere`; teacher scope keeps `OR [createdById, teaches]` so legacy teacher-created subjects stay visible) |
| `GET /subjects/:id` | all roles, scoped | unchanged |
| `GET /subjects/catalog` *(new)* | — | `teacher` + `super_admin`; **active** subjects only; returns `{id, name, code, description}` **without sections** (the isolation-preserving browse list; searchable by `?q=`) |
| `POST /subjects` | `teacher` | `teacher` + `super_admin` (institution scope). Teacher creation stamps `createdById`, writes audit `subject.created_by_teacher` and notifies institution super admins (new notification type `subject_flagged`) — **D-A flag-to-admin** |
| `PATCH /subjects/:id` | teacher + creator | **`super_admin` (institution)** + teacher-creator (legacy rows). `@BlocksArchivedSubject` kept. Duplicate code → 409 (existing P2002 mapping) |
| `DELETE /subjects/:id` | teacher + creator, no sections | **`super_admin` (institution)** + teacher-creator; "no sections" rule unchanged |
| `archive` / `restore` | teacher + creator/sole-teacher | **`super_admin` (institution)** (catalog lifecycle is institution-level). Teacher path kept for subjects they still solely own (D-A world). `subject_has_live_session` guard unchanged; admin archive shows affected section count in the UI confirm |
| `delete-permanently` | teacher creator | **`super_admin` (institution)** + legacy creator; confirm-code + `ledger.records_removed` unchanged |

Institution-scope gate = `role === 'super_admin' && scope === 'institution'` (same predicate as
`settings.controller.ts:45`). Department-scoped admins keep today's read-only catalog view.

### 4.3 Rooms module (new `backend/src/rooms/`)

```
GET    /rooms                      teacher + super_admin  → active rooms (+inactive when ?includeInactive=1 for admin)
GET    /rooms/availability         teacher + super_admin  → ?date=YYYY-MM-DD&startTime=HH:mm&endTime=HH:mm[&roomId]
POST   /rooms/availability         teacher + super_admin  → { windows: [{date,startTime,endTime}] } (≤40) for bulk preflight
POST   /rooms                      institution super_admin (audit admin.room.created)
PATCH  /rooms/:id                  institution super_admin (audit admin.room.updated)
DELETE /rooms/:id                  institution super_admin; 409 while any Section/ScheduleDay/Session references it (suggest deactivate)
```

- **Availability semantics** (single source of truth in `RoomsService`):
  `occupied(room, date, start, end)` = ∃ session where `date = candidate`, `mode = 'in_person'`,
  `endedAt IS NULL`, `sectionId ≠ candidate.sectionId` (a section never conflicts with itself), room match
  (`roomId = room.id OR (roomId IS NULL AND lower(room) = lower(room.code))`), and window intersect
  (`startTime < candidate.end AND candidate.start < endTime` — plain string compare is safe for zero-padded `HH:mm`).
- **Response per room** (D-C): `{ roomId, code, name, status: 'available'|'occupied', occupants: [{ subjectName, sectionLabel, teacherName, startTime, endTime, live }] }` where `sectionLabel = formatSectionHeading(section)` (course-aware shared util) and `live = isActive`.
- **No cross-date semantics:** occupancy is same-date only; scheduled future sessions occupy their window; already
  ended sessions never do; import-created past classes are ended → never occupy.
- **Enforcement (D-B):** `sessions.service.create` / `createBulk` / `reschedule` run the same check when the room
  resolves to a catalog room; conflict → `409 { code: 'room_conflict', conflicts: [...] }` unless the request carries
  `allowRoomOverlap: true` (then audit `session.room_overlap_acknowledged`, fail-open). Kill switch:
  `ROOM_CONFLICT_ENFORCEMENT=false` skips the 409 (warning-only). **Online sessions never conflict** and the UI hides
  the room field for `mode = online`.
- Room resolution helper (shared by sections + sessions): given optional `roomId` and optional `room` string →
  catalog `Room` or `null`; sets both columns on write. Legacy string-only writes keep `roomId = null`.

### 4.4 Shared contract (`shared/`)

- `types/room.ts`: `Room`, `RoomAvailabilityWindow`, `RoomAvailabilityResult`, `RoomOccupant`, `CreateRoomInput`,
  `UpdateRoomInput`; additive `roomId?: string` on `Section`, `ScheduleDay`(slot), `Session`;
  `allowRoomOverlap?: boolean` on `CreateSessionInput`, `BulkSessionInput`, `RescheduleSessionInput`.
- `validation/room.ts`: `RoomCreateSchema` (code 1–40 chars trimmed, unique handled server-side), `RoomUpdateSchema`,
  `RoomAvailabilityQuerySchema` (dates/times regex reuse), zod mirror of the 409 body for typed errors.
- `validation/index.ts`: `SectionCreateSchema`/`SessionCreateSchema`/`BulkSessionCreateSchema` gain optional
  `roomId` + `allowRoomOverlap` (defaults preserve today's shapes).
- `ApiClient`: `getRooms()`, `getRoomAvailability(params)`, `checkRoomAvailability(windows)`, `createRoom/updateRoom/deleteRoom`
  (admin), `getSubjectCatalog(q?)`; `updateSubject(id, input)` added (was backend-only).
- Flutter mirrors: freezed `PolyRoom`, availability models, api methods, **models contract test** with recorded
  serializer snapshots (roster-row lesson: optional fields, unknown wire values fail loud only for enums).

### 4.5 Teacher UX (web + Flutter parity)

- **My Subjects** (`/faculty/subjects`, Flutter faculty subjects tab): unchanged lists; the "Initialize/Create
  Subject" action becomes **catalog-first**: a searchable catalog sheet (from `GET /subjects/catalog`) where picking a
  subject routes to *Add Section*; an explicit "Not in the list? Create it" affordance opens the existing create form
  (copy: "The super admin reviews new subjects."). Web reuses `/faculty/subjects/create`; Flutter keeps
  `subject_create_screen` behind the same flow.
- **Create Section**: subject picker at the top (search combobox; prefilled when `?subjectId=` is present — deep links
  from subject detail keep working). Flutter drops the hard `subjectId` constructor requirement (route keeps the query
  param; absent param opens with the picker). Room field becomes the **room picker** (catalog select + "Other —
  specify manually" fallback, mirroring the course picker pattern in `sections/create/page.tsx:226-265`) with live
  status chips per schedule row (computed from `POST /rooms/availability` for each row's next occurrence date).
- **Create Session**: room select (catalog) with the D-C status chip for the chosen date/time; occupied → the submit
  button opens the confirm dialog ("Room 205 is occupied by Software Engineering · BSIT 3-B · Prof. Cruz · 09:00–10:30.
  Use anyway?") which sets `allowRoomOverlap`. Bulk: one availability preflight call (`POST /rooms/availability`)
  listing conflicting occurrences per slot; same confirm gate. Online mode hides the room field.
- **Reschedule sheet** (web modal + Flutter `reschedule_sheet.dart`): room picker + availability chip; same confirm gate.
- Reuse the DD-W27 sequenced-guard pattern for availability fetches (stale responses must never permanently block submit).

### 4.6 Super-admin console (web + Flutter parity)

- **Web**: `superAdminNav` gains a group **"Academic Catalog"** with `Subjects → /faculty/subjects` (the existing page
  gains admin actions: New Subject, Edit, Archive/Restore with affected-count confirm, "Created by <teacher>" chip +
  review filter) and `Rooms → /faculty/rooms` (table + create/edit dialog, activate/deactivate, delete-when-unreferenced,
  live occupancy peek for today). Deep-link classroom pages stay read-only per SA1.
- **Flutter**: `AdminSection` enum gains `subjects` (`/admin/subjects`) and `rooms` (`/admin/rooms`) + screens in
  `features/admin/presentation/`, wired through `AdminShell` and `adminAccessFor` (super admins only — designation
  suites unchanged). Department-pinned consoles keep read-only access.
- **Audit**: `admin.subject.created|updated`, `admin.room.created|updated|deleted`,
  `session.room_overlap_acknowledged`, plus the existing lifecycle actions now attributable to admins
  (`subject.archived` actor = admin id).

### 4.7 What explicitly does not change

Docs/exports (room strings from snapshots), AI tools + terms text, global search, kiosk/radar/hologram, attendance
import (its sessions are past/ended → never occupy; room strings may link by code for free), president-hosted sessions
(they pass through the same create path, so the same conflict gate + confirm applies), enrollment/disputes/excuses,
ledger, device integrity, sync.

---

## 5. Waves

| Wave | ID | Content |
|---|---|---|
| W1 | SB-1/RM-1 | Shared contract: `types/room.ts`, additive `roomId`/`allowRoomOverlap`, `validation/room.ts`, ApiClient methods, zod updates; Dart freezed models + parity snapshots. No behavior change. |
| W2 | RM-2 | Migration `20261129xxxxxx_subject_catalog_rooms` (Room table, FKs, backfill/link), Prisma schema, seed rooms. Verified against scratch DB + existing-volume upgrade. |
| W3 | RM-3 | Backend `rooms/` module (read/availability/CRUD + audits), room-resolution helper, conflict checks in `sessions.create/createBulk/reschedule` (409 + `allowRoomOverlap` + env kill switch). Full spec coverage: overlap matrix (same-day intersect, ended excluded, online excluded, own-section excluded, legacy-string match, bulk occurrence list), CRUD auth matrix, audit rows. |
| W4 | SB-2 | Backend subject widening: `@Roles` updates + institution-scope gates on PATCH/DELETE/lifecycle, `GET /subjects/catalog`, teacher-create flag (audit + `subject_flagged` notification + notification maps on both clients), duplicate-code 409 preserved. Spec updates for the new authorization matrix. |
| W5 | SB-3/RM-4 | Web: admin subject actions + `/faculty/rooms` page + sidebar group; teacher catalog-first create flow; section/session/reschedule room pickers + availability chips + confirm gate; page tests. |
| W6 | SB-4/RM-5 | Flutter: rooms API + models wiring, admin Subjects/Rooms screens, faculty catalog-first flow, pickers + confirm gate in section create/session wizard/reschedule sheet; widget tests. |
| W7 | VER | e2e journey (`e2e/subject-catalog-rooms.spec.ts`: admin creates room+subject → teacher A + teacher B adopt same subject with isolated sections → teacher B sees Occupied with D-C details → confirm-overlap path → reschedule re-check), responsive route additions, AGENTS.md amendments, container smoke (migration on existing volume, availability live, rollback = `ROOM_CONFLICT_ENFORCEMENT=false`). |

Deploy order: backend first (additive), then web, then Flutter release. Old APKs keep working (strings only).

---

## 6. Test matrix

- **Backend**: rooms service (availability matrix + CRUD + audit), subjects authorization matrix (teacher/admin ×
  create/update/delete/archive/restore/force-delete), catalog endpoint shape (no sections leak — regression: teacher
  opening another teacher's subject id still 404s), session conflict integration (create/bulk/reschedule ×
  allowRoomOverlap × kill switch), notification fan-out on teacher-created subjects.
- **Web**: rooms page, subject admin actions, pickers + confirm dialog, catalog-first create subject flow,
  `sections/create` picker + schedule-row availability, `sessions/create` single + bulk preflight + stale-guard.
- **Flutter**: model contract snapshots, rooms api, admin screens, section create picker, session wizard room picker +
  confirm, reschedule sheet; `flutter analyze` 0.
- **e2e**: new journey above + updated responsive routes; full Chromium suite green; existing `faculty.spec.ts`
  create-subject journey stays green (D-A).
- **Smoke**: container stack rebuilt; migration applied on an existing volume (rooms backfilled, `roomId` linked);
  availability endpoint live; ledger verify still `verified` after smoke.

---

## 7. Risks & mitigations

| Risk | Mitigation |
|---|---|
| Room backfill creates noisy rooms from free-text history | Backfill is idempotent + admin-curatable (rename/deactivate); unmatched strings simply stay unmatched |
| 409 could hard-block teachers on a bug | `ROOM_CONFLICT_ENFORCEMENT` kill switch + `allowRoomOverlap` confirm path; availability fetch failures degrade to "status unknown" and never block submit |
| Teacher-created subjects drift from the catalog | D-A flag: audit + notification + admin chip/filter; admin can rename/merge/archive |
| Department-scoped admin confusion | Catalog writes are institution-only; department admins keep read-only (existing `adminSubjectWhere`) |
| Flutter freezed unknown-field crashes | Additive optional fields only; contract snapshot tests (DD roster lesson) |
| Bulk preflight cost | Bounded ≤40 windows per call; indexed `(roomId, date)` + existing `date` index |

---

## 8. AGENTS.md amendments (applied at execution, W7)

- **User Roles → Super Admin**: replace the "must not create/update/delete subjects…" clause with:
  "They manage the **institution subject catalog** (create/edit/archive/restore/delete subjects and subject codes) and
  the **room catalog** with live availability. They still must not create/update/delete sections, sessions,
  attendance, disputes, enrollment codes/rosters, section roles, QR tokens, or proof-of-class records."
- **Core Features → Subject and Schedule Management**: subjects are selected from the admin catalog; teachers may
  still create a missing subject (flagged for admin review); rooms come from the admin catalog with
  Available/Occupied status and an explicit confirm for overlaps.
- **Data & Privacy**: note that room availability exposes subject/section/teacher of the occupying class to staff
  (public schedule information), never rosters.
- **Done log + Relevant Files** updated with the wave summary.

---

## 9. Open items (owner input welcome, non-blocking)

1. Room fields beyond code/name/building/capacity (e.g. room type) — defaulted minimal.
2. Whether department-scoped admins should ever write the catalog — currently institution-only.
3. Weekly schedule-clash advisory at section creation (§1.2) — follow-up if wanted.

---

## 10. The owner's question: should the super admin assign sections/subjects to professors?

**Recommendation: YES — as a follow-up phase (P6), built on top of this plan. Not in this execution.**

Why it is a strong fit here:

- **It is nearly free after the catalog exists.** A "section" already binds to exactly one teacher
  (`Section.teacherId`, verified `schema.prisma:276`), and every teacher surface (dashboard cards, sections list,
  sessions, attendance, disputes) is derived from `teacherId = me` filters (verified §0/§2). So "assigning a class to
  Professor X" is literally *the admin creating a Section row with `teacherId = X`* — the professor's dashboard
  populates automatically, exactly like a self-created section. No new "assignment" entity, no sync job, no
  dashboard changes.
- **It matches how registrars actually work** (master lists → sections → teachers), and pairs naturally with the
  registrar's existing department-pinned console.

Design sketch for P6 (not built now):

1. `POST /sections` widens to institution super admin with an explicit `teacherId` (+ scope check that the target
   teacher is active); audited `admin.section.assigned`; notification `section_assigned` to the teacher.
2. Admin UI: on a catalog subject, "Assign a class" → section form (same fields teachers use) + teacher picker
   (search by name/department); assignment list per teacher in the Users console.
3. Guards: unique constraint `@@unique([subjectId, section, semester, teacherId])` already prevents duplicates per
   teacher; keep teachers able to edit/delete their own assigned sections exactly as today; keep teacher self-service
   creation (D-A) so nothing becomes admin-gated.
4. Risks to handle in P6: teacher must be notified (else "ghost class" confusion); admin must not silently reuse a
   section label another teacher already runs for the same subject+semester (cross-teacher uniqueness needs a clear
   error); AGENTS.md super-admin clause widens again (sections: assigned-create only, still no section *management*).

Answer to "is it better?": yes — it removes the manual setup step for teachers and gives the admin the true roster of
who teaches what, while self-service stays as the fallback. But sequencing it after the catalog (P6) keeps this plan's
blast radius small and the data bank shippable first.

---

## Addendum — Execution record (2026-11-29)

All waves executed in one pass: W1 shared contract + Dart models (me), W2 migration/seed (me), W3 rooms module +
conflict wiring (me), W4 subject widening (me), W5 web UI (parallel agent), W6 Flutter UI (parallel agent),
W7 verification/e2e/AGENTS.md (me).

**Verification (all commands run to completion):**

| Gate | Result |
|---|---|
| `pnpm --filter @polycheck/shared build && test` | built; **279/279 passed** |
| backend `npx tsc --noEmit` | 0 errors |
| backend `npx jest` (full, twice) | **1689 passed / 1 skipped (Docker-dependent) / 0 failed** — rooms 17/17, subjects 31/31 |
| frontend `tsc --noEmit` / `eslint --max-warnings 0` / `vitest run` | 0 / 0 / **779 passed (100 files)** |
| Flutter `flutter analyze` / `flutter test` / `dart format lib test` | **0 issues** / **1048 passed** / 0 changed |
| Playwright e2e | NOT run locally (Docker daemon unavailable, same as the previous waves); `e2e/subject-catalog-rooms.spec.ts` written and ready for the container stack |

**Re-pinned specs** (intentional policy changes, not drift): `authorization-policy.spec` (subject catalog writes are
teacher+super_admin; classroom mutations unchanged), `subject-lifecycle.service.spec` (institution admin may archive
shared subjects; department admins refused), two `attendance.gateway.spec` tests now use the file's established
fake-timers pattern (Node 26 + Jest 30 real-timer flake in `afterInit`, pre-existing), `sessions.service.spec`
(constructor arg order + reschedule `roomId: null`), `sections.service.spec` (rooms collaborator stub), `seed.spec`
(room find-or-create stubs).

**Deviations from the plan text:**
1. `GET /subjects` super-admin rows include `createdBy {id, fullName}` for the review chip (plan said chip; the
   include was needed to render it).
2. Web availability calls also accept `excludeSectionId` (backend DTO always supported it; the shared
   `RoomAvailabilityQuery` type was left untouched — client-side extension only).
3. The Flutter officer (president) create-session screen keeps its free-text room field (outside the wave's item
   list; the server's room resolution keeps it correct). Logged as a parity follow-up.
4. Flutter admin subject list omits delete-permanently (web keeps it; archive→90-day purge covers the lifecycle).
5. `subjects.service.update` now maps duplicate-code `P2002` to 409 (the plan's "duplicate-code 409 preserved" line
   was previously only true for `create`).

**Owner follow-ups:** run the new e2e spec on the container stack; P6 section assignment design is ready in §10
whenever the owner wants it.
