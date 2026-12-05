# Polycheck — Unified Development Guide

> **Mobile is Flutter only (2026-11-27).** The React Native app that lived in `android/` was deleted. Ignore
> older notes in this file about it, React Native parity, Expo, NativeWind or EAS; they are history. Mobile
> work happens in `polycheck_mobile/`.

## Project Overview

Polycheck is a unified web and mobile attendance management system for the Polytechnic University of the Philippines (PUP). It digitizes attendance through QR code scanning and geolocation verification. It is built as an offline-first system, working fully without internet and syncing to the cloud when connectivity is available.

**System name:** Polycheck
**Roles:** Super Admin, Admin (Teacher/Instructor), Student

## Directory Structure

```
polycheck/
├── AGENTS.md               # This file — project knowledge base
├── package.json            # pnpm workspace root
├── pnpm-workspace.yaml     # workspace member definitions
├── turbo.json              # Turborepo pipeline config
├── shared/                 # Shared TypeScript package
│   ├── package.json
│   └── src/
│       ├── types/          # Domain type definitions
│       ├── validation/     # Zod validation schemas
│       └── utils/          # Utility functions (Haversine, token helpers)
├── frontend/               # Next.js web dashboard
│   ├── package.json
│   └── src/
│       ├── app/            # Next.js App Router pages
│       ├── components/     # React components
│       └── lib/            # API client, hooks
├── polycheck_mobile/       # Flutter Android app (the only mobile client)
│   ├── pubspec.yaml
│   └── lib/src/
│       ├── core/           # API client, offline database + sync, router, theme
│       └── features/       # Student, faculty, admin and shared screens
├── backend/                # NestJS API (30+ modules, Prisma, Swagger)
│   ├── src/
│   │   ├── main.ts         # Bootstrap, Swagger, CORS, health checks
│   │   ├── app.module.ts   # Root module
│   │   ├── auth/           # Better Auth strategies, JWT guards
│   │   ├── attendance/     # Check-in logic, validation, geofencing
│   │   ├── sessions/       # QR generation, activation, permissions
│   │   ├── sections/       # CRUD, enrollment, student management
│   │   ├── subjects/       # Course-level CRUD
│   │   ├── disputes/       # Dispute review and resolution
│   │   ├── dashboard/      # Aggregated stats for teachers & students
│   │   ├── sync/           # Offline sync engine
│   │   ├── prisma/         # Schema, migrations, seed data
│   │   ├── realtime/       # WebSocket gateway, Redis adapter
│   │   ├── proofs/         # Proof-of-class photo uploads
│   │   ├── settings/       # Institution-level configuration
│   │   ├── users/          # User management, roles
│   │   ├── section-roles/  # Per-section role assignments
│   │   ├── session-permissions/ # Per-session access control
│   │   ├── health/         # Readiness/liveness probes
│   │   ├── observability/  # Logging, metrics, tracing
│   │   └── common/         # Config, env validation, shared providers
│   ├── prisma/             # Schema & seed scripts
│   └── dist/               # Compiled output
└── documentation/
    └── PUP_Attendance_System_Plan.md
```

## Tech Stack

| Layer | Technology |
|---|---|
| Web dashboard | Next.js 15 (App Router), shadcn/ui, Tailwind CSS |
| Mobile app | Flutter (Dart), Riverpod, go_router, freezed, drift, dio |
| Backend API | NestJS (Node.js) |
| Database | PostgreSQL (via Prisma ORM) |
| Local database | SQLite via drift |
| Real-time Updates | WebSockets (Socket.IO) |
| Caching & Queues | Redis (WebSocket Adapter, Cache Store, BullMQ) |
| Authentication | Better Auth (HttpOnly web cookie + signed mobile bearer) |
| Monorepo | pnpm workspaces + Turborepo |
| Shared code | `@polycheck/shared` package |

## User Roles

### Super Admin
Department heads, program chairs, PUP officials. Highest access — sees data across all teachers and subjects. Manages teacher accounts, configures institution settings, generates reports. Does not manage day-to-day attendance.

Super Admin capabilities are limited to scoped oversight, reports/exports, global lookup, audit, user account administration (including teacher/student creation, role changes, super-admin provisioning, status changes, and password resets), institution settings, the **institution subject catalog** ("data bank": create/edit/archive/restore/delete subjects and subject codes; teacher-created subjects arrive flagged for review) and the **room catalog** with live availability. Super Admins have read-only access to classroom resources, reachable only through explicit lookup (Global Search or a direct deep link) — never through dashboard feeds or proactive navigation. They must not create/update/delete sections, sessions, attendance, disputes, enrollment codes/rosters, section roles, QR tokens, or proof-of-class records.

### Teacher / Instructor
Creates subjects, configures class schedules, generates QR codes per session, sets geofences, defines check-in time windows. Views attendance records for their classes. Flags anomalies.

### Student
Primary interface is the mobile app, with a web dashboard for schedule and subject views. Has a digital student ID. Views class schedules. Checks in by scanning teacher's QR code. Views own attendance history. Can submit disputes and enroll via enrollment code. Student officers (President, QAC) can create sessions and upload proof of class.

## Core Features (v1)

### QR Code Attendance
- QR codes are cryptographically signed tokens, not static images
- Unique per session, expires in 2–5 minutes (teacher-configured)
- Signed locally on teacher's device using provisioned private key pair
- Server retains public key, verifies on sync
- Token carries signed `issuedAt` — device clock is irrelevant to expiry

### Geolocation Attendance Gating
- Teacher configures a circular geofence (GPS coords + 30–50m radius)
- Geofence cached on student's device during pre-session sync
- Haversine distance calculated locally on student's device at scan time
- Rejected immediately if outside geofence
- Server re-validates coordinates on sync

### Digital Student ID
- Full name, student number, program, year level, profile photo
- Bound to verified account and device installation
- Cannot be transferred or screenshotted for proxy use

### Subject and Schedule Management
- The institution super admin owns the **subject catalog ("data bank")**: subjects + codes are created/curated centrally; teachers browse it (`GET /subjects/catalog`, no section data attached) and adopt a subject by creating their own section under it. Two teachers on the same subject never see each other's sections (every surface filters by `teacherId`). Teachers can still create a subject missing from the catalog — it is flagged for admin review (audit `subject.created_by_teacher` + `subject_flagged` notification).
- Rooms come from the super-admin **room catalog**: pickers show **Reserved at this time** (cannot be booked), **Also used, not reserved** or **Available**. Face-to-face classes reserve a catalog room by default; a reservation cannot be overridden and lasts the scheduled time unless the professor releases it or an institution admin cancels it. Overlaps get `409 room_conflict` (`ROOM_CONFLICT_ENFORCEMENT=false` turns refusals off).
- Teachers create sections with subject (from the catalog), section, course, room, schedule (days/time), semester
- Enrollment via teacher-manual or per-subject enrollment code
- Codes: 6–8 alphanumeric chars, teacher-set expiry (typically first 2 weeks), can be regenerated if leaked

### Attendance Records and Reporting
- Every check-in logged with: timestamp, GPS, device ID, outcome
- Categorized as: Present, Late (past grace period), Absent
- Teachers see per-session and per-student summaries
- Super Admins see department-wide / institution-wide reports
- Filters: subject, teacher, date range, student
- Exportable records

### Section Roles (President / QAC)
- Teachers assign student officers per section: President and QAC (Quality Assurance Coordinator)
- A President with an active permission can create as many **in-person** sessions as the professor allows (default 1), and start and end only those; the professor can still run them too
- QAC members (several per section) upload class photos while a class is ongoing
- Session permissions last 8 hours, 24 hours or a custom 1-168 hours and allow 1-20 sessions; they can be revoked

### Proof of Class
- Only QAC members of the section (and the session's teacher) can upload classroom photos
- Photos timestamped and associated with the session for audit
- Teachers can delete proof-of-class submissions
- Serves as verification that a class meeting actually occurred

## Anti-Cheat System (v1)

| Cheat Scenario | v1 Solution | v2 Solution |
|---|---|---|
| Sending QR to absent friend | Short expiry + geolocation check + server re-validation | — |
| Logging into absent student's account | Single active session per student account (Better Auth, `auth.session-policy`); staff may keep concurrent devices | Optional device binding |
| GPS spoofing | Coordinate plausibility monitoring | SafetyNet / DeviceCheck attestation |
| Screenshot replay of QR | Signed `issuedAt` + server expiry check + reject-on-duplicate | — |

## Offline-First Architecture

### Key Principles
- Every critical in-class action works without internet
- Internet needed only for sync, not for operation
- Local SQLite DB is source of truth during class

### Session Configuration vs Activation
- **Session configuration** (create subject, set geofence, schedule): Requires internet. One-time per subject per semester.
- **Session activation** (generate QR code for class meeting): Works offline. Uses pre-configured cached data.

### Pre-Session Sync
- Students must open Polycheck while connected at least once before class day
- Syncs geofence configs and subject data to local device
- Without pre-sync, student cannot scan (acceptable constraint)

### Sync Conflict Resolution
- Reject-on-duplicate: first arrival for token+student pair wins
- Duplicates flagged for teacher review
- Non-conflicting records from different students insert normally regardless of arrival order

### Clock Drift Prevention
- `issuedAt` timestamp signed into token payload
- Local expiry check reads signed timestamp, not device clock
- Server uses its own clock for authoritative expiry check on sync

### Server-Side Re-Validation
Every synced record checked for:
1. Token signature validity (via teacher's public key)
2. Timestamp within session window
3. GPS coordinates within geofence
4. No duplicate token+student pair
Any failure → marked as `disputed`, surfaced to teacher

### Real-Time Updates & Caching
For real-time updates and low-latency validation during peak attendance check-in windows, the system utilizes WebSockets (via Socket.IO) and Redis:
* **WebSockets**: Established between the NestJS backend and the teacher's dashboard (web/mobile). As students sync their locally generated attendance records to the backend, the backend pushes these successful check-ins instantly to the active session view.
* **Redis**: Acts as an in-memory data store and event broker:
  * *WebSocket Adapter*: Enables horizontal scaling of WebSocket connections. If multiple server instances are running behind a load balancer, Redis Pub/Sub coordinates and broadcasts WebSocket events across Server instances.
  * *Active Session Caching*: Active geofence coordinates and QR token metadata are cached in Redis with a TTL matching the session's duration. The backend validates coordinates against the cache in microseconds without hitting the PostgreSQL database.
  * *Rate Limiting*: Limits scan submission attempts per student/device ID using a Redis-backed rate limiter to prevent geofence-spoofing brute-force attacks.
  * *Job Queues (BullMQ)*: Manages batch processing of offline sync payloads asynchronously, ensuring the main HTTP server thread remains unblocked.

## Design System

### Color Palette
| Token | Hex | Usage |
|---|---|---|
| Maroon (Primary) | `#7B1113` | Buttons, nav bars, headers, active states |
| Deep Maroon (Dark) | `#4A0A0B` | Hover/pressed states, sidebar, dark mode surfaces |
| Golden Yellow (Accent) | `#FFDF00` | Highlights, badges, CTA emphasis, icons |
| White (Light base) | `#FFFFFF` | Background, cards, text (light mode) |
| Black (Dark base) | `#0A0A0A` | Background (dark mode) |

### Semantic Status Badges
- **Present**: Golden yellow bg + deep maroon text
- **Late**: Maroon bg + white text
- **Absent**: Deep maroon bg + golden yellow border
- **Pending**: White bg + maroon text
- **Disputed**: Deep maroon bg + golden yellow icon

### Typography
- Headings / app name: Lora (warm, rounder serif — readable, academic character)
- Body text / labels / forms / tables: DM Sans (clean sans-serif)
- Same fonts via Google Fonts on web and mobile

### Components
- Web: shadcn/ui configured with PUP color tokens
- Mobile: react-native-reusables (shadcn port) with same tokens via NativeWind
- Consistent visual language across both platforms

### Dark Mode
- Base: `#0A0A0A` black
- Surfaces/cards: Deep maroon `#4A0A0B`
- Accent: Golden yellow (same as light mode)
- Text: White
- Interactive elements: Maroon

### Mobile-Specific
- NativeWind for Tailwind-compatible classes on React Native
- QR scanner: full-screen camera + maroon overlay frame + gold alignment guide
- Digital ID card: physical ID card style with PUP maroon header

## Data & Privacy

- Full audit trail: who, which device, GPS, timestamp, outcome
- NestJS guards enforce role-based access (via Casl / custom RBAC):
  - Students: own records only
  - Teachers: their subjects only
  - Super Admins: all records in scope
- GPS stored for audit + anomaly detection (student consent at onboarding)
- Device fingerprints for session binding only

## v1 Exclusions (Future)
- Device binding via fingerprint
- OS-level attestation (SafetyNet / DeviceCheck)
- SIS integration
- Auto excuse / leave request workflows
- Push notifications for schedule reminders

## Development Conventions

### Package naming
- `@polycheck/shared` — shared types, validation, and utilities
- `@polycheck/frontend` — web dashboard
- `polycheck_mobile` — Flutter mobile app (not a pnpm package)

### NPM Scripts (root)
- `pnpm dev` — run all apps in dev mode
- `pnpm build` — build all packages
- `pnpm lint` — lint all packages

### Mobile styling
- Use the shared theme tokens (`BrandTheme.of(context)`) and the widgets in `polycheck_mobile/lib/src/core/widgets/`
- Zero-radius corners and 1px borders, matching the web

### Shared package imports
```typescript
import { User, Subject, Session } from '@polycheck/shared'
import { haversineDistance } from '@polycheck/shared/utils'
```

### API Client Pattern (both apps)
```typescript
// Web: NEXT_PUBLIC_API_URL=http://localhost:4000/api
// Mobile: --dart-define=API_BASE_URL=... must be reachable from the device and end in /api.
// Both clients always call the NestJS API; offline mobile reads use SQLite cache.
```

### Git commit style
- Conventional commits: `feat:`, `fix:`, `refactor:`, `docs:`, `chore:`
- Imperative mood, no period
- Max 72 chars subject line

### Feature Parity Gate (web + Flutter)
- **Shared contract first:** a new capability starts as types/schemas/validation in `@polycheck/shared`, mirrored by the Dart models.
- **Every UI feature ships on web *and* in the Flutter app**, or the PR states a one-line justification ("super-admin-only", "native-only", "web-only").
- **Shared behavior changes require both clients:** update the web and Flutter consumers and their tests in the same change.

### Offline-first contract (web + mobile)
- Reads: network-first, fall back to the local cache (IndexedDB on web, SQLite on mobile).
- Writes: authoritative-first; on connectivity failure enqueue and show "saved on device" (never fake success).
- Sync: the existing backend contract (`/sync/attendance/batches` + receipt polling) is the only replay path; terminal evidence is retained for review and removed from optimistic views.
- Time: validity decisions read the signed `issuedAt` plus the cached `/health` clock offset, never the raw device clock.
- Web queue lives in `frontend/src/lib/offline/*`; SW caching is an app-shell optimization only and never touches credentials.

## Progress

### Done
- Replaced Expo default icon with PUP logo in relevant mobile files.
- Redesigned student and faculty tab bars as floating detached rounded bars with `useSafeAreaInsets`.
- Fixed sessions tab icon hiding on sub-screens via `display: none`.
- Added full-screen map mode, pin-drag (toggle `scrollEnabled` on parent ScrollView), and radius slider using `pageX` + `measureInWindow`.
- Created `CreateSubjectScreen` with form fields, schedule builder, auto-generated enrollment code.
- Added `createSubject` method to both mobile and web mock APIs.
- Made subject cards tappable on both mobile (`Pressable`) and web (`<Link>` wrapping the card).
- Created subject detail page `(faculty)/subjects/[id].tsx` (mobile) with student list, 10‑per‑page pagination, search, attendance stats overview (P/L/A badges + rate bar), enrollment code reset/disable.
- Created student detail page `(faculty)/student/[id].tsx` (mobile) with flippable PUP ID card (front: maroon header + logo, photo, student details; back: magnetic stripe, conditions, emergency contact, QR), remove-from-subject with confirm, attendance-per-session list with 5‑per‑page pagination and tap-to-cycle status.
- Created `/faculty/subjects/[id]` web page (subject detail: info card, enrollment code, stats, search, student list with pagination).
- Created `/faculty/students/[id]` web page (student detail: PUP ID card, remove from subject, attendance-per-session with 5‑per‑page pagination and cycle buttons).
- Mock student data contains 8 entries (s-001 to s-008) with 19 sessions and 55 attendance records.
- Added 10 mock API methods to both mobile and web: `getSubjectStudents`, `getStudent`, `getSubjectSessions`, `getStudentAttendanceForSubject`, `updateAttendanceStatus`, `addAttendanceRecord`, `removeStudentFromSubject`, `resetEnrollmentCode`, `disableEnrollmentCode`, `createSubject`.
- Fixed nested `<a>` hydration error on web subjects page (outer card changed from `<Link>` to `<div onClick={router.push(...)}>`, inner "View Sessions" changed from `<button onClick={router.push(...)}>` back to `<Link>` with `stopPropagation`).
- Fixed hooks-order violation in web `StudentDetailPage` (moved `useMemo` calls above early return).
- Added font weight utility classes to `global.css` (`--font-sans-medium`, `--font-sans-semibold`, `--font-sans-bold`).
- Registered `subjects/[id]` and `student/[id]` routes in faculty layout with `href: null` and tab bar hidden.
- Added full week (Mon–Sun) to `DayOfWeek` type, zod enum, and both create forms (previously Mon–Fri only).
- Added optional `room` field to `ScheduleDay` type, validation, mock subjects, both create forms, and all display pages (subject detail, subject list).
- Added optional `room` field to `Session` type, mock API `createSession`, both session create forms, and session list display.
- **Web**: Fixed `AttendanceOverview` duplicate "Absent" column bug (removed 6th duplicated column + updated colSpan).
- **Web**: Wired report filters (teacher dropdown + date range) — now recalculates summaries from filtered attendance records.
- **Web**: Made faculty student detail ID card flippable (tap to flip; back face shows magnetic stripe, conditions of use, emergency contact lines, QR code placeholder).
- **Web**: Created read-only student subject detail page at `/student/subjects/[id]`.
- **Web**: Made student subject cards in "My Subjects" tab tappable — wraps each in `<Link>` navigating to the new detail page.
- **Android**: Added "View Sessions" button + copy enrollment code (via `expo-clipboard`) to faculty subject cards.
- **Android**: Created read-only student subject detail page at `(tabs)/subject-info/[id]` registered with `href: null`.
- **Android**: Made student dashboard cards tappable (both Today's Schedule and new "My Subjects" section) — navigates to `subject-info/[id]`.
- Installed `expo-clipboard` in mobile project.
- **Types**: Removed `tokenWindowSeconds` from `Session`, replaced with `qrValidityMinutes: number`. Added `qrGeneratedAt?: string`. Added `'disputed'` to `AttendanceStatus`. Added `manuallySet?: boolean` to `AttendanceRecord`. Added `disputed: number` to `AttendanceSummary`. Updated `QRTokenPayload`: `windowDurationSeconds` → `validityMinutes`, added `gracePeriodMinutes`.
- **Validation**: `SessionCreateSchema` — removed `tokenWindowSeconds`, added `qrValidityMinutes` (min 1, current max 15), added optional `endTime`, `room`, and a grace period capped at 60 minutes.
- **Token utils**: `isTokenExpired` replaced with `isTokenInValidityWindow(payload)` returning `{ valid, inGrace }`. `createQRTokenData` now takes `validityMinutes` + `gracePeriodMinutes`.
- **Mock data**: Updated all 14 sessions to use `qrValidityMinutes`. Added 3 attendance records (2 disputed + 1 manuallySet). Updated all summaries with `disputed: number`.
- **Mock APIs (both)**: Added `generateQrCode(sessionId, validityMinutes)`, `submitScan(...)`, `endSession(sessionId)`, `getDisputedRecords(sessionId?)`, `resolveDispute(recordId, resolution, newStatus?)`. Updated `checkAttendance` with timeline logic (QR validity → Present, grace period → Late, expired → Absent). Updated `createSession` to accept `qrValidityMinutes`.
- **Dependencies**: Installed `react-native-qrcode-svg`, `expo-sharing`, `react-native-svg` (mobile). Installed `qrcode`, `@types/qrcode` (web).
- **Mobile session activation** (`sessions/[id].tsx`): Full overhaul — real QR rendering via `react-native-qrcode-svg`, QR validity prompt modal (teacher enters minutes), countdown timer, student roster with all enrolled students, summary stats (P/L/A counts), filter tabs, tap-to-cycle status per student, manual-set indicator icon, full-screen QR modal, share button (copies token to clipboard), End Session button with confirmation, refresh button.
- **Mobile student scan** (`scan.tsx`): Wired `CameraView` with `onBarcodeScanned` for real QR scanning, decodes token payload via `decodeTokenPayload`, gets GPS via `expo-location`, calls `submitScan` with Present/Late based on QR window, manual code entry fallback, gold corner frame overlay retained.
- **Mobile disputed records page** (`(faculty)/disputes.tsx`): Lists all disputed records grouped by session, shows dispute reason with icon, tap to open review modal with Accept (→Present), Reject (→Absent), Override to any status.
- **Mobile faculty layout** (`_layout.tsx`): Added disputes tab with `gavel` icon.
- **Mobile faculty dashboard** (`dashboard.tsx`): Fixed subject cards → navigate to `subjects/[id]` (was incorrectly navigating to sessions).
- **Mobile create session** (`create.tsx`): `qrValidity` replaces `tokenWindow` in form; `VALIDITY_OPTIONS` (5..60 min) replaces `TOKEN_OPTIONS`.
- **Web session activation** (new `faculty/sessions/[id]/page.tsx`): Same features as mobile — QR generation via `qrcode` library, student roster, manual override, End Session, full-screen QR modal, share/download.
- **Web disputed records** (new `faculty/disputes/page.tsx`): Same as mobile — dispute cards, review modal with Accept/Reject/Override.
- **Web sidebar** (`sidebar.tsx`): Added `Gavel` icon import and "Disputes" nav item to teacher navigation.
- **Web create session** (`sessions/create/page.tsx`): `qrValidity` replaces `tokenWindow` slider (displayed in minutes).
- **Web dashboard** (`faculty/page.tsx`): Disputes stat card now uses `api.getDisputedRecords().length` instead of hardcoded 0.
- **Bug fixes (type-check)**: Fixed missing `disputed` in status color maps (`StatusBadge.tsx`, web + mobile student detail pages). Replaced `activateSession()` calls with navigation to session detail pages in both sessions lists. Removed unused imports/variables in session activation page. Fixed broken `isTokenInValidityWindow` import in web mock-api.ts.
- **Subject→Section refactor**: Split `Subject` type into `Subject` (parent/course: id, name, code, description) and `Section` (child/class instance: id, subjectId, section, room, schedule, semester, teacherId, teacherName, enrollmentCode, enrollmentCodeExpiry, studentCount). Updated `Session.sectionId`, `AttendanceRecord.sectionId`, `AttendanceSummary.sectionId`, `Enrollment.sectionId`, `Student.enrolledSectionIds`. Updated validation schemas with `SubjectCreateSchema` and `SectionCreateSchema`. Restructured mock data: 4 parent subjects + 5 sections with updated enrollments, sessions, attendance. Rewrote both mock APIs: `getSubjects()` (no args) + CRUD for parent Subject, `getSections()` + CRUD for child Section. Renamed methods: `getSubjectStudents` → `getSectionStudents`, `getSubjectSessions` → `getSectionSessions`, `getStudentAttendanceForSubject` → `getStudentAttendanceForSection`, `removeStudentFromSubject` → `removeStudentFromSection`. A deterministic QR placeholder was used temporarily during this refactor; scanner-compatible QR libraries were restored later. Fixed all 25 UI files across mobile and web for the new data model.
- **Navigation hierarchy**: Fixed route structure to match the Subject→Section data model. `/faculty/subjects` now lists parent Subjects (courses) instead of Sections. `/faculty/subjects/[id]` shows a Subject's sections in a grid. New `/faculty/sections/[id]` route created for section detail (students, enrollment code, attendance). Updated all navigation links across faculty dashboard, subject/section pages, and student detail pages on both platforms. Mobile: same restructure with new `(faculty)/sections/[id]` route registered in tab layout.
- **Create Subject simplified**: Removed section-level fields (section, room, schedule, semester, geofence) from both web and mobile create subject forms. Now only creates parent Subject (name, code, optional description). Calls `api.createSubject()` only — no more `api.createSection()` in the same form.
- **Create Section (new)**: Created new `/faculty/sections/create` (web) and `(faculty)/sections/create` (mobile) forms. Accepts section, room, schedule, semester — no geofence. Calls `api.createSection()` only. Accessible via "Add Section" button on Subject detail page.
- **Validation**: Removed `latitude`, `longitude`, `geofenceRadiusMeters` from `SectionCreateSchema`. Geofence stays exclusively on `Session` type and `SessionCreateSchema`.
- **Mock APIs**: `createSection` already accepted no geofence params — no changes needed. `createSubject` already accepted name/code/description — no changes needed.

### Done (cont.)
- **API client interface** (`shared/src/types/api.ts`): Defined complete `ApiClient` interface with 30+ methods covering auth, subjects, sections, sessions, attendance, disputes, enrollment, calendar, export, and bulk operations. Added `CalendarEvent`, `BulkSessionInput`, `DisputeInput`, `EnrollStudentInput` types.
- **Mock API methods (both)**: Added `enrollStudent`, `getCalendarEvents`, `createBulkSessions`, `exportAttendanceCsv`, `submitDispute`. Fixed `getSections()` signature to accept optional `sectionId`.
- **Web calendar view** (`frontend/src/app/faculty/schedule/page.tsx`): Full Month/Week toggle calendar with Prev/Next/Today navigation. Month view: 7-column date grid with event dots and popover details. Week view: time-slot columns with positioned event blocks. Color-coded: blue=scheduled, green=active, gray=completed. Legend at bottom.
- **Student web schedule** (`frontend/src/app/student/schedule/page.tsx`): Weekly timetable based on enrolled sections, current day highlighted, class cards with subject/room/time/instructor.
- **Mobile faculty schedule** (`android/app/(faculty)/schedule.tsx`): Month grid with event dots, week columns, tap-to-view event detail modal with View Session navigation. Added as tab in faculty layout.
- **Mobile student schedule** (`android/app/(tabs)/schedule.tsx`): Weekly class schedule from enrolled sections, detail modal. Added as tab in student tab layout between Dashboard and Scan.
- **Calendar utility** (`shared/src/utils/calendar.ts`): `getWeekDays`, `getMonthDays`, `formatDate`, `formatTime`, `getDayName`, `getMonthName`, `isSameDay`, `generateCalendarEvents`, `getDateRangeForMonth`, `getWeeksInMonth`.
- **Student self-enrollment** (both): New `/student/enroll` page (web) and `enroll.tsx` screen (mobile) — enter enrollment code, validates against section data, calls `api.enrollStudent()`. Added "Enroll in Subject" button on both student dashboards.
- **Teacher manual enrollment** (both): Added collapsible "Enroll Student" section to section detail pages (both platforms). Search input filters all students by name/ID, tap-to-enroll with instant feedback, auto-refreshes student roster.
- **Student dispute submission** (both): Web — added "Report Issue" button to attendance records with full dispute modal (reason dropdown, description textarea). Mobile — made records tappable with dispute detail modal and reason picker. Calls `api.submitDispute()`.
- **Attendance CSV export** (both): Web Export button on Reports and Attendance pages now generates downloadable CSV file. Mobile copies CSV to clipboard via expo-clipboard with confirmation Alert.
- **Charts/analytics** (both): Web Reports page — SVG donut chart (Present/Late/Absent colored arcs) and attendance rate bar. Mobile Reports — View-based segmented donut chart and rate bar.
- **Loading states & error handling** (web): Created `frontend/src/lib/hooks/use-api.tsx` with `useApi` hook, `LoadingSpinner`, `ErrorDisplay` components. Applied loading states to faculty dashboard, section detail, and session activation pages.
- **Real-time polling**: Added 10s auto-refresh interval to session activation pages (both platforms) when session is active. Shows "Updated Xs ago" label with live countdown timer.
- **In-app notifications** (web): Created `NotificationProvider` context with auto-dismiss toasts (success/error/info/warning) at top-right. Wrapped root layout. Added notifications for QR generation, session end, manual overrides, dispute resolution.
- **Bulk session creation** (both): Added "Create recurring sessions" toggle to session create forms. Shows start/end date, day-of-week checkboxes (pre-selected from section schedule), session count calculation. Calls `api.createBulkSessions()`.
- **Fixed disputed badge** (both): Web student dashboard — added 4th "Disputed" stat card. Mobile history — added 'disputed' to filter tabs, badge config map (deep maroon bg + golden text/border), and stats row.
- **Fixed `enrolledSubjectIds` → `enrolledSectionIds`** in mock student data (`shared/src/mock/users.ts`).
- **Added 5 future sessions** (sess-015 to sess-019, July 8-20) for calendar view demo data.

### Done (cont.)
- **Login pages** (web): Created `/login`, `/login/faculty`, `/login/student` role selection pages with maroon branding and role cards. Created `/student` redirect page that routes to student dashboard.
- **Calendar events enhancement**: Added `CalendarEvent` with `sectionId`, `location`, `type` fields to shared types. Updated both mock APIs and calendar pages on both platforms to include room/location.
- **Map exports fix**: Changed shared package `map/index.ts` exports from `export { ... }` (type-only) to `export { ... } from ...` (re-exports) to fix `ERR_PACKAGE_PATH_NOT_EXPORTED` build errors.
- **Web ID card flippable**: Made faculty student detail PUP ID card tap-to-flip on web (back face shows magnetic stripe, conditions of use, emergency contact, QR placeholder).
- **Web Create Session page**: Created `/faculty/sessions/create/page.tsx` — form with qrValidity slider, section selector, geofence map. Wired to `api.createSession()`.
- **Geofence module**: Created full-screen map mode, pin-drag (toggles `scrollEnabled` on parent ScrollView via measure), radius slider using `pageX` + `measureInWindow`. Geofence is included in `CreateSessionInput` and `BulkSessionInput`. Fixed `tsconfig.json` baseUrl/paths for module resolution.
- **ScheduleDay.room on Session**: Extended `Session` type with optional `room` field. Updated validation, mock data, mock API `createSession`, and all display pages (session list, session detail) on both platforms to show session room.
- **Backend Prisma schema section**: Added backend Prisma schema with User, Subject, Section, Session, AttendanceRecord, Enrollment, Dispute, ProofOfClass, CalendarEvent models and documentation to AGENTS.md.
- **Backend plan**: Created `/documentation/BACKEND_PLAN.md` as a scaffold for NestJS backend implementation planning.
- **Build fixes**: Fixed `ScheduleMap.tsx` naming (was `ScheduleMap.ts`), missing `EditGeofenceScreen` export in mobile `index.ts`, and `disputeReason` type cast in web student dashboard.
- **Section Roles & Proof of Class docs**: Added documentation for student officer roles (President, QAC) and proof of class feature to AGENTS.md Core Features. Updated PUP_Attendance_System_Plan.md: `admin`→`teacher` role rename, student web portal description, student officer capabilities.

### Done (cont.)
- **Data audit & cleanup**: Fixed `enrolledSectionIds` from subject IDs (`subj-*`) to correct section IDs (`sec-*`) for all 8 mock students. Removed 5 phantom enrollment records referencing non-existent students (s-009 to s-013). Fixed section role names to match actual student names. Stale attendance summaries corrected (sec-001: 6→9, sec-003: 3→1, sec-004: 6→8, sec-005: 2→1).
- **Mock API parity**: Added missing methods to both web and mobile mocks: `submitScan`, `getMyAttendance`, `getStudentsForSection`, `getEnrollments`, `submitAttendance`, `getAttendanceForStudent`. Renamed `getStudentSubjects`→`getMySubjects` in web mock.
- **Return type consistency**: Fixed `submitAttendance`/`checkAttendance` return types to include both `reason` and `message` fields on both platforms.
- **Validation cleanup**: Removed orphaned `tokenPayload` field from `AttendanceRecordSchema` (had no corresponding type definition).
- **Route param cleanup**: Normalized `sectionId` query parameter (was mixed `subjectId`/`sectionId`) in student detail pages on both platforms.
- **Docs cleanup**: Removed false claim about `addGeofence`/`editGeofence` methods from AGENTS.md (geofence is configured via `CreateSessionInput`/`BulkSessionInput`). Updated mock data counts.
- **ApiClient interface**: Added `search()` method that was mock-only. Validation schemas brought in sync with input types (`SessionCreateSchema` gains `geofence`, `subjectName`, `teacherId`, `isRescheduled`; `SectionCreateSchema` gains `teacherId`, `teacherName`; `endTime` no longer optional; `GeofenceConfigSchema` is now used by `SessionCreateSchema`).
- **Return type consistency**: Fixed web mock `submitAttendance` to include `message` field. Both mocks' `submitDispute` now writes `disputeDescription` instead of `notes`.
- **Import cleanup**: Removed unused `isTokenInValidityWindow` and `decodeTokenPayload` from mobile mock imports. Added missing `DisputeReason`, `SubmitAttendanceResult` type imports to both mocks.
- **Lint errors cleared**: Fixed unescaped quotes/apostrophes in frontend pages (faculty dashboard, session create, session detail, student dashboard, student session detail). Fixed `checkAttendance` return type in web mock to `SubmitAttendanceResult`. Made `loginStudent`/`loginFaculty` password param optional in both mocks (matches interface).
- **Real API cutover**: Removed the shared runtime mock dataset and `@polycheck/shared/mock` package export. Renamed both application clients to `api-client.ts`; web and mobile now always call NestJS, with SQLite retained only as the mobile offline cache.
- **Login routing**: Consolidated `/login/student` and `/login/faculty` under the root login route tree to eliminate Next.js development 404s. Both routes use the real NestJS authentication endpoints.
- **Deployment API configuration**: Added documented web/mobile API environment variables. Android derives the Expo development host and uses `10.0.2.2` for an emulator fallback; non-development builds require `EXPO_PUBLIC_API_URL`.

### Done (cont.)
- **QR flow redesign**: Made `qrValidityMinutes` and `gracePeriodMinutes` optional in `CreateSessionInput`/`BulkSessionInput` shared types. Removed QR validity and grace period sliders from all create-session forms (web faculty, web student, mobile faculty, mobile student). Backend applies defaults (20/15) when omitted. `ActivateSessionDto` accepts optional `gracePeriodMinutes`; both online activate and offline `ensureOfflineActivation` store generation-time grace on the session record.
- **Default campus coordinates**: Changed all default geofence coordinates from PUP Sta. Mesa (14.5863, 120.9777) to PUP Santa Maria, Bulacan (14.8697, 120.9991) across web MapPicker, mobile create screens, and mobile subject-info create-session.
- **Use My Location button**: Added "Use My Location" button to web MapPicker (`navigator.geolocation`) and mobile faculty create session screen (`expo-location`).
- **MapView recenterSignal**: Added `recenterSignal` prop to mobile `MapView` component — programmatically pans the map viewport on location acquisition. Two effects: one updates marker on lat/lng/radius change, the other recenters viewport on signal.
- **Faculty student ID flip card**: Rewrote the faculty student detail flip card on web to use the same CSS 3D flip animation (`perspective-[2000px]`, `[transform-style:preserve-3d]`, `[backface-visibility:hidden]`) as the student dashboard, replacing the previous implementation.
- **Auto-expiry cron**: Backend `@Cron(CronExpression.EVERY_MINUTE)` marks stale pending attendance records as absent and ends expired sessions automatically.
- **Web student QR scan**: Built `ScanQrModal` component (camera via `@zxing/browser` + image upload + manual code entry) wired to student dashboard for QR-based attendance check-in with geolocation validation.
- **Map camera stability**: Removed recurring web `fitBounds`/controlled viewport resets, stopped mobile WebView map reloads on overlay changes, and made explicit location recentering preserve the user's current zoom.
- **Web/mobile session parity**: Mobile student officers now configure the same geofence and current-location flow as web; offline QR activation uses cached sessions; mobile scanning requests location permission and handles network errors; web fallback polling refreshes full session state.
- **Mobile QR image upload**: Student scanning now supports selecting a QR image from the photo library, decoding it with Expo Camera, and passing the token through the same live-GPS and server validation flow as camera/manual scans.
- **Mobile scan UX and geofence diagnostics**: Rebuilt the scan screen as a stable camera viewport with compact fallback controls and modal manual entry. Mobile now requests best-navigation GPS, rejects low-accuracy fixes, and reports measured distance/radius plus emulator setup coordinates when outside the geofence.
- **Mobile hooks-order fix**: Moved session map pin memoization above the faculty session detail early return to eliminate the `Rendered more hooks than during the previous render` crash.
- **2026-07 audit remediation**: Enforced account-scoped, encrypted mobile offline storage and signing keys; fixed student session scoping and proof deletion authorization; capped QR timing at 15 minutes plus 60 minutes grace; made session creation concurrency-safe; hardened Swagger and frontend CSP access; aligned the shared API contract; fixed scanner teardown, campus dates, dashboard waterfalls, accessible dialogs, and large mobile lists; and added Android tests to CI.

### Done (cont.)
- **Codebase hygiene sweep (8 audit items)**:
  - **Dead code**: removed `@maplibre/maplibre-react-native` (android), `leaflet`/`react-leaflet`/`@types/leaflet` (frontend), deleted legacy `MapPickerInner.tsx`/`MapViewInner.tsx` and unused `shared/src/api/auth-client.ts`.
  - **Styling drift**: added `maroon-deep` (#2A0E11) and `maroon-ink` (#1F0B0E) tokens to `android/global.css` + `brandColors`; replaced all hard-coded dark-maroon hexes (bottom sheets consolidated to `surface-dark`).
  - **Super-admin scope centralized**: new `backend/src/common/admin-scope.ts` (adminScope/adminSectionWhere/adminSessionWhere/adminRecordWhere/adminEnrollmentWhere/adminSubjectWhere/adminUserWhere/adminCanAccessUser/adminCanAccessSection/adminSectionInScope/assertSectionInAdminScope/assertStudentInAdminScope/adminDepartmentSectionIds) replaces duplicated scope fragments across 12 files (attendance, dashboard, disputes, proofs, realtime gateway, section-roles, sections, session-permissions, sessions, subjects, users). Exact same where shapes / messages — zero behavior change.
  - **N+1 cockpit**: web session cockpit now uses `api.getSession(id)` + `api.getSection(session.sectionId)` instead of looping all sections.
  - **Client IDs**: manual attendance records use `crypto.randomUUID()` (web) / `Crypto.randomUUID()` from expo-crypto (mobile) instead of `a-manual-${Date.now()}` / `a-manual-${records.length}`.
  - **Security**: new `POST /auth/revoke-key` (rate-limited, nulls `teacherPublicKey`, emits `auth.key-revoked` audit event with key fingerprint); idempotency interceptor caps cached response bodies at 64 KB and stores a compact terminal marker for oversized responses so retries cannot repeat completed mutations; `SessionAuthenticator` now does a single Better Auth `getSession` round-trip (user `additionalFields` added to better-auth config) instead of a second Prisma query.
  - **Mobile auth gates**: new `android/hooks/use-auth-gate.ts` — 8 screens (disputes, reports, schedule, enroll, session detail, section detail, student create-session, student session detail) now use the shared hook instead of per-screen `router.replace` checks; root layout remains the group-level gate.
  - **ESLint**: re-enabled `react-hooks/rules-of-hooks`, `react-hooks/static-components`, `react-hooks/purity` (0 violations after fixes; permission expiry badge now computed at data-load); `set-state-in-effect` stays off with a comment (intentional camera/theme sync). Frontend tsconfig gains explicit `"types"` (TS 6 no longer auto-includes `@types`; `@types/geojson` added as direct dep since `@types/leaflet` used to pull it transitively).

### Done (cont.)
- **Hex-drift sweep (follow-up audit)**: zero PUP hex literals remain outside token definitions.
  - **Android**: `brandColors` gains `lineDark` (#30272A), `surfaceDark` (#171316), `campus`/`campusDark` (#F7F6F6/#0B0B0E), `muted`/`mutedLight` (#777177/#A39B9D). All inline `isDark ? '#FFDF00' : '#7B1113'` icon/loader/placeholder/background style props now reference constants; 16 screen `SafeAreaView`s converted from inline `backgroundColor` to `className="flex-1 bg-campus dark:bg-campus-dark"`; modal cards (scan manual entry, StudentCalendarViews, IdCardModal) converted to NativeWind classes or constants; MapView Leaflet WebView CSS + fullscreen StyleSheet interpolate `brandColors`.
  - **Web**: new tokens `surface-dark` (#121215), `golden-dark` (#E09A00) in `globals.css`; new `frontend/src/lib/colors.ts` (single source for raw JS values — maplibre paint, SVG strokes, chart configs). All `bg-[#7B1113]`/`text-[#FFDF00]`/`dark:bg-[#121215]`/`dark:border-[rgba(245,168,0,0.15)]` classNames replaced with `maroon`/`golden`/`surface-dark`/`golden/15` tokens across disputes, session cockpit, CampusMap, GeofenceCircle, ScanQrModal, reports, student dashboard; the two outlier pages' custom dark neutrals (#1C1C21/#2C2C35/#222/#F5F5F5) aligned to the app-wide zinc convention.

### Done (cont.)
- **2026-08 audit remediation (12 findings fixed)**:
  - **Backend authorization**: `removeStudent` now atomically deletes `SectionRole` and deactivates `SessionPermission` alongside the enrollment; student-president session creation requires a current enrollment (checked inside the same transaction as the insert) so stale role/permission rows cannot authorize a removed student.
  - **Session activation integrity**: `activate` uses an atomic `updateMany` claim (`id + isActive:false + endedAt:null + qrToken:null`) and rejects double activation/reactivation with `ConflictException`; a pre-claim guard rejects already-active/ended sessions before the token checks.
  - **Swagger gating**: new `common/swagger.ts` — production registers no Swagger routes unless `ENABLE_API_DOCS=true`; when enabled, the UI, `-json`, and `-yaml` routes are all token-gated via an array mount on `SWAGGER_PATHS`.
  - **Offline activation race**: a scan that loses the activation lock now waits (bounded) for the winner and re-checks the DB before proceeding; the DB claim remains authoritative.
  - **Late-enrollment roster**: a currently enrolled student whose roster row is missing gets the row upserted transactionally; the transaction also re-checks enrollment for existing rows so a mid-scan removal cannot write a record.
  - **Key rotation cache hygiene**: `provisionKey`/`revokeKey` hold a per-teacher `key-rotation:<id>` Redis lock across the DB write + cache invalidation; both activation cache publish paths acquire the same lock, re-read the current key at publish time, and skip publishing (DB fallback) when rotation is in flight — a rotated-out key can never be re-published.
  - **Cache failure resilience**: activation/end/auto-end treat cache writes as best-effort; `end` republishes the authoritative ended state (TTL 300s) if the cache delete fails so a stale `isActive:true` snapshot can never validate post-end scans.
  - **Audit availability**: `beginAudit` failures are logged with full request context (method, path, actor) and no longer block the business mutation; `failAudit` merges rather than replaces captured metadata. Trade-off documented in Key Decisions.
  - **Web session restoration**: `restoreSession` only clears the cached user on authoritative `401/403` (typed `ApiHttpError`); network/timeout/server failures preserve the profile and rethrow. New `SessionGuard` renders accessible loading/retry states and immediately redirects when `polycheck-auth-changed` fires with a cleared user (post-ready 401s can no longer leave protected content — including a rendered QR — visible).
  - **Session cockpit hardening**: initialization/refresh errors render accessible error + retry UI; independent fetches run in parallel (no duplicate `getSession`); polling and realtime refreshes are serialized with an in-flight guard and a trailing queued refresh; the 1024px QR is regenerated only when the token changes; countdown uses primitive deps; Generate/End buttons are disabled while in flight, apply the authoritative returned session immediately, and surface failures via notifications; ownership redirects use `replace` with a spinner state.
  - **Mobile scanner lifecycle**: `CameraView` mounts only while the Scan tab is focused; blur resets torch/result/manual state and increments a generation counter so in-flight scans are checked after every cancellable await. A blur prevents any not-yet-started submission and suppresses stale results after refocus; an HTTP submission already sent remains server-authoritative.
  - **Production image policy**: production Compose requires digest-pinned `BACKEND_IMAGE`/`FRONTEND_IMAGE` (no build contexts); `validate-production-images.sh` accepts only `@sha256:` digests; the release workflow uploads a checksummed `deployment-images-<SHA>` artifact.
  - **Backup/PITR automation**: scheduled `backup` service (logical dumps + `pg_basebackup` physical bases with `pg_verifybackup`, checksums, retention that can never orphan `latest-base.tar.gz`, and WAL pruning bounded by the oldest retained base); `archive_mode=on` WAL archiving with atomic verified copies and a free-space guard; postgres health accepts a fresh archive while requiring the latest archive attempt to be successful thereafter; `pitr-verify`, logical `restore-drill`, and physical `pitr-restore-drill` services are explicitly guarded; CI runs the full base backup → WAL marker → chain verification → logical restore → physical PITR replay pipeline; `pg_hba.conf` no longer trusts local sockets (SCRAM everywhere).
  - **Tests**: 375 backend, 93 frontend, and 118 Android tests pass; new regression coverage exercises the fixes above. The containerized physical PITR drill runs in Linux CI because it requires a Docker daemon.

### Done (cont.)
- **Beta-deployment readiness remediation (frontend + backend)**:
  - **CI gates**: backend `format:check` fixed (`audit-logs.service.spec.ts`); backend e2e fixture now sets `department: 'CCIS'` so it satisfies `User_role_fields_valid`; dependency audit passes — Next 16.4.0, maplibre-gl 6.13.0, vitest 4.1.11, plus `pnpm-workspace.yaml` overrides for proxy-addr, multer, engine.io, qs, sharp, source-map-js, deepmerge-ts, fast-uri, mysql2, undici, js-yaml, @xmldom/xmldom, browserslist, compression, image-size, and nanoid. Two android build-tool advisories (braces `GHSA-vfj7-8cjw-p6xm`, node-forge `GHSA-86w9-cpqp-85rv`) have no published fixed release and are ignored via `auditConfig.ignoreGhsas` in `pnpm-workspace.yaml`.
  - **Cross-browser runtime noise**: new `RuntimeErrorGuard` + `lib/abort-errors.ts` suppress cancellation-shaped unhandled rejections only while a navigation or page teardown is in progress; faculty dashboard effects log every failure that occurs before unmount instead of message-matching; Playwright `assertNoErrors` treats engine cancellation messages as noise only inside a navigation/aborted-request window.
  - **Enrollment contract**: web and mobile `enrollStudent` strip `sectionId` from the request body (it stays in the path), matching `EnrollStudentDto` under `forbidNonWhitelisted`; regression tests assert the exact body on both clients.
  - **Web E2E**: fixed the Next 16.4 route-announcer locator collision in the auth spec and hardened pre-hydration login submissions (invalid credentials, privacy consent) with response-wait retries.
   - **Misc**: `Dockerfile.frontend` `NEXT_PUBLIC_ALLOW_QR_FALLBACKS` defaults to `false` (local compose still passes `true`); fixed two `react-hooks/exhaustive-deps` warnings via a date ref; `AuthSessionMonitor` uses `location.replace` after revocation; proxy-hop docs updated.

### Done (cont.)
- **Mobile release hygiene (MP1 of `plan/mobile-improvement-plan.md`)**:
  - Deleted deep-linkable dev screen `android/app/debug.tsx` (Expo Router exposes every route file to deep links).
  - QR fallbacks are now opt-in on mobile: new `android/hooks/qr-fallback-policy.ts` (`true` only for the exact env value) used by `scan.tsx`; EAS `production` profile pins `EXPO_PUBLIC_ALLOW_QR_FALLBACKS=false` and `EXPO_PUBLIC_E2E_MODE=false`; CI release APK already forced both false.
  - Release config: added `monochromeImage` (Android 13 themed icons) and maroon/dark `expo-splash-screen` config (`#7B1113` / `#0A0A0A`); verified Sentry init is env-gated (`EXPO_PUBLIC_SENTRY_DSN`, PII stripped, disabled when unset or E2E mode).
  - New `android/RELEASE.md` documents the monotonic `versionCode`/`versionName` strategy (EAS `appVersionSource: "remote"` + `autoIncrement`), required production env vars, Sentry source-map vars, and the pre-upload checklist.
  - Regression coverage: `__tests__/qr-fallback-policy.test.ts`; android typecheck clean and 135 tests pass (10 suites).

### Done (cont.)
- **Offline-first web PWA (`plan/offline-web-pwa-plan.md`, M1–M4)**:
  - M1 shell: native `app/manifest.ts`, generated 192/512/apple-touch icons, hand-rolled `public/sw.js` (no Serwist build coupling), `/offline` fallback, maroon/black splash/theme, SW headers (`no-cache`, `Service-Worker-Allowed`), `PwaBoot` registration + update toast, `OfflineBanner` in both role shells, one-time iOS install callout, `NEXT_PUBLIC_PWA_OFFLINE` kill switch, manifest/theme metadata.
  - M2 store + sync: `frontend/src/lib/offline/{db,crypto,store}.ts` — IndexedDB (`idb`) with per-account AES-GCM keys (non-extractable CryptoKey, raw-key fallback), owner-scoped encrypted caches for subjects/sections/sessions/roster/records, `queue_v2`, metadata (clock offset, last sync, enrolled section ids), `OfflineSyncPanel` drain triggers, `navigator.storage.persist()`, `classifyAttendanceSyncError` promoted to `@polycheck/shared`.
  - M3 student offline scan: cache-aware reads (`getSessions`, `getSections`, `getSubjects`, `getStudentsForSection`, attendance lists), offline `submitScan` with local signature/geofence/accuracy/staleness/window/duplicate checks, optimistic `offline:` record, trusted-clock `/health` offset refresh, readiness chip, "Saved on Device" scan outcome, geofence distance diagnostics.
  - M4 teacher cockpit: offline `generateQrCode` (trusted `issuedAt`, local activation state + `session_activation` queue), offline `endSession`, queued manual attendance/status, cached proofs fallback, cockpit polling suspended offline; server remains authoritative (409 reconciliation + receipts).
  - Tests: new encrypted store round-trip/owner-wipe/queue tests + receipt polling/409 reconciliation suite; frontend now **112 tests**.
- **Bulk import (`plan/bulk-import-plan.md`, BM1–BM7)**:
  - Shared contract (`types/bulk-import.ts`, zod request schemas, `ApiClient` methods), client-side CSV parser/mapper/normalizer with golden PUP fixtures + checksum (FNV-1a pair), `papaparse` in `@polycheck/shared`.
  - Backend: `POST /users/students/import` (validate → checksum-bound execute, chunked transaction, generated temporary passwords, dept scope, skip/update modes, credentials once), `users-import` BullMQ queue + job status, `POST /sections/:id/enrollments/import` (ownership, section-level advisory lock, `studentCount` reconciliation, `STUDENT_NOT_FOUND/INACTIVE`, v2 opt-in inactive provisioning), `ImportBatch` model + 90-day retention, audit summaries + metrics.
  - Forced first-login rotation: `User.mustChangePassword` + migration, global `PasswordChangeGuard` (403 `password_change_required`), `POST /auth/change-password` (rate-limited, keeps current session), admin reset now forces rotation; web + mobile password gates.
  - Web: 6-step-style `BulkImportDialog` (upload → map → validate → confirm → commit with stop/retry → report; credentials/issues/failed-rows CSV downloads), wired to Users and section detail; inactive/provisioned filter + bulk activate.
  - Mobile (BM6): `BulkImportSheet` paste-first condensed flow (clipboard paste → mapping → validate → import → report) on users + section screens, credentials via native share CSV; `getStudentInfo`-style helpers not required. Document picker deferred to avoid a native rebuild before release.
  - Tests: shared 87, backend 457 (new import/auth/queue specs), frontend 112, android 142.
- **Mobile parity (`plan/mobile-improvement-plan.md`, MP2–MP6)**:
  - MP2: in-house `CampusToast` provider (2 visible, 3.5s/5s, accessible, tokens) replacing feedback `Alert`s across 25+ screens; destructive confirms stay native. Super admin Schedule was later **removed by the super-admin console plan (SA1)**, superseding MP2 LD4; the route remains for Option A deep links.
  - MP3: reports donut via `react-native-svg` (golden/maroon/deep-maroon/muted palette, totals in center) replacing the stacked bar.
  - MP4: verified the mobile Leaflet WebView already renders the shared `defaultCampus` building polygons (no change required).
  - MP5: fixed audit items — calendar `getMonthDays` trailing all-null week, validation schema drift (`SectionCreateSchema` optional teacher fields, full `AttendanceRecordSchema`, integer geofence radius), session create honors `sectionId`, offline cockpit/detail caching (`getSectionSessions`, roles), terminal scan phantom record removal, activation response cache, cold-start splash bound (4s auth check, pre-sync no longer blocks), and unhandled mutation feedback.
  - MP6: Feature Parity Gate + offline-first contract codified in this file; plan addendum records the audit + deviations.
- **Auth contract alignment**: `changePassword` returns the updated profile on both clients; `User.mustChangePassword` propagates through login/me/users payloads.
- **Container verification (local Compose)**: rebuilt backend/frontend images; migration `20261026120000_bulk_import` applied and seed completed; 34-check API/PWA smoke passed (import validate/execute/idempotency/checksum, forced rotation, Flow B enrollment + studentCount reconciliation, sync receipt pipeline, manifest/sw/offline); Playwright Chromium 57/57 passed and the import spec passes on WebKit; Firefox flags the known Zod CSP eval probe plus dashboard navigation-abort console logs in production builds (same on pre-existing specs; zero backend 5xx).
- **Super Admin Console (`plan/super-admin-console-plan.md`, SA1–SA5 + SA7)**:
  - Web super nav is the 7-item admin console (Dashboard, User Management, System Reports, Audit Log, Server Status, Institution Settings, Global Search); Android super tab bar is Dashboard/Users/Reports/More with the More sheet limited to Global Search, Institution Settings, Audit Log. Classroom monitoring feeds are gone; Option A keeps deep links/Global Search lookup. The MP2 super-admin Schedule item is superseded (route remains for deep links).
  - Both super dashboards consume `GET /dashboard/admin-overview` (active/disabled faculty+students, active sessions, pending disputes, real DB/Redis health, recent audit activity) with no teacher dashboard inheritance or sections fetches.
  - Backend account administration: filtered/paginated `GET /users`, `PATCH /users/:id` (role-specific whitelisted fields), `PATCH /users/:id/role` (student↔teacher with section/identity guards), `POST /users/admins` (institution-scope promote/fresh), explicit audit rows. Web + Android Users v2 add server search/filters/pagination, edit, role change, Add Super Admin; bulk import/inactive/bulk-activate preserved.
  - SA7 real-time Server Status: super-admin-only `server:subscribe` room, 5s publisher that idles at zero subscribers, `GET /dashboard/server-status` snapshot, web `/faculty/server-status` with in-house SVG sparklines/gauges and 15-minute session-local history. `GET /metrics` untouched.
  - Every `(faculty)` Android screen now has an explicit `useAuthGate` role list (attendance/search were previously ungated).
  - Verification: backend 508 tests / 49 suites, frontend 138 / 22, Android 177 / 13, shared 87 / 5; Playwright Chromium **66/66** (includes new console/users/server-status/import specs); live Socket.IO stream verified for super admin and denied for teachers; new API smoke covers overview/server-status/filters/edit/role/create-admin/scope denials; zero backend 5xx. Firefox/WebKit production-container caveats documented in the plan addendum.

### Done (cont.)
- **AI Assistant + Standing Evaluation (`plan/ai-assistant-plan.md`, AI0–AI6)**:
  - Shared contract: `shared/src/types/ai.ts`, `shared/src/types/standing.ts`, `shared/src/validation/ai.ts`, plus `ApiClient` methods `getAiCapabilities`, `sendAiChatMessage`, `getAiThread`, `getMyStanding`.
  - Backend `backend/src/ai/`: OpenAI-compatible provider (base URL/model from `ai_base_url`/`ai_model` settings with `AI_BASE_URL`/`AI_MODEL` env fallback; API key from the super-admin Institution Settings field `ai_api_key` — sealed with AES-256-GCM (`AI_KEY_ENCRYPTION_SECRET` or `BETTER_AUTH_SECRET`), never returned by `GET /settings` — with `AI_API_KEY` env as fallback; SSE streaming; tool-call assembly; `user-agent: polycheck/1.0` + `x-opencode-session` per thread; 30 s default timeout), role-keyed system prompts and tool registries (teacher, super admin, student — read/export only), Redis-backed threads (7-day TTL, ownership checks), Socket.IO `ai:thread:*` rooms, daily message caps (`AI_MAX_MESSAGES_PER_DAY`), fail-open per-tool audit rows, endpoints `GET /ai/capabilities`, `POST /ai/chat`, `GET /ai/threads/:id`.
  - File generation `backend/src/docs/`: `GET /docs/master-list/:sectionId?format=pdf|docx` (PUP-branded, stable `MASTER_LIST_COLUMNS` layout + signature block) and `GET /docs/session-attendance/:sessionId?format=csv|pdf` (formula-safe CSV); scoped teacher/admin.
  - Standing evaluation `backend/src/standing/`: deterministic evaluator `GET /me/standing`, `attendance_min_rate_percent` setting (default 75, clamped 0–100), projection ("absences before below threshold") and disputed/pending caveat; consumed by the student assistant.
  - Web: Assistant sidebar item + floating launcher + `/faculty/assistant` and `/student/assistant` pages, streaming chat with attachment downloads, per-tab student standing banner, and Institution Settings fields for `attendance_min_rate_percent`, `ai_base_url`, `ai_model` (API key never rendered).
  - Android: Assistant tab for students, faculty/super-admin More-sheet entry, shared `AssistantChat` with streaming + `expo-sharing` downloads, process-lifetime standing banner, API/realtime helpers.
  - Role-tuned assistants: the super admin gets a distinct prompt, UI copy, starter prompts, and admin-only read tools (`get_institution_overview`, `find_users`, `get_recent_audit_activity`) in addition to institution-scoped section/session/export tools; teachers get own-section tools with "list my sections" browsing; students keep the own-data explainer set. Provider tool-call messages use the OpenAI `type: function` shape (fixes provider 400s after a tool call), `find_sections` tokenizes natural-language queries and supports a no-query browse, and master lists default to PDF.
  - Settings/env: `backend/.env.example`, `.env.production.example`, and Compose pass the optional `AI_*` variables; the assistant stays disabled until configured.

### Done (cont.)
- **Institution Settings Redesign + AI Availability Controls (`plan/institution-settings-plan.md`, IS1–IS5)**:
  - Web + Android settings are now four categorized tabs: Institution · Sessions & attendance · Accounts & access · AI Assistant (deep-linkable `?tab=` on web; segmented tabs on Android), with per-tab save, unsaved indicators, helper captions, and the encrypted API-key block preserved.
  - New boolean settings (default true): `ai_assistant_enabled` (master), `ai_assistant_teacher_enabled`, `ai_assistant_student_enabled`; migration `20261027120000_ai_availability_settings` seeds them idempotently. `allow_teacher_student_provisioning` is finally surfaced in the UI, and `enrollment_code_expiry_days` is now actually consumed by section creation + code reset (previously hardcoded to 14 days).
  - Enforcement is backend-first: `AiCapabilities.policyBlocked` reports master/role shutdowns, `POST /ai/chat` returns 403 (including regenerate), and policy checks run before provider-config details. Super admins are exempt from the teacher toggle but governed by the master.
  - Entry-point gating: web bubble and Android Assistant tab/More-sheet item use `shouldShowAssistantEntry` — policy-blocked roles see nothing, unconfigured non-admins see nothing, super admins keep the setup affordance while the master is on.
  - Verification: backend 619 / 58, web 220 / 34, Android 273 / 18; typecheck/lint/format/build clean; container smoke covered master-off (policyBlocked + 403), teacher-only disable, and restoration.

### Done (cont.)
- **Wave 4 — Notifications, Excuses, At-Risk & Filters (`plan/notifications-excuse-filters-plan.md`, FIL/NF/EXC/RISK)**:
  - Notifications: `Notification` + `PushSubscription` models/migration `20261027160000_wave4_notifications_excuses`; `GET /notifications`, `GET /notifications/unread-count`, `POST /notifications/read`, `POST /notifications/push-token`; realtime `notifications:new` over the per-user gateway room; web bell + panel, Android bell + center + Expo push registration (native rebuild required); triggers for disputes, excuses, auto-absent, standing warnings, account actions/key provisioning; 30-day retention.
  - Excuse workflow: `excused` attendance status + record fields; student requests on absent/late with optional evidence (proofs storage pipeline), teacher approve/reject queue (`/faculty/excuses`, Android `(faculty)/excuses`), review stamps, audit, notifications; standings exclude excused with caveat; reports/exports/AI counts/badges updated on both platforms.
  - At-risk oversight: deterministic `GET /attendance/at-risk` (grouped, scope-checked) + teacher dashboard "Students to check on" widget (web + Android).
  - Filters: URL-synced teacher filters (attendance subject/section/presets, sessions subject/section/status/date, disputes section/date, student history subject/date/status), admin reports section + department filters, teacher dashboard period selector; Android filter primitives and equivalents.
  - Verification: backend 674 / 63 suites, web 254 / 39 files, Android 298 / 21 suites, shared 87; typecheck/lint/format/build clean; container smoke covered excuse request→approve→`excused`+notifications, at-risk ordering, and admin department filtering.

### Done (cont.)
- **Release Readiness — QA + Polish (`plan/release-readiness-plan.md`, QA-1–QA-4, PL-1–PL-5)**:
  - Web E2E restored and extended to cover the new surfaces: assistant dock/theater ladder, excuse request→approve, notification center badge/deep-link/mark-read, filter deep links, standing-banner dismissal. Hardened the suite: super-admin nav expectation, server-side user search in the admin journey, collision-free E2E student IDs (random + 409 retry), Zod CSP eval-probe allowlist, abort-shaped dashboard fetch logging suppressed, and service workers blocked for UI journeys (`playwright.config.ts`; offline PWA has separate coverage).
  - Final matrix: Chromium 69 passed / 5 skipped / 0 failed, Firefox 64 / 10 / 0, WebKit 64 / 10 / 0.
  - PL polish: sessions `?sectionId` context banner + clear (web + Android), dark-mode parity sweep across both platforms (raw hex moved to tokens), per-thread Redis assistant send lock (409 on concurrent send/regenerate), `excused` bucket in dashboard trends on both platforms, Android Wave 4 device runbook in `android/RELEASE.md`.
  - Verification: backend 679 / 63, web 265 / 41 files, Android 307 / 22, shared 87; typecheck/lint/format/build clean; Docker stack rebuilt.

### Done (cont.)
- **Campus Designations & Maintenance Mode (`plan/campus-designations-and-maintenance-plan.md`, DH-LD1–15 / MT-LD1–12)**:
  - **Shared**: `User` gains `isItCoordinator`/`isDepartmentHead`/`isUserRegistrar`; `utils/designations.ts` (`canAccessItOperations`, `canAccessAcademicOversight`, `canAccessUserAdmin`, `isMaintenanceExempt`, `oversightDepartment`, `activeDesignations`); `types/maintenance.ts` (status/503 contracts, `maintenance_until` is an estimate only, status path + settings-changed event); maintenance validation schemas; `ApiClient.getMaintenanceStatus`.
  - **Backend**: migration `20261102120000_campus_designations_maintenance_mode` (three default-false columns + partial designee index + idempotent maintenance setting seeds); seed accounts `bry.mis` (IT coordinator), `chair.ccis` (head), `reg.campus` (registrar, CCIS so demo data is in scope); Better Auth `additionalFields` + `RequestUser`/`SessionAuthenticator` carry designations; `DesignationsGuard` + `@RequireDesignation` registered after `RolesGuard`; `maintenance-mode/` module (`SystemMaintenanceService` Redis snapshot 60 s + 2 s memo + event invalidation + fail-open, `MaintenanceGuard` between PasswordChange and rate limiting, public `GET /maintenance/status`); `AllExceptionsFilter` forwards `estimatedEnd`/`designation`; registrar department-pinned account administration (`common/designations/department-pin.ts`, import queue included) with designation writes super-admin-only (`designations_admin_only`) and audited `admin.user.designations_changed`; department-head scoping in `AttendanceScopeService`/reports/excuses/at-risk; server-status + SR triage widened to IT; gateway maintenance rejection + `server:subscribe` IT access; login 503 interlock for all four login routes; `system.maintenance_changed` audit on maintenance settings.
  - **Web**: `MaintenanceProvider`/`MaintenanceScreen`/`Overlay`/`Page` (event + public probe, 30 s recovery poll, authenticated-wall-only semantics, admin login link, countdown from the shared clock offset); `SessionGuard` maintenance branch; login pages render typed 503 surfaces (login methods now throw `ApiHttpError`); capability-driven sidebar groups (IT Ops/Academic Oversight/Registrar) with super-admin nav unchanged; users console registrar scope + designations editor + scrollable dialog; settings `System` tab (maintenance trio, IT coordinators see only that tab); gates for `users`/`settings`/`server-status`/`system-reports`/`reports`; new `/faculty/at-risk` page.
  - **Android**: `lib/maintenance.ts` (store + classifier + countdown), API client parses `estimatedEnd`/publishes maintenance and keeps sync-queue items retryable; root shell overlay (student preservation notice) + exemption pill + 30 s probe; login portals show the maintenance screen; scan screen shows the preservation notice on 503; More-sheet derivation moved to `lib/more-items.ts` with IT/Oversight/Registrar items; new Server Status and At-Risk screens; settings System tab/gate; users registrar gate with role changes hidden; reports/at-risk server-status gates; shared mock parity extended.
  - **Verification**: shared **122**, backend **845 / 75 suites**, web **304 / 48 files**, Android **335 / 27 suites**; backend lint/format, frontend lint, all typechecks and `pnpm build` clean; live API matrix **20/20** (role denials + registrar designation 403); new `e2e/designations-maintenance.spec.ts` **4/4** and full Chromium suite **104 passed / 3 skipped / 0 failed**. Container stack rebuilt (migration applied, designees seeded, `/api/maintenance/status` live). Deviations recorded in the plan addendum (health probes live under the global `/api` prefix; seed registrar scoped to `CCIS`; event-based cache invalidation; backend-local oversight helper for mocked attendance specs).

### Done (cont.)
- **Responsive Web Execution (`plan/responsive-web-plan.md`, RW-0–RW-5)**:
  - **Harness (RW-0/RW-5)**: `e2e/responsive.spec.ts` now covers **7 role groups × 4 viewports** (375×812, 390×844, 412×915, 768×1024) across **37 enumerated routes** (`e2e/responsive-routes.ts`), including the designation surfaces (`/profile`, `/faculty/at-risk`, `/faculty/system-reports`, `/faculty/settings?tab=system`, registrar `/faculty/users`). Strict page-level overflow assertions, zero exemptions. `visual-capture.spec.ts` snapshots every route at 375×812 into gitignored `e2e/captures/mobile/` (46 images).
  - **RW-1 foundations**: `viewportFit: 'cover'`; `<640px` form controls render at 16px (iOS auto-zoom prevention); shared `Input` is `text-base sm:text-sm`; `FilterBar` children become full-row on phones; sidebar mobile chrome gets safe-area top/bottom padding and ≥44px menu/close/bell targets. Desktop unchanged.
  - **RW-2 heavy tables**: Users and Audit Log keep the desktop table only at `md+` (`hidden md:block`; 860/900px min-widths unreachable on phones) and render stacked cards below `md`; Users row actions are shared via one component and the breakpoint is DOM-gated with `matchMedia`/`useSyncExternalStore` to avoid duplicate text locators. Reports/server-status/settings/search get stacked grids, scrollable tab pills, wrapped toolbars, and ≤92vw dialogs.
  - **RW-3 density pass**: all student and faculty classroom routes (dashboard, subjects/sections/sessions, attendance, disputes, excuses, at-risk, assistant) collapse stat grids 5→2→1 / 4→2→1 / 3→1 below md, wrap filter/action rows, keep tables in contained scroll regions, cap dialogs at ≤92vw, and give primary icon/row controls ≥44px touch targets. Cockpit QR/PIN/override dialogs fit phones without changing dual-checkpoint logic.
  - **RW-4 schedules**: month cells collapse to day number + three event dots below md with a phone-only day-detail panel reusing `EventPopoverContent`; week timetables stay `min-w-[700px]` inside an overscroll-contained snap region with a phone-only fade/hint and auto-scroll to today's column; `StudentWeeklySchedule` uses the same contained 7-column week on phones.
  - **Verification**: responsive gate **28/28**; full Chromium E2E **122 passed / 3 skipped / 0 failed**; web **304 / 48 files**, shared **122**, backend **845 / 75**, Android **335 / 27**; frontend `eslint`, `tsc --noEmit`, `next build` clean; Docker frontend image rebuilt and harness run live. Impeccable detector reported only the incumbent `border-l-4` side-tab house-style warnings (no errors). Firefox/WebKit were not rerun this wave.

### Done (cont.)
- **Defense-Winning "Wow Factor" Suite (`plan/wow-factor-suite-plan.md`, F1–F9 / W1–W10)**:
  - **F9 Hash-chain ledger**: `AttendanceRecord.prevHash/recordHash/salt` (migration + idempotent `dist-seed` backfill script — 189 sessions / 3,145 rows chained live); `recordHash = SHA-256(prev|studentId|timestampISO|sessionId|salt)` appended fail-closed inside every commit transaction (scan, manual, offline batch) under a per-session `pg_advisory_xact_lock`; daily `ledger.anchored` audit anchor (2AM cron); `POST /audit-logs/ledger/verify` (super admin) → `LedgerVerifyResult` + `ledger.verified` audit; Verify button + result banner on web + Android audit-logs.
  - **F8 Blackbox timeline**: `GET /attendance/records/:id/timeline` assembles activation → scan → ED25519 signature → queue → sync → dispute events from existing truth (`ScanAttempt` telemetry, `tokenSnapshot` issuedAt, record stamps) — nothing stored; deterministic recommendation chip (accept/review/reject matrix incl. mocked/duplicate/accuracy/staleness cases) rendered in the web dispute drawer + Android review sheet.
  - **F6 RA 10173 center**: `geolocation_retention_days` setting (7–90, default 30) editable in the System tab (both platforms); nightly shredder nulls coordinates/accuracy/riskSignals past retention (decisional metadata + dispute evidence kept; denied-attempt deletion stays with the existing prune); `GET /settings/privacy-center` (IT-suite gated) returns the live attestation (0 rows beyond retention), consent coverage, data inventory; one-click DPO Summary PDF. Read-only Privacy (RA 10173) tab on web + Android.
  - **F4 Class record**: `GET /docs/class-record/:sectionId?format=pdf|docx&from=` — A4 landscape PUP grading sheet (Republic header/seal/campus, alphabetical roster, 18-week P/L/A/E/I grid with multi-session join `P/A`, totals + standing-consistent rate, Instructor/Chair/Dean sign-off boxes); owner/head-pinned/admin scope; one-click download (web) + share (Android).
  - **F5 CHED CMO No. 40 slip**: `AtRiskReferral` model + state machine (`generated → acknowledged → counseling_scheduled → resolved`); creation gated by the deterministic engine (`409 student_not_at_risk` otherwise) + idempotent active-referral lock (`409 referral_active`); notice PDF cites CHED CMO No. 40 / Article V §21 / PUP Handbook with the absence ledger; Referrals tab (web) + sheet (Android) with head/admin transitions, notifications (`at_risk_referral`), audits; `/faculty/at-risk` widened to all faculty (teachers file for own sections).
  - **F2 Geofence radar**: web MapLibre modal (campus polygons + geofence circle, pulsing green pins, blinking red denied pins with `124m away · 74m outside geofence` copy, `Inside/Denied` counters, no-GPS legend) + Android map overlay/denied log; live via additive `attendance:anomaly` (denied in-person scans with coordinates only — never PIN/online) + `attendance:updated` refetches; `ApiClient.getScanAttempts` binding added (was backend-only).
  - **F1 Kiosk**: `/faculty/sessions/[id]/kiosk` — chrome-free maroon stage, QR + SVG countdown ring, capacity ring, `attendance:updated` ticker (student names), `kiosk:join` presence, `session:finale` broadcast (from `end()` + the auto-end cron with authoritative counts) driving the confetti/lock finale + final breakdown. Web-only by parity justification (projector surface; mobile keeps the live cockpit).
  - **F3 Hologram**: `HologramOverlay` on all ID surfaces (web + Android) — 22° gold/maroon sweep (`prefers-reduced-motion` → static sheen), 1 Hz trusted-clock UTC watermark (`POLYCHECK-ID-VERIFIED • LIVE UTC: … • DEVICE-BOUND •·•·<last4>`), optional accelerometer parallax dormant until `expo-sensors` ships.
  - **F7 Outage simulator**: `armOutage/disarmOutage` flag store; one guarded throw at the top of both clients' fetch wrappers drives the REAL encrypted queues (zero engine changes); floating pill + More-sheet item (strict `EXPO_PUBLIC_/NEXT_PUBLIC_ENABLE_OUTAGE_SIMULATOR === 'true'`, EAS production pinned false, local compose on); `Receipt #n · <id8>` chip; RESTORE & REPLAY drains, refreshes the clock offset, and the teacher reconciles via existing realtime toasts.
  - **Bug fixed en route**: the "Connect to the internet once…" provisioning guard was dead code on both clients (plain `Error` classified as a network failure → silent offline activation with scans destined to fail server verification). Both sites now throw a typed 4xx that fails closed, with regression tests.
  - **Verification**: shared **176 / 14**, backend **993 / 82** (lint/format/coverage clean), web **397 / 59** (lint/tsc/build clean), Android **654 / 35** (tsc clean; coverage **92.1/79.7/96.9/97.6 — all CI thresholds pass**); Chromium E2E **130 passed / 3 skipped / 0 failed** including 8 new wow-suite journeys run live against the rebuilt Docker stack (migrations applied, ledger backfilled).

### Done (cont.)
- **Subject Catalog (Data Bank) + Room Catalog & Availability (`plan/subject-catalog-rooms-plan.md`, executed 2026-11-29)**:
  - **Contract**: `shared/src/types/room.ts` (`Room`, `RoomOccupant`, `RoomAvailabilityResult`, `RoomAvailabilityQuery/Window/WindowResult`, `Create/UpdateRoomInput`); additive `roomId?` on `Section`/`ScheduleDay`/`Session` + `allowRoomOverlap?` on session create/bulk/reschedule inputs; `validation/room.ts` schemas (RoomCreate/Update/Availability); `ApiClient` methods `getRooms`, `getRoomAvailability`, `checkRoomAvailability`, `createRoom/updateRoom/deleteRoom`, `getSubjectCatalog`, `updateSubject`; notification type `subject_flagged`. Dart mirrors: `room.dart` freezed models + `RoomsApi` + `getSubjectCatalog` + input fields, contract snapshots in tests.
  - **Migration** `20261129120000_subject_catalog_rooms` (idempotent): `Room` table (code unique + case-insensitive functional unique index), nullable FKs `Section.roomId`/`ScheduleDay.roomId`/`Session.roomId` (SetNull), index `Session(roomId, date)`; backfill creates rooms from every distinct room string and links by case-insensitive match. Seed creates the demo rooms find-or-create-by-code and links sections/schedules/sessions (fresh volumes included).
  - **Backend rooms module** (`backend/src/rooms/`): `GET /rooms` (staff; `includeInactive=1` admin), `GET/POST /rooms/availability` (≤40 windows, `excludeSectionId`), institution-super-admin CRUD with audits `admin.room.created|updated|deleted`; delete blocked while referenced (409 → deactivate). `RoomsService.resolve` (roomId validated active; free text → active-room case-insensitive code match) + `assertAvailable` (409 `room_conflict` with occupant details unless `allowRoomOverlap: true`, audited `session.room_overlap_acknowledged`, kill switch `ROOM_CONFLICT_ENFORCEMENT` default true) + `bulkConflicts` (DB overlaps + batch-internal slot overlaps).
  - **Conflict wiring**: `sessions.create` (inside the auth tx), `createBulk` (per-occurrence gate + batch overlaps) and `reschedule` (excludes the moved row) resolve the room and enforce occupancy; online sessions and unmatched free text never conflict; sections create/update link rooms (canonical `room` snapshot = room.code) without an occupancy gate (schedule template).
  - **Subject catalog widening**: `GET /subjects/catalog` (active subjects, no sections — isolation preserved); subject create/update/delete/archive/restore/delete-permanently opened to the **institution-scope super admin** (department admins keep read-only); teacher creation stays and is flagged (audit `subject.created_by_teacher` + `subject_flagged` notification to institution admins); `GET /subjects` super-admin rows include `createdBy {id, fullName}`; update duplicate-code now 409; lifecycle spec re-pinned (institution admin may archive shared subjects; `subject_has_live_session` guard unchanged); `authorization-policy.spec` re-pinned (catalog writes teacher+super_admin; classroom mutations still teacher-only).
  - **Web**: `RoomSelect` (catalog select + manual fallback, Available/Occupied chip with D-C occupant details, sequenced-fetch guard, unknown-degrade), `RoomOverlapConfirm` alertdialog ("Pick another room"/"Use anyway" → `allowRoomOverlap: true`, never preemptive; raced 409 opens the dialog from `error.conflicts`), `/faculty/rooms` super-admin console page (table+cards, create/edit/deactivate/delete), super-admin sidebar **Academic Catalog** group (Subjects, Rooms), admin subject create/edit/archive + "Created by" review chip, catalog-first create-subject page, optional-subject picker in section create, room pickers in section create (default + per-meeting), session create (single + bulk preflight), reschedule dialog; `subject_flagged` notification link; `/faculty/rooms` added to the responsive route matrix.
  - **Flutter**: admin `Subjects` + `Rooms` console screens (`AdminSection` + routes + shell), catalog-first subjects FAB sheet + optional-subject section create, shared `RoomPickerField` + `RoomOverlapConfirm` wired into section create (default + per-meeting), session create (single + bulk preflight ≤40 deduped windows), reschedule sheet; `subject_flagged` notification map; freezed regenerated.
  - **E2E**: `e2e/subject-catalog-rooms.spec.ts` (overlap 409→acknowledge journey with occupant details, two-teacher same-subject section isolation, admin Rooms console, teacher room field).
  - **Verification**: shared **279**, backend **1689 / 0 failed** (1 Docker-dependent skip; rooms 17 + subjects 31 + touched suites green; `authorization-policy`, gateway-timer and seed specs re-pinned), web **779 / 100 files** (tsc + eslint clean), Flutter **1048** (analyze 0, format clean). Playwright not run locally (Docker daemon unavailable) — same as the previous waves; run the new spec with the container stack.
  - **Follow-ups**: officer (president) create-session screen keeps a free-text room field (server-side resolution keeps it correct — parity follow-up); weekly schedule-clash advisory at section creation; availability chips are online-only by design.

### Done (cont.)
- **Completed sessions + attendance exports (web + Flutter, 2026-11-30)**:
  - **Backend**: `GET /docs/section-attendance/:sectionId?format=csv|pdf&range=7|30|all` — per-date detail rows (Date · Time · Student Number · Full Name · Status; no timestamps) plus a per-student summary (P/L/A/E/I + the standing-rule rate via `computeAttendanceRate`); scope = owning teacher / scoped super admin (`assertSectionAccess`); keeps only sessions that ran (ended / active / carrying records) with `date <= today`; roster students without a record in a kept session render `pending` (mirrors the per-session export); CSV appends the summary block + status totals; PDF renders summary table → daily-record table → totals. Pure `buildSectionAttendanceRows` + `sectionRangeLabel` exported for specs; filename `attendance-<section>-<code>-last7days|last30days|semester.<ext>`. The existing `GET /docs/session-attendance/:sessionId` (CSV/PDF with timestamps) is the per-session export.
  - **Completed-session UX (parity)**: web sessions list hides Activate for completed rows and adds row-level CSV/PDF export buttons; the web cockpit hides the QR/checkpoint cards for completed sessions and shows a "Session completed" card with Export CSV / Export PDF (the session badge reads Active/Completed/Scheduled). Flutter: completed session cards gain an export icon (`showSessionExportSheet` → `showAttendanceReportSheet`-style CSV/PDF chooser) and the cockpit replaces the token panel with a SESSION COMPLETED card with CSV/PDF buttons; the COMPLETED pill now also covers date-passed sessions.
  - **Section/subject report export**: web `AttendanceReportExport` (range select Last 7 days / Last 30 days / Whole semester + CSV/PDF) in the section detail header and per-section on the subject detail grid; Flutter `showAttendanceReportSheet` (range ChoiceChips + format buttons) wired into section detail buttons, per-section subject-detail cards, and the sessions list; `DocsApi.sectionAttendance`.
  - **Verification**: backend **1701 / 115 suites** (docs 78, incl. new section-report range/scope/builder specs), web **785 / 101 files** (tsc + eslint clean; new sessions-list test, cockpit completed tests, section-detail report-range test), Flutter analyze 0 + **1052 tests** (new sheet + cockpit completed-state tests), `dart format` clean, backend Prettier clean. Playwright not run (no Docker stack locally).

### Done (cont.)
- **Migrate self-heal (2026-11-30, unblocks the Coolify deploy)**: a deploy killed mid-migration leaves an unfinished row in `_prisma_migrations`, and every later `migrate deploy` then exits P3009 in seconds — the observed `service "migrate" didn't complete successfully: exit 1`. `backend/docker-entrypoint.sh` now lists unfinished rows via the compiled `dist-seed` Prisma client (`createPrismaAdapter`, Prisma 7 driver adapter) and runs `migrate resolve --rolled-back` on each before retrying — safe because every migration runs in one transaction, so a failed row means the DB rolled back to a consistent state, and the recent migrations are idempotent. A migration that genuinely cannot apply fails again on the retry with its real SQL error, bounded by `MIGRATE_RESOLVE_ATTEMPTS` (default 3; `0` restores fail-fast; wired into both compose files). Reproduced and verified locally against scratch Postgres: poisoned-DB run heals and applies all pending migrations (exit 0); a bogus failing migration surfaces `P3018 table "NoSuchTableEver" does not exist` on every attempt and exits 1 after 3. Note for the operator: a DB with a failed row older than the migrations dir (renamed/deleted) still needs a manual `migrate resolve --applied` — the loop reports the resolve failure loudly.
- **Rooms backfill case-dedup fix (the actual production blocker, 2026-11-30)**: the second failing deploy proved the heal loop fired (13s = 3 bounded attempts) yet the migration still failed on production data — reproduced locally: `20261129120000_subject_catalog_rooms`' backfill inserted rooms from a plain `UNION` + `NOT EXISTS`, which only sees rooms already in the table, not other rows of the same INSERT — two teacher-typed room strings differing only in case (`CS Lab 1` / `cs lab 1`) both passed and the second violated the case-insensitive unique index (in practice `Room_pkey` tripped first: the id is `md5(lower(code))`, identical for case variants). The backfill now `GROUP BY lower(code)` + `min(code)` so one canonical room per case-insensitive group is created, and all variants link to it. Verified end-to-end on scratch Postgres with case-variant section/session data: old SQL → `P3018 duplicate key violates unique constraint "Room_pkey"`; new SQL through the heal path → failed row resolved, migration applies, exit 0, and 4 sections + 2 sessions across 3 case spellings collapse into 2 canonical rooms. Dev volumes that already applied the old SQL will hit a checksum mismatch on the next `migrate deploy` — reset the volume (or `migrate resolve --applied`).
- **SectionsModule DI wiring fix + boot-graph tests (exposed once migrate stopped blocking the boot, 2026-11-30)**: the backend then crashed at boot — `SectionsService` injects `RoomsService` (rooms wave) while `SectionsModule` never imported `RoomsModule`; direct-construction unit specs cannot see module wiring, and the Coolify stack was never rebuilt locally after the rooms wave. `SectionsModule` now imports `RoomsModule`, and two new regression specs compile real module graphs with only leaf deps stubbed (`sections.module.spec.ts` and `app.wiring.spec.ts` compiling the full AppModule — lifecycle hooks don't run, so no real connections): both reproduce the exact `RoomsService at index [2]` failure when the import is removed and pass with it. Backend **1703 / 118 suites**; booted the real image against scratch Postgres+Redis — `Nest application successfully started` and `/api/health` ok.
- **Subject adopt 404 fix (pilot report, 2026-11-30)**: picking a **predefined catalog subject** on the professor dashboard failed with "Subject not found" — `SubjectsService.findOne` applied the teacher `subjectScope` (`createdById = me OR I teach a section`), which the adopt flow by definition cannot satisfy yet, while `catalog()` is deliberately unscoped. `findOne` now scopes by role: teachers open any active subject (nothing leaks — the catalog already exposes id/name/code/description to every teacher, and the included sections stay filtered to the teacher's own by `sectionScope`), students keep the enrollment scope + archived check, admins keep `adminSubjectWhere`. Both clients funnel catalog picks through `getSubject(subjectId)` (web deep-link to `/faculty/sections/create?subjectId=`; Flutter `SectionCreateScreen` fetch), so one backend fix repairs both. Archived subjects remain unadoptable (`@BlocksArchivedSubject` on `POST /sections`). New spec pins the adopt lookup + isolation; existing teacher/student/admin section-scope specs unchanged. Backend **1704 / 118 suites**.
- **Super-admin inspectors (2026-11-30, replaces the reused faculty views)**: the admin console now renders its own descriptive, strictly read-only surfaces instead of faculty pages. **Web**: `AdminSubjectInspector` (subject header + stats, per-section cards with instructor name/email/department, course, room, schedule, join-code state; catalog edit/archive stays and is audited; extraction: all-records CSV, class-photos PDF, per-section attendance report), `AdminSectionInspector` (professor contact, roster with P/L/A/D totals, officers, meetings with status pills; master list / class record / attendance report / class photos) and `AdminSessionInspector` (when/where/mode, final statuses with check-in times, imported/manual/disputed markers, proof grid; CSV/PDF + class photos) — the faculty pages branch on `role === 'super_admin'` and never render classroom controls to admins (the live cockpit/QR/overrides remain professor-only). **Backend**: `Section` payloads to super admins now carry `teacherEmail` + `teacherDepartment` (additive shared contract, Dart mirrors with freezed regen; teachers/students never receive another account's email — specs pin both sides). **Flutter**: new `/admin/sections/:id` inspector (outside the console shell; guard gains `adminPathPrefixes` for parameterized detail routes) reached from a "Sections" button + picker sheet on the admin Subjects console; admin session inspector is web-only by parity justification (session-level records stay in the reports/exports the console already has). Verification: backend **1706 / 118 suites**, web **789 / 102 files** (tsc + eslint clean, new AdminInspectors suite), Flutter analyze 0 + **1053 tests** (routes spec extended), `dart format` + Prettier clean. Playwright not run (no Docker stack locally).

### In Progress
- (none)

### Done (cont.)
- **Audit Remediation — 56 findings fixed (`plan/audit-remediation-plan.md`, executed 2026-11-23→25)**:
  - **Scope**: 5-agent read-only audit (backend ×2, web, Flutter ×2) → 56 verified findings across backend, web, ingest, Flutter (Expo `android/` untouched, byte-identical; shared contract additive-only). All 56 fixed in 5 waves plus W6 verification; per-fix specs in the plan, results in its Addendum.
  - **Ingest/scan hot path (W1, ING-01..11 + BE-01)**: gateway live scans now time by server `receivedAt` (client `scannedAt` honored for offline replays only) — lateness/expiry no longer forgeable; the drainer writer re-checks enrollment/`EnrollmentTombstone`/device-cooldown inside the advisory-locked tx (single round-trip; non-members land as disputed rows `student_not_enrolled`/`student_blocked_from_section`/`device_cooldown_active`, still chained); inserted disputed rows stamp `disputePreviousStatus=NULL` so teacher Reject restores `absent` (never resurrects a forged `present`); gateway `/attendance/check` is validate-only; `scan-check:`/`scan-submit:` rate-limit buckets split; null-geofence in-person tokens disputed `missing_geofence`; advisory ledger lock acquired before row locks on all control-plane writers (`acquireSessionLedgerLock` + re-entrant append; **0 deadlocks** under the full burst); the writer persists batched `ScanAttempt` rows with per-leg linkage + RA-10173 zero-GPS rules (`INGEST_PERSIST_SCAN_ATTEMPTS` kill switch) so F8 timeline/F2 radar see gateway traffic; legacy `/sync/attendance` returns the receipt contract; PIN limiter TTL fixed (`pexpire` seconds→ms) and key namespace aligned (`polycheck:rate:pin-attempt:`); expired offline replays dispute as `expired_offline_activation` and can never claim-end a session (BE-01). V2 concurrent-conflict deliberately stays control-plane-only at ingest (documented follow-up).
  - **Backend platform (W2, BE-02..13)**: tombstone check moved inside `createEnrollment`'s locked tx; system-reports scoped by department for `scope:'department'` admins (stats/list/findOne/screenshot); `changeUserRole` bumps `authVersion`, deletes sessions, clears designation flags on demotion; background import re-reads the actor fresh (disabled/demoted jobs refused + audited); import update-mode no longer clobbers `department` when the CSV omits it; device unregister without `deviceId` no longer arms a no-exempt cooldown; push-token registration 409s on cross-user claims (`push_token_in_use`); `GET /settings` redacted to a default-deny allowlist for plain teachers (IT/super-admin full read); daily cron lock TTL 25h→2h with `(lock.skip)` warn marker; student-login lease 15s→60s **plus** a post-create exclusivity re-assert that deletes only the losing login's session; enrollment-code compare is `timingSafeEqual`; subject detail filters included sections by `adminSectionWhere` for department admins. Bonus: duplicate subject `code` now 409 instead of 500.
  - **Web (W3, WEB-01..13 + ING-07 labels)**: per-account AES key creation is single-flighted with failure eviction + init-time seeding (first-sync race can no longer produce undecryptable caches/terminalized queue rows); offline queue check-ins drain via `POST /attendance/scan` (the committing path — was silently dropped by `check()`); cockpit/kiosk/maintenance countdowns use the `/health` trusted clock; disputes fetch `status:'all'` (Resolved History works); radar dedupes live anomalies vs refetched denied attempts; kiosk finale keeps last-known counts when the final refetch fails; proof delete goes through `useRunMutation` with confirm/busy; dispute Reject renders the authoritative restored status (`disputePreviousStatus`); sw.js no longer caches authenticated documents and `CLEAR_API_CACHE` purges them; ScanQrModal re-enters the PIN phase only for PIN-classified errors; OfflineSyncPanel drains immediately on enqueue using the live pending count; drain deletes only the drained leg's optimistic row; `restoreSession` skips the auth-changed emit when the profile is unchanged (users console no longer refetch-flashes every 60s); gateway dispute reasons render with label/icon fallbacks.
  - **Flutter (W4/W5, FLR-01..11 + FLF-01..08 + ING-07 labels)**: `ExcuseReasonConverter` added to `AttendanceRecord` (snake_case wire decode; excuse flow works and the sync queue no longer deadlocks on excused receipts); unknown `NotificationType` degrades instead of failing the whole inbox; restore errors land `signedOut` and protected routes park on a boot splash during restore (no fail-open window, corrupt-profile crash can't pin `restoring`); session-replacement monitor self-heals after its reconnect burst; PIN vault decrypt never rotates the key; teacher key provisioner derives state from the session key only (revoked keys re-upload); batch-level 409 stays retryable; outage interceptor installs at bootstrap; assistant regenerate re-sends the last user turn (composer untouched) and Stop wins the race against the in-flight send; manual status cycle drops `pending` (DTO allowlist parity) and disputed/excused rows can't be cycled (guard + toast); manual token entry enforces the fallback policy like the image path; officer permission expiry uses the TrustedClock; section create caps (course 30/section 100/room 100), backend time regex, `firstDate` today; enrollment import caps name/program at 150; cockpit filter tabs gained `incomplete`/`excused`; gateway dispute reasons labeled.
  - **Verification**: shared 202 (unchanged), backend **1,125 / 87 suites**, web **571 / 80**, ingest **124 / 10** (incl. 21 real-PostgreSQL integration tests), Flutter **832** (analyze 0), `pnpm build` 4/4; Chromium E2E **133 passed / 0 failed / 4 skipped** against the rebuilt container stack (2 spec re-pins: roster tap → student dialog from `9e5c6a0`; F7 closes the dialog before Restore & Replay — Radix overlay covers the z-45 panel); Firefox touched-spec gate 26/28 (2 pre-existing drifts outside the touched set); WebKit failed-set 7/8 with headroom (F9 under a concurrent 2000-login bcrypt storm); k6 10k/200VU gateway burst **0% failures / 100% checks** (drainer kept up: `ingest_drain_failures_total 0`, buffer 0) with `pg_stat_database.deadlocks = 0`; ledger verify **verified over 91,367 records / 1,662 sessions** after the burst; live DB evidence: 600 unique rows written through the new writer, 0 membership disputes for enrolled students, 600 `ScanAttempt` rows with per-leg linkage. Benchmark latency (p50 281ms @587 rps) is profile-bound (2-core single-worker profile vs the recorded 4-worker baseline) — like-for-like rerun listed as a follow-up.

### Done (cont.)
- **Assistant Panel Redesign (`plan/assistant-panel-redesign-plan.md`, AP1–AP5 + AM1)**:
  - Web: shared `AssistantShell` with Dock (compact panel), Theater (centered `min(1120px, 92vw) × min(760px, 86vh)` overlay with scrim) and Focus (full-page) geometries; remembered per-device preference (default Dock); no global hotkey; Esc ladder; focus trap/`aria-modal`/scroll lock; role-aware bubble label/aria/tooltip.
  - Chat UX: markdown rendering (react-markdown + remark-gfm, token-styled tables/bold/lists, CSP-safe), collapsible tool activity, copy/regenerate/inline retry (regenerate re-runs the last user turn without duplicating it), stop-while-streaming + reconcile, attachment file cards with progress/check, smart scroll + jump pill, auto-grow composer with Stop, grouped messages and timestamps.
  - Threads: per-user Redis index (`ai:user-threads:<userId>`, 7-day TTL, cap 20, newest-first, title = first user message ≤60 chars) kept in sync from the thread-save path; `GET /ai/threads`, `DELETE /ai/threads/:id` (ownership-checked, audited); `ThreadsRail` in Theater/Focus.
  - Android parity: copy, collapsible activity, attachment cards, stop/reconcile, GFM tables via `react-native-markdown-display`, role empty-state parity.
  - Verification: backend 615 tests / 58 suites, web 183 / 30, Android 214 / 16, shared 87 / 5; typecheck/lint/format/build clean; live smoke on the rebuilt Docker stack (thread list → regenerate with a single user turn → delete).

### Done (cont.)
- **Account Governance — delegated resets, teacher overrides, device binding/cooldown, universal profile (`plan/account-governance-plan.md`, GOV-0–GOV-7)**:
  - **Shared contract**: `User` gains `boundDeviceId`/`deviceBoundAt`/`deviceCooldownUntil`/nullable teacher permissions/contacts/`delegatedPermissions`; new `ApiClient` methods (`teacherResetStudentPassword`, `emergencyReleaseDevice`, `unregisterDevice`, `updateContacts`); create/reset inputs accept omitted passwords and results carry a one-time `temporaryPassword`; pure `effectivePermission`/`cooldownRemainingMinutes`/`formatCooldownRemaining` helpers + zod schemas.
  - **Backend**: migration `20261030120000_account_governance_device_binding` (7 nullable User columns + idempotent settings rows); settings keys `allow_teacher_password_reset`, `allow_teacher_emergency_device_unbind`, `device_cooldown_hours` (1–24, default 2) with `getTeacherDelegationPolicies()`. New `DeviceBindingService` (mobile-login cooldown gate, lazy write-on-change binding, self-unregister arming `max(existing, now+N)` + revoking all sessions, effective-permission merge). New `UsersService` governance methods with advisory-locked enrollment checks, rate limits, fail-open audits (`teacher.password_reset`, `teacher.device_release`, `student.device_unregister`, `contact.updated`), notifications, and a crypto-random `PCK-XXXXXXXX-XX!` generator satisfying the 12-char policy. Mobile login DTOs accept `deviceId`; attendance scan acceptance lazily binds; self-service change-password now bumps `authVersion` while advancing the invoking session's `generation`; `GET /auth/me` exposes teacher `delegatedPermissions`; `AllExceptionsFilter` forwards `remainingMinutes`.
  - **Web**: ApiHttpError carries `code`/`remainingMinutes`; Accounts settings tab exposes the two switches + cooldown field; Users create/reset flows generate credentials server-side and show a copyable `CredentialResultDialog`; teacher User dialog gains tri-state permission overrides; student detail + section roster share `StudentGovernanceActions` (reset modal → credential dialog, emergency release reason modal, device status chips); new `/profile` page (identity, password rotation, contacts, student device panel with cooldown countdown + unregister confirm) and a Profile sidebar entry for all roles.
  - **Android**: mobile login sends the SecureStore installation id and branches on typed `device_cooldown_active` with a branded countdown modal; new root `/profile` screen (identity/password/contacts/device + unregister Alert); ID-card device chip + profile shortcut; student detail gains reset/release actions and credential/release sheets; Users screen uses generated credentials, copy sheets, and permission tri-state; More sheet gains Profile & security; settings mirror adds the governance controls; the uppercase `PASSWORD_CHANGE_REQUIRED` dead-branch is fixed.
  - **Verification**: backend 712 / 65 suites, web 274 / 44, Android 310 / 23, shared 95 / 6; `pnpm lint`, backend format/validate, `pnpm build` clean. New/updated Playwright coverage in `e2e/account-governance.spec.ts` and `e2e/admin.spec.ts` (generated-credential modals).

### Done (cont.)
- **System Issue & Feedback Reporting (`plan/system-reports-plan.md`, SR-0–SR-7)**:
  - **Shared contract**: `ReportCategory`/`ReportSeverity`/`ReportStatus` unions + label maps, `SystemReport`/`CreateSystemReportInput` (with client telemetry fields: `deviceInfo`, `appVersion`, `route`, `networkType`), filters/page/stats types, `CreateSystemReportSchema` + status-update zod, and `ApiClient` methods (`createSystemReport`, `getMySystemReports`, `getSystemReports`, `getSystemReportStats`, `getSystemReport`, `updateSystemReportStatus`). Fixed a latent shared-packaging gap: `@polycheck/shared/validation` is now a real export path (tsup entry + exports map).
  - **Backend**: model `SystemReport` (enums `ReportCategory`/`ReportSeverity`/`ReportStatus`, FK `User` cascade) via migration `20261031120000_system_reports_and_feedback`; `backend/src/reports/` module: `POST /reports` (student/teacher, Redis rate limit 5/hour/user), `GET /reports/my` (latest 100), `GET /reports` + `GET /reports/stats` (super admin; filters category/severity/status/role/search/dates + pagination), `GET /reports/:id`, `PATCH /reports/:id/status` (institution scope only — department chairs read-only), `GET /reports/:id/screenshot` (owner or super admin). Identity (`userId`/`userRole`) is stamped server-side; screenshots reuse the proof pipeline (`decodeImageDataUrl` ≤5 MB + `ProofStorageService`) with a fail-open attachment (storage errors keep the report); `admin.report.status_changed` audits (fail-open) with `from/to/noteUpdated/ipAddress`; `resolvedAt`/`resolvedBy` stamped on entering resolved and cleared when leaving; submitter notified via new `system_report_resolved` type.
  - **Web**: `report-telemetry.ts` (pure UA summarizer + `navigator.connection` mapping); `ReportIssueDialog` (category hints, severity radio pills, 5–120 title/description validation via shared zod, 5 MB image attach) hosted in the sidebar footer for students/teachers and on `/profile`; profile gains "My reports" tab (`MyReportsPanel` status pills + admin notes); new `/faculty/system-reports` cockpit (5 metric cards incl. unresolved + scanner/GPS + resolved-this-month + critical, category/severity/status/role/date/search filters, table → detail drawer with telemetry grid, streamed screenshot, status select + admin notes; department-scope read-only banner); notification label/destination maps extended.
  - **Android**: `report-issue.tsx` route (students/teachers; auto device label from `Platform` + `expo-constants` version, `usePathname`, network `unknown` until expo-network lands, `expo-image-picker` attach); Faculty More sheet gains "Report an Issue", super More sheet gains "System Reports"; profile screen gains report entry + "My reports" section; new `(faculty)/system-reports.tsx` cockpit (MetricTiles, status/category chips, search, detail bottom sheet with diagnostics + auth'd screenshot fetch (new exported `getReportScreenshotDataUrl` + tested `bytesToBase64`), triage controls); notification icon map extended.
  - **Verification**: shared 95 / 6, backend 727 / 66, web 283 / 46, Android 314 / 24; typecheck/lint/format/build clean; Docker stack rebuilt and smoke-passed (migration applied; student create → `GET /reports/my`; 6th submission → 429 `rate_limited`; admin resolve → `resolvedAt`/`resolvedBy` + audit `open->resolved` + `system_report_resolved` notification; `/faculty/system-reports` and `/profile` serve 200; smoke data cleaned).

### Done (cont.)
- **Hybrid Attendance — dual checkpoints, meeting PIN, zero-GPS online mode (`plan/hybrid-attendance-plan.md`, HYB1–HYB6)**:
  - **Shared contract**: `SessionMode` (`in_person|online`) + `CheckpointType`; extended `Session`/`QRTokenPayload` (additive `mode`/`checkpoint`/`pinRequired`/`pinHash`/`validitySeconds`, legacy token normalization); `AttendanceStatus += incomplete`; nullable record coordinates + per-leg `checkIn*/checkOut*` fields; `pin-hash.ts` (PBKDF2-HMAC-SHA256, 100k iterations, 60–300s checkpoint validity, injected CSPRNG); `SessionCreateSchema` mode superRefine (online rejects geofences), `BulkSessionCreateSchema`, `ApiClient.generateCheckpointQrCode` + scan `pin`/nullable-coordinate contracts. `@noble/hashes@1.8` as a shared dependency.
  - **Database** (`20261101120000_hybrid_mode_dual_checkpoint`): `SessionMode` enum; `Session` gains `mode`, per-leg tokens/expiries/pin hashes/validity/grace, `autoEndAt` (+index); geofence columns nullable; `ScanAttempt` gains nullable coordinates + `checkpoint`/`pinVerified`; `AttendanceRecord` gains nullable coordinates, per-leg times/statuses/tokens/attempt FKs; mode/column CHECK constraint; `autoEndAt` backfill for in-flight sessions. Historical rows unchanged.
  - **Backend**: dual-arm activation state machine (atomic claims, online arms refused after expiry without ending the class, window-bounded regeneration), zero-GPS roster seeding (`latitude/longitude: null`), server-side PIN gate against the session hash with a per-student per-checkpoint `pin-attempt:*` limiter (6 / 10 min ⇒ `pin_locked`), per-leg reconciliation gates + null-normalized replay, `resolution.ts` matrix (`present`/`late`/`incomplete` with `missed_checkin|missed_checkout` notes/`absent`; disputed + manuallySet exempt) shared by `end()` and the `autoEndAt` cron, cache TTL from the deadline, `present()` strips checkpoint tokens + PIN hashes, `incomplete` propagated through reports/trends/standing/docs/AI, excuses accept `incomplete`.
  - **Web**: session wizard mode toggle + RA 10173 notice (no geofence), mode badge and two-step cockpit (validity seconds/start grace/PIN toggle/auto-generate/PIN chip/regenerate/per-leg roster badges/incomplete counts+filters+override cycle), screenshot-first online scan modal (no geolocation call, PIN phase), offline online scan queue (null coordinates + encrypted PIN), status/report/donut/trend surfaces including `incomplete`, zero-GPS CampusMap fallback, privacy page clause.
  - **Android**: cockpit parity (mode badge, dual steps, PIN bottom sheet with auto-generate, per-leg badges, zero-GPS card), create wizard mode toggle, scan screen location suppression + PIN modal + mode-aware fallback policy (`shouldShowScanFallbacks` — online screenshots always available; in-person keeps the prod env pin), api-client checkpoint signing/offline queue, status maps/history filters/report donut/dashboard trends.
  - **Verification**: shared **108 tests / 7 files**, backend **746 / 67 suites**, web **285 / 46**, Android **317 / 24**; `pnpm lint`, backend `lint:check` + `format:check`, all package typechecks and `pnpm build` clean. New backend suites: resolution matrix, hybrid validator (zero-GPS/PIN correct-wrong-locked-disabled/unarmed/end-grace), service-level RA null-coordinate persistence, online activation/regeneration. New `e2e/hybrid-attendance.spec.ts` (UI arms PIN-protected start/end checkpoints; student scan asserts `coordinates: { latitude: null, longitude: null }`).

### Done (cont.)
- **Login "Session Expired" Loop — Fix (diagnosing-bugs investigation)**:
  - **Symptom**: intermittent "session expired"-style failure right after login on both roles, sometimes requiring 2–3 attempts; the login POST always returned HTTP 201 yet the browser bounced back to the landing/login page.
  - **Root cause**: every successful login emits `auth.session-replaced` (`reason: new_login`), and the realtime gateway broadcasts it to the entire user room with force-disconnect. The root-layout `AuthSessionMonitor` socket — connected whenever any cached user exists (same-tab re-login, another tab, or a still-valid session in a persistent browser profile) — received that broadcast **for the browser's own fresh login**, and the WebSocket event can beat the login's HTTP response on the wire, so even an immediate `/auth/me` probe could still carry the pre-login cookie. The monitor then ran `api.logout()` — which by then carried the just-created cookie and deleted the new session server-side — plus its full-reload bounce, making the login look broken.
  - **Fix**: termination paths now recognize the self-addressed broadcast. New exported `isOwnLoginInFlight()` in both clients marks an in-flight login (`noteLoginStarted`, cleared in a `finally` on every exit path so the stamp can never outlive the response); the monitor skips termination only while that stamp is live, otherwise it **probes `GET /auth/me`** — a genuinely replaced device fails it (null) and takes the existing destructive path exactly as before, keeping single-session enforcement intact; network failures never prove revocation. (An earlier draft also skipped during a 5s post-completion window — removed: after the login response completes the fresh cookie is applied and a probe is authoritative, so a cross-device replacement arriving seconds after this device's own login still terminates correctly.)
  - **Regression coverage**: new `e2e/auth.spec.ts` journey "re-login from an already signed-in browser does not bounce the fresh session" (one Playwright test = persistent profile; verified red before the fix); Android `lib/session-replacement.ts` decision helper + jest suite (self-signal skip incl. grace window, probe-driven termination, network-failure no-op).
  - **Also fixed while here**: `e2e/auth.spec.ts` super-admin nav expectation missing the GOV-era `Profile` sidebar entry, and a flaky `SessionGuard.test.tsx` teardown race (Once-401 mock replaced with an all-401 implementation). Web `AuthSessionMonitor`'s termination handler hoisted to module scope for `react-hooks/immutability`.
  - **Verification**: 51/51 auth E2E specs across Chromium/Firefox/WebKit including the new journey on all three engines; full Chromium suite 92 passed / 3 skipped / 0 failed after the drift fix; web unit suite 285 / 46 files; Android 322 / 25 suites; frontend lint/typecheck clean; live persistent-profile reproduction loop lands on the dashboard on every attempt (was 100% bounce before the fix).

### Done (cont.)
- **Single-active-session scoped to students (`backend/src/auth/session-policy.ts`)**:
  - **Request**: one-device login enforcement (session replacement) applies only to students; teachers and super admins may keep concurrent devices (e.g. mobile scanner beside the web cockpit).
  - **Policy module**: `enforceSingleSession(role)` (students only), `resolveSessionGeneration(account)` — students bump `authVersion` and stamp the new value; staff stamp the **current** `authVersion` without bumping — plus `resolveSessionCreateAfter` (`delete-self` on generation mismatch vs `authVersion` for everyone; `delete-others` students only; `keep` for staff) and `broadcastsLoginReplacement(role)`.
  - **Wiring**: Better Auth session `create` hooks consume the policy (`before` no longer bumps `authVersion` for staff; `after` no longer deletes sibling sessions for staff); `AuthService.createSession` emits `auth:session-replaced` (`reason: new_login`) only for student logins, so staff other devices are never kicked or notified on a new login. Security revocations are unchanged for all roles: delegated/admin password resets, account enable/disable, and self-service password rotation still bump `authVersion` (and delete sessions), so every staff session dies through the authenticator's generation check; those events also still broadcast over realtime.
  - **Tests**: new `session-policy.spec.ts` (role × active × generation matrix, broadcast gate); `auth.service.spec.ts` now asserts the `new_login` broadcast for students and **no broadcast** for faculty and super-admin logins. Backend **754 / 68 suites**.
  - **E2E journeys (auth.spec.ts)**: "faculty can be signed in on two browsers simultaneously (staff multi-session)" — second context login leaves the first dashboard intact; "student single-session: signing in on a second browser ends the first" — the first device is ejected to `/` via realtime + `/auth/me` probe. API-level container check: two faculty jars both `200 /auth/me`; student first jar drops to `401` after the second login.
  - **Android**: root-layout monitor keeps the guarded path (students still get the self-broadcast); `shouldTerminateForReplacedSession` probe semantics updated to in-flight-only.
  - **Superseded (2026-11)**: the device-integrity login gate removed login-time replacement — successful student logins no longer bump `authVersion`, delete siblings, or emit `auth:session-replaced`; a second device is now rejected with `403 active_session_elsewhere` instead of ejecting the first.

### Done (cont.)
- **Vulnerability Hardening Patch Wave (plan/vulnerability-hardening-plan.md, V1–V4)**:
  - **V1 (unfair `incomplete` on forgotten End-QR)**: `resolveSessionAttendance` gained `endArmed?: boolean` (default true, backward-compat lock) — an online session whose Checkpoint 2 was never armed resolves check-in-only rows to `present`/`late` instead of `incomplete`/`missed_checkout`. `end()` and the `autoEndAt` cron derive the flag from the pre-claim row (both closers null `endQrToken` inside their claim updateMany *before* calling the resolver — do not re-read after the claim).
  - **V2 (teleportation trap)**: otherwise-valid accepted scans are checked against the student's other-session credits (status present/late, or online `pending` with an accepted `checkInToken`) within 30 min **and** a matched-date overlapping `HH:mm` window (half-open; intersection decides even for stale-but-active sessions; unparsed clocks fall back to recency). Conflicts persist as disputed rows (`disputeReason=concurrent_session_conflict`, description carries the other `subjectName`), teacher dispute rail renders them via new label/icon entries on web + Android. Teacher manual attendance is exempt. Env: `CONCURRENT_SESSION_CONFLICT_DETECTION` (default true), `CONCURRENT_SESSION_LOOKBACK_MINUTES` (default 30, 1–720).
  - **V3 (zombie student)**: new `EnrollmentTombstone` table (migration `20261102120000_enrollment_tombstone`, unique `[sectionId, studentId]`; `Section`/`User` relations incl. `SectionRemovals` Restrict) written inside `removeStudent`'s locked transaction; `enrollByCode` + `enrollViaCode` reject with `403 code=student_blocked_from_section`; teacher `enrollStudent` clears the block inside `createEnrollment` (locked) and bulk import clears for every created enrollment. No retro-block of historical removals; expired-code errors keep precedence.
  - **V4 (ghost professor)**: `activate()` optionally accepts teacher `latitude/longitude` (+ `overrideTeacherLocation`), gated to in-person sessions only (online stays RA-10173 zero-GPS). Off-campus fix beyond `max(geofenceRadius, 150)` ⇒ typed **409** `teacher_location_outside_geofence` carrying `distanceMeters/allowedDistanceMeters/canRequestOverride` (forwarded by `AllExceptionsFilter`); a confirmed override re-sends with the flag, writes the fail-open `session.activation_override` audit row, and proceeds. Web cockpit captures a one-shot `navigator.geolocation` fix (absent fix = info toast, unchanged behavior) and hosts an accessible override alertdialog; Android mirrors it via `expo-location` + native destructive Alert. `GenerateCheckpointQrInput.teacherLocation?` rides the shared contract; offline queued activations stay coordinate-free by design. Env: `TEACHER_ACTIVATION_LOCATION_ENFORCEMENT` (default true), `TEACHER_ACTIVATION_TOLERANCE_METERS` (default 150, 30–2000).
  - **Verification**: backend **778 / 68 suites** (24 new tests across resolution/attendance-conflict/sections-tombstone/sessions-gate), web **285**, Android **322**, shared **108**; typecheck/lint/format clean; `pnpm build` clean; full Chromium E2E **100 passed / 3 skipped / 0 failed**; hardening spec 8/8 on Firefox + WebKit; containers rebuilt with the tombstone migration applied and the V2/V3/V4 flows smoke-verified live.

### Done (cont.)
- **Android runtime + polish wave (post-device feedback, 2026-11-07/08; addendum in `plan/apk-readiness-plan.md`)**:
  - **Styled-TextInput crash**: `react-native-css@3.0.7`'s TextInput wrapper declares `{ textAlign: true }` in `nativeStyleMapping` and runs `path.split(".")` on that **boolean** whenever the resolved style carries a `textAlign` value (`text-center` class) — crashing the faculty QR-validity prompt, checkpoint prompts (validity/grace/PIN), enroll screen and scan PIN modal at render. Fixed app-side (`7d7f846`): `textAlign` moved to inline `style` on all 6 inputs (same pattern as the working inline-styled login inputs). Upstream `3.1.0-rc.1` still contains the bug (byte-identical), so the evaluated `nativewind@5.0.0-rc.1` + engine bump was **reverted**; `ImageBackground.backgroundColor: true` is the same trap but unused in this app.
  - **Navigation life** (`803a831`): detail screens live in hidden tabs (`href: null`), so navigation was unanimated over a white platform background. Root `Stack` gains themed `contentStyle` + `slide_from_right` + pop-style replaces; both Tabs groups gain `animation: 'fade'` + themed `sceneStyle`; the `key={isDark}` full-navigator remount removed (white flash on dark-mode toggle); mount-time `SplashScreen.hideAsync` race removed (splash hides at fonts+session ready; themed root behind it); `active:` press feedback on CampusButton/Card/IconButton; CampusToast animated with Reanimated (`FadeInDown`/`FadeOutUp`, reduced-motion gate, new jest mock for reanimated); `router.back()` for two back buttons that used `router.replace` (scroll-position loss); `CampusSkeleton`/`DashboardSkeleton`/`ListSkeleton` primitives adopted on the cockpit, faculty dashboard, and faculty subjects (removes the false "No subjects yet" during load and the white null-return on the cockpit chain).
  - **Verification**: emulator mid-flight push frame (88.9% maroon / darkened blend) instead of a white flash; Android 656/656 tests; typecheck clean; styled-bundle gate green with the fix; EAS preview build `86603ed8-6c75-4e5e-b100-21c5bd2633b8` (artifact QR reissued). Emulator diagnostic pitfall: a wedged AVD compositor can render screencaps all-black for the app window while the launcher composites fine — **reboot the emulator** before trusting black screenshots (AVD reboot restored real pixels; no app code involved).

### Done (cont.)
- **APK Release Readiness & Build-Pipeline Proofing (`plan/apk-readiness-plan.md`, APK0–APK10)**:
  - **Unstyled-APK root cause (proven)**: root `.gitignore` pattern `metro.config.js` ignored `android/metro.config.js`, so EAS builds ran without NativeWind v5 / `react-native-css` wiring. Expo SDK 57 still resolves the `.css` import on native without NativeWind and silently ships an empty stylesheet (the bundle succeeds). Emulator builds worked because the file existed locally. Fixed by anchoring the ignore to `/metro.config.js` and committing the project config.
  - **Regression gates**: `scripts/verify-tracked-build-files.mjs` (release-critical files present, tracked, not ignored) and `scripts/verify-android-bundle-styles.mjs` (production `expo export` must contain `twsa-safe-area` / `color-red-50` / `color-zinc-700`; proven to fail 3/3 when the Metro config is absent) are wired into the CI `verify` job. `android/RELEASE.md` gains the post-build APK/AAB fingerprint check.
  - **EAS preview config**: `build.preview` now references the EAS `preview` environment and keeps the deployed staging `EXPO_PUBLIC_API_URL`; docs cover physical-device URLs and the non-dev startup guard.
  - **Dependency alignment**: Expo `57.0.32`, RN `0.86.3`, expo-router `57.0.30` and the rest of the SDK patch line — `expo install --check` exits 0 and `expo-doctor` is 21/21. Metro 0.84.5 replaced `image-size` with its own asset parser, so the former `image-size` override and `patches/metro@0.84.4.patch` were removed as obsolete; the styled-bundle gate still passes on 0.84.5.
  - **Security**: `next 16.4.1` (two critical RCE advisories), `@sentry/nextjs 10.75.2` (critical middleware bypass), `better-auth 1.7.7` (critical OAuth-state + two highs; no Prisma migration needed), zod `4.6.7`; overrides for body-parser 2.4.0, multer 2.5.0, undici 8.12.2, vite 7.3.7, node-forge 1.4.1, qs 6.16.2, markdown-it 14.3.3. `pnpm security:audit` exits 0 with one justified ignore (`decode-uri-component` via `query-string@7`; the fixed release is ESM-only and would break Expo Router deep-link parsing). Two stale ignores (withdrawn/fixed advisories) were removed.
  - **Hygiene**: 7 frontend lint warnings cleared (0 problems), the Android Jest teardown warning eliminated via in-band `maxWorkers: 1` (Windows jest-worker 500 ms shutdown race with no real handle leak; scanner fake-timer restore moved to `afterEach`), and a full-suite `SessionGuard` `waitFor` timeout hardened.
  - **Verification**: shared **176**, backend **993 / 82 suites**, web **398 / 59 files**, Android **656 / 35 suites**; frontend/backend/android typecheck, lint, format, Prisma validate, Next build, backend build, `expo install --check`, `expo-doctor 21/21`, `pnpm security:audit` exit 0, and a styled production export all pass locally. EAS preview build `fe94588c-7f16-4eea-9777-ab6a2b0a17f8` finished; the downloaded APK's Hermes bundle contains `twsa-safe-area` (×4), `color-red-50`, and `color-zinc-700`, proving the shipped artifact is styled. Visual device smoke remains.

### Done (cont.)
- **Android keyboard + layout guards (post-device feedback, wave 3; uncommitted)**:
  - **Android 15+ keyboard**: edge-to-edge (targetSdk 36) makes `adjustResize` a no-op, so forms were covered by the IME. New `android/lib/keyboard.ts` (`keyboardAvoidingBehavior` → `padding` on iOS/API 35+), root `KeyboardAvoidingView` around the root `Stack` when `Platform.Version >= 35`, and the helper applied to the remaining Android KAVs (scan PIN/manual modals, dispute/excuse modals, bulk import sheet) plus KAV wraps on the faculty cockpit QR-validity/checkpoint sheets. `'height'` avoidance removed from `enroll`/`change-password` (double compensation), which now rely on the root inset.
  - **Sign-out confirmation**: new `android/lib/sign-out.ts` `confirmSignOut()` destructive Alert; all 10 sign-out affordances (student dashboard/history/ID card; faculty dashboard/subjects/attendance/excuses/reports; super dashboard; forced change-password escape) route through it. Profile logout remains the post-unregister confirm.
  - **Scanner layout**: the gold frame + instruction no longer render under the floating bottom panel — the panel height is measured (`onLayout`) and fed into the overlay padding, the header is reserved (96pt), and the scan frame is height-aware (`min(width*0.82, 340, height-470)`).
  - **Student session detail**: status now Scheduled / Active / Completed (was "Completed" for every non-active session); while armed it renders the signed class QR so class officers can display it, otherwise an "Awaiting instructor activation" explainer. Activation itself stays instructor-only by design: the backend `POST /sessions/:id/activate` is `@Roles('teacher')` and tokens must be signed with the instructor's provisioned device key — server-signed officer activation is a product/security decision, not implemented.
  - **Verified**: Android typecheck clean, **656/656 tests**, styled-bundle gate PASS (`twsa-safe-area=4`). EAS preview build `b8ffc0a9-feb8-4fa0-9b1f-f2f28804bd20` finished; artifact `https://expo.dev/artifacts/eas/hLKSlevPHE9usJujzjYtxqYbOIMT5MwKbqUHWf0nJAk.apk` (149.8 MB) fingerprint re-verified; installed on AVD (API 37) — landing renders styled (81% maroon), zero fatal/RN errors, and with the IME open on the login form the password field + SIGN IN stay fully visible (root KAV path confirmed). Authenticated screens remain device-unverified (no staging credential).

### Done (cont.)
- **Device-bug batch (wave 4, uncommitted)**: new `KeyboardAwareScrollView` (focused-input reveal on `keyboardDidShow`; adopted across faculty/super forms + login) and modal KAVs for input sheets; week-carousel snap/gesture tuning + responder-guard removal via backdrop-sibling modals; `cachedListOrThrow` empty-cache policy (cold cache surfaces retry, warm cache stays offline-first); `getStudentSections` hits role-scoped `/sections` (mobile + web); student dashboard/history/schedule keep last data with request-id ordering + refresh-failure toasts; permission card re-checks on focus; `campusDateOf` Manila date-boundary fix; sign-out in-flight stamp honored by `useAuthGate` and the root redirect (staff logout double-replace race) with profile unregister routed through it; More sheet restructured so item navigation commits after the modal closes. Verified: Android typecheck clean, **661/661 tests / 36 suites**, frontend `tsc` clean, styled-bundle gate PASS. Device smoke + APK rebuild pending.

### Done (cont.)
- **Course-on-section, session slot selector & dispute submit fixes (`plan/course-section-session-fixes-plan.md`, CS1–CS4 / SL1–SL3 / DS1–DS2)**:
  - **Course on sections**: shared `CAMPUS_COURSES` catalog (`shared/src/constants/campus-courses.ts`; draft list pending registrar confirmation) + `campusCourseByCode`/`campusCourseName`/`campusCoursesByDepartment`; new `Section.course?: string` (Prisma `course String?`, idempotent migration `20261110120000_section_course`, optional in `CreateSectionDto`/`UpdateSectionDto`, trimmed and returned by `presentSection`); `formatSectionHeading`/`sectionCourseLabel` (`shared/src/utils/section-label.ts`). Web create-section now requires a Course select (catalog grouped by department + "Other — specify manually"), and the course renders on the faculty dashboard, subject cards ("Courses: …"), section grid/header/selects, sessions list, attendance, search, at-risk filter, and student subject pages. Legacy rows without a course render exactly as before.
  - **Session class-meeting selector**: new `frontend/src/lib/session-slots.ts` helpers; single create exposes a "Class meeting" select built from the section schedule (defaults to the date's weekday, picking a slot moves the date to its next occurrence and refills times/room, custom option for make-up dates); bulk create replaces the single weekday/time pair with one editable row per schedule slot. Contract: `BulkSessionInput.slots` + `BulkSessionSlotSchema` (legacy `daysOfWeek`+global pair still valid) and `CreateBulkSessionsDto.slots`; `createBulk` lets slots win, sweeps each slot's weekday with its own times, dedupes identical rows within a request, and keeps the existing date-level conflict/P2002 semantics.
  - **Student dispute submit**: root cause was the backend `@MinLength(10)` on description plus a submit handler with no `try/catch` (a 400 vanished silently). The dialog now requires a 10–1000-char trimmed description (counter, hint, `aria-invalid`, submitting state, `role=alert` feedback); the dashboard handler catches `ApiHttpError` and surfaces its message with no unhandled rejection; "Other" now posts `reason: 'other'` (added to `StudentDisputeReason`, the backend allowlist, and the teacher dispute label/icon maps on web + Android).
  - **Verification**: shared **198 / 17 files**, backend **1002 / 82 suites**, web **442 / 65 files**, Android **661 / 36 suites**; backend typecheck/lint/format, frontend `tsc`/lint (0 problems)/tests, Android `tsc`, and `pnpm build` clean. New `e2e/section-session-fixes.spec.ts` (course display, slot selector + per-slot bulk, dispute validation) and the faculty section-create journey updated; Playwright was not run locally (Docker daemon unavailable).

### Done (cont.)
- **Student device-integrity login gate (web-only UX; `plan/device-integrity-login-plan.md`, LI1–LI3 + LI5-web + VER)**:
  - **Shared**: `DeviceIntegrityErrorPayload`/`ActiveDeviceKind` (`shared/src/types/device-integrity.ts`), `formatCooldownCountdown` (`shared/src/utils/device-integrity.ts`), `User.cooldownDeviceId`, `EmergencyDeviceReleaseResult.hadBinding`.
  - **Backend**: student-only `DeviceBindingService.assertLoginAllowed` on **both** `/auth/login/student` (web, now sends `deviceId`) and `/auth/mobile/login/*`; a live valid session on another device → `403 active_session_elsewhere` (`activeDeviceKind`, `activeSessionLastActiveAt`) and the active device is **not** kicked; successful student logins no longer bump `authVersion`, delete siblings, or emit `auth:session-replaced`, and same-device logins purge that device's stale rows; null-device legacy sessions never block. Per-account Redis lease `student-login:<userId>` (15s TTL, bounded retries → 409, fail-open when Redis is down) serializes the gate + session-create pair. Cooldown is device-aware (`cooldownDeviceId` exempt) and carries `remainingMinutes` + `remainingSeconds`. `POST /auth/logout` accepts `{ deviceId?, armDeviceCooldown? }`; students arm only with a non-empty device id and `armDeviceCooldown !== false` (sign-out runs first, client IP audited). Self-service unregister stamps the exempt device; Emergency Device Release clears binding/cooldown/exemption (always revokes sessions) and returns `hadBinding`/`hadCooldown`.
  - **Web**: `loginStudent`/`logout` send the `web-…` installation id; programmatic terminations pass `armDeviceCooldown: false`; `ApiHttpError` parses the new fields; new `StudentLoginDeviceGate` renders a ticking cooldown (trusted `/health` offset) and the active-session explainer; teacher student detail shows bound/exempt/cooldown chips and release-result copy.
  - **E2E**: `installSessionCleanup()` added to every spec (module-level `afterEach` only attaches to the first spec per worker); new `e2e/device-integrity.spec.ts` journey (A active → B rejected → A logout → B countdown → A instant → faculty release → B instant); the second-device auth journey now asserts rejection while the first stays signed in.
  - **Verification**: shared **202 / 18 files**, backend **1034 / 82 suites** (+ real-DB integration e2e **7** passing with all **26** migrations), web **455 / 66 files**, Android untouched/byte-identical to HEAD (**661 / 36 suites** still pass; typecheck clean), `pnpm build` 3/3. Playwright not run locally (no Docker stack) — validation was list-level only.
  - **Feature Parity Gate justification**: the UX was explicitly requested web-only ("don't touch the mobile for now"); the security gates are backend-first and apply to both clients. Android shows only the generic `active_session_elsewhere` error, has no countdown/explainer, and sends no device id on logout (so it never arms a cooldown) — LI4 parity follow-up.

### Done (cont.)
- **Flutter Mobile Port (`plan/flutter-mobile-port-plan.md`, A1–A3 / B1–B5 / C1 / VER)**:
  - **Coexistence:** new sibling package `polycheck_mobile/` (Flutter 3.44.2 / Dart 3.12.2, app id `app.polycheck.mobile`) shipping beside the RN app (`edu.pup.polycheck`). `android/` is untouched as the read-only reference/shippable client — `git status --porcelain -- android` is empty; `backend/`, `frontend/`, and `shared/` were not modified.
  - **Delivered:** foundation + contracts (freezed models mirroring `shared/src/types`, Haversine/token/PIN/section-label/slot/campus-courses parity, TrustedClock, drift schema, go_router guard ladder); student flows (dashboard/schedule/history, 3D ID card + hologram, scanner with camera/upload/manual + geofence/mock/accuracy + meeting PIN + offline queue, disputes/excuses/enrollment, officer session creation); faculty flows (subjects/sections, course-aware headings, slot-aware bulk wizard, dual-checkpoint cockpit with locally Ed25519-signed `QrImageView` + fullscreen + PIN + realtime + manual overrides, student detail governance, disputes timeline, excuses, at-risk + CHED referrals, reports/exports, schedule, attendance); admin/designation console (dashboard, users + bulk import, 4-tab settings + maintenance/AI key, audit + ledger verify, live server status, system-reports triage, global search); shared surfaces (profile, assistant streaming, notifications, privacy, outage simulator); sync engine with receipt polling, first-arrival-wins duplicates, exponential backoff and retained terminal evidence; release config (R8, splash/icons, permissions, signing fallback, `RELEASE.md`).
  - **Verification:** `flutter pub get` OK; `dart format lib test` 300 files / **0 changed**; `flutter analyze` **0 issues**; `flutter test` **476/476** (64 test files); `flutter build apk --debug` OK (200,649,186 B). Existing `build/app/outputs/bundle/release/app-release.aab` **81,103,989 B / 77.35 MiB** is current but **debug-signed** (`CN=Android Debug`) because `android/key.properties` is absent — must not be uploaded. `cmdline-tools` missing makes `flutter build appbundle` exit 1 after writing the valid AAB. No keystores/secrets committed; `build/` + `.dart_tool/` ignored.
  - **Deferrals/gaps:** kiosk web-only; PWA `/offline` represented by the native offline engine; no FCM push; no OS background sync; assistant current-thread id not persisted across launches (threads remain browsable); PIN-protected offline scans do not survive cold start (process-memory PIN vault → terminal `pin_required`, evidence retained); teacher cockpit activation/end/manual overrides require network (no activation queue); scan-time signature verification is server-side; global search is super-admin-only (web also allows teachers); assistant entry icons are shown regardless of policy (screen + backend enforce). iOS deferred.

### Done (cont.)
- **Course scope (`plan/course-scope-plan.md`, executed 2026-11-25)**: PUP Santa Maria has no departments, so head/registrar scope moved to **courses** behind `COURSE_SCOPE_MODE=legacy|course` (default `legacy`; flip + restart, rollback is the same switch). Eight-program catalog (`shared/src/constants/campus-courses.ts`, mirrored in Dart with a parity test) with `normalizeCourse` aliases; `User.managedCourses`/`managesAllCourses` (migration `20261125120000_course_scope`, idempotent backfill); `backend/src/common/course-scope.ts` is the single scope module (legacy fragments byte-identical); heads are pinned by `section.course` (all-courses head = Head of Academic Programs), registrars campus-wide or pinned to students of managed courses; designee scope writes are super-admin-only, catalog-validated and audited; programs normalize to catalog codes and student `department` defaults to the course code; `/auth/me` reports `courseScopeMode`. Web: course-scope editor in the user dialog, Reports course filter, registrar console no longer department-pinned, "Course Head" labels. Flutter: additive model fields, sheet editor, report filter. **Owner steps before the flip: registrar sign-off on the eight programs, assign each head's courses, give course-less legacy sections a course.**
- **Account activation + master-list import (`plan/master-list-import-and-activation-plan.md`, executed 2026-11-25)**: email activation is **off by default** (`MAIL_DRIVER=disabled`, setting `activation_email_enabled=false`). `User.activationPending`, `AccountActivationToken` (sha256 only, single use, student-number second factor, revoked after 5 misses), `AccountMail` outbox (migration `20261125130000_account_activation`); public `POST /activation/validate|complete|request-link`; `mail` module (Resend via plain `fetch` with idempotency keys, `log` for dev only and rejected in production, `disabled`), outbox worker on its own BullMQ queue (concurrency 1, rate-limited) with a 5-minute sweeper and a UTC daily cap (default 100 = Resend free plan); student import `deliveryMode` (omitted = unchanged), bound into the row checksum; admin resend (one/all pending) and an *Awaiting activation* filter; a password reset ends a pending activation. Signed Resend webhook for delivered/bounced receipts (`RESEND_WEBHOOK_SECRET`, inert until set). Web: public `/activate` page (fragment token, `no-referrer`, retry-safe), Invited chips, import delivery choice, settings; imports accept `.xlsx` (sheet picker, title-line skipping) and text-based PDFs (browser-side, pdf.js); column mappings are remembered per layout locally and shared across admins (`ImportMappingProfile`, headers only); section creation can continue into the roster import. **Owner steps: verify `polycheck.live` at Resend, paste `RESEND_API_KEY`/`MAIL_FROM` into `.env`, enable the setting.**
- **Verification (2026-11-25)**: shared 232, backend 1,351 / 97 suites, web 669 / 89 files, ingest 124 (real Postgres), Flutter 863; live container runs (course legacy-vs-course smoke, activation 33/33, webhook 7/7); browser E2E on Chromium/Firefox/WebKit for activation, Excel and PDF import.

### Done (cont.)
- **Institution branding replaces the hardcoded PUP identity (2026-11-26)**: Polycheck is the product name and never changes; the institution is runtime data. New shared contract `shared/src/types/branding.ts` (`InstitutionBranding`, `resolveBranding`, `deriveShortName`, `brandingMonogram`); public `GET /api/branding`, super-admin `PUT/DELETE /api/branding/logo` (institution scope only, 256 KB PNG/JPEG/WebP validated by magic bytes, stored as a data URL under `institution_logo`, never returned by `GET /settings`); settings `institution_name` (existing), `institution_short_name` (derived from the name when unset, so an existing deployment's PDF seal keeps its initials) and `institution_campus`. Web: `BrandingProvider`/`BrandLogo` (server-rendered first paint via `INTERNAL_API_URL`, local offline copy, refresh on `polycheck-branding-changed`), logo upload card + the two new fields in Institution Settings. Flutter: `core/branding/branding.dart` (`BrandingScope.of(context)` for leaf widgets, secure-storage cache, monogram medallions). Generated documents take the seal monogram, campus line and handbook name from the settings. **Kept by design:** the 2024-00001-MN-0 student-number format, the eight-program course catalog, the Santa Maria campus map and default geofence, the maroon/gold palette, and the CHED CMO No. 40 / RA 10173 / handbook citations.
  - **Renames:** `pup-courses`→`campus-courses`, `pup-campus`→`campus-map`, `pupColors`→`brandColors`, `pup-logo.png`→`brand-mark.png`, Tailwind `pup-black/white`→`brand-black/white`, Dart `PupTheme/PupColors/PupTokens`→`BrandTheme/BrandColors/BrandTokens`, `pup_courses.dart`→`campus_courses.dart`, Flutter build flags `PUP_API_BASE_URL/PUP_WS_BASE_URL/PUP_APP_VERSION`→`API_BASE_URL/WS_BASE_URL/APP_VERSION`, Android application id `edu.pup.polycheck.mobile`→`app.polycheck.mobile` (existing installs are a different app; reinstall), temporary-password prefix `PUP-`→`PCK-`, hologram watermark `PUP-ID-VERIFIED`→`POLYCHECK-ID-VERIFIED`, demo emails `@pup.edu.ph`→`@example.edu.ph` (students `@student.example.edu.ph`; **re-seed or reset the volume**), demo institution seeded as "Example Polytechnic of the Province" (create-only). The neutral mark is generated by `scripts/generate-brand-assets.py`.
  - **Intentionally unchanged:** the legacy React Native `android/` app, applied migrations (`20261125120000_course_scope` still names the old seed emails), `plan/`/`documentation/` history, and import header synonyms (`PUP Student Number` etc.) that match real registrar spreadsheets.
  - **Parity justification:** logo upload is web-only (super-admin console); Flutter reads name/short name/campus and shows the monogram medallion, not the uploaded image.
- **Blank production start + runbook (2026-11-26)**: `docker-compose.coolify.yml` no longer carries the demo `seed` service; the profile-gated `bootstrap-admin` service (or `node dist-seed/prisma/bootstrap-admin.js` in the backend container) creates exactly one institution super administrator from `BOOTSTRAP_ADMIN_EMAIL` / `BOOTSTRAP_ADMIN_PASSWORD` / `BOOTSTRAP_ADMIN_NAME` (`backend/prisma/bootstrap-admin.ts`: idempotent by email, never modifies an existing user, policy-checked password, `mustChangePassword`). Verified against a scratch database with the production image: weak password refused, repeat run a no-op, the DB holds 1 user / 1 credential row / 0 subjects, sections, sessions, attendance and enrollments, the admin logs in, every protected route returns `403 password_change_required` until rotation, and a fresh system reads "Your Institution". All existing Coolify variables and defaults are unchanged. `deployment/COOLIFY_VERCEL_RUNBOOK.md` documents redeploying, starting blank (volume deletion is deliberate and irreversible), the same-site cookie requirement (`SameSite=Strict`: web and API must share a registrable domain), the APK release path and the domain-change checklist (the API host is compiled into the APK). **Target hosts (decided 2026-11-26):** `polycheck.live` landing/install page, `app.polycheck.live` web dashboard, `api.polycheck.live` API. Code defaults (Coolify compose `BETTER_AUTH_URL`/`CORS_ORIGINS`/`FRONTEND_URL`/`API_DOMAIN`, Flutter `API_BASE_URL`, landing `WEB_APP_URL` + a separate `SITE_URL`) now point there; values set in the Coolify/Vercel UIs override defaults and must be edited there. The published APK 1.1.0 still targets the previous API host until a build against `api.polycheck.live` is published (do it only after DNS and the Coolify domain are live).

### Done (cont.)
- **Forgot password by email (2026-11-26)**: a student who bound a contact email on their profile (`User.contactEmail`, set via `PATCH /users/me/contacts`) can reset their own password. Public `POST /password-reset/request` (student number only), `/password-reset/validate`, `/password-reset/complete` (`backend/src/password-reset/`, new `PasswordResetToken` table, migration `20261126120000_password_reset`). The request answers `{ ok, delivery: 'email' | 'unavailable' }`: `unavailable` covers an unknown number, nothing bound, an inactive or not-yet-activated account, and mail not configured, so the endpoint never confirms a student number exists (it does reveal whether a *known* number has a bound email, by product request). The link goes only to the bound address through the existing `AccountMail` outbox (new `password_reset` kind, shared daily cap, sweeper, bounce receipts), is single use, stored as sha256, valid 60 minutes (`PASSWORD_RESET_TTL_MINUTES`), and opens `/reset-password#token=...` on the web app. Completing it sets the password on `User` and the credential row, bumps `authVersion`, deletes every session, emits `auth.session-replaced`, writes `account.password_reset_*` audits and notifies the student; device binding and cooldown are untouched. Per-IP, per-account (5 min cooldown, 5/day) and per-token limits live in the service. Web: `/forgot-password`, `/reset-password`, "Forgot password?" on the student login. Flutter: `/forgot-password` screen only requests the email (the reset itself is web-only by design). **Students with no bound email use the teacher temporary-password reset (GOV), unchanged.** Known gap: the bound email is not verified at bind time, so a mistyped address would receive the link; verifying contact emails is the recommended follow-up. Needs `MAIL_DRIVER=resend` + `RESEND_API_KEY` + `MAIL_FROM`.

- **Pilot feedback wave (2026-11-27)**:
  - **Naming and logo:** user-facing text says **PolyCheck** (identifiers, package ids, URLs, the `X-Polycheck-Device-Id` header and the `POLYCHECK` watermark are unchanged). Every logo raster comes from `scripts/brand/polycheck-logo-source.png` (360px source; replace with a larger export when available) via `python scripts/generate-brand-assets.py` then `dart run flutter_launcher_icons`. The product logo is the web default `BrandLogo` and the Flutter `ProductLogo` (portal, login, maintenance); an uploaded institution logo still replaces it on web, and ID cards keep the institution monogram.
  - **`SessionApi.me()` parsed its reply twice** and threw on every call since the first Flutter commit: forced password change "failed" although saved, reopening the app while online signed the student out, and privacy consent errored. Every test had replaced `me()` with a fake; `test/core/session_api_profile_test.dart` now runs the real method.
  - **Saved contacts** were stored server-side but neither client kept them: Flutter now merges them into the session (`mergeProfile`) and refreshes the profile on open; web `updateContacts` merges the partial reply so consent fields survive.
  - **Registrar list layouts:** `prepareImportTable` (`shared/src/utils/import/prepare.ts`, mirrored in Dart `core/utils/import_table.dart`) runs before column matching: it splits a student number that shares the name cell, joins Last/First/Middle columns as "Last, First Middle", and reads program and year from a section code such as `BSIT-SM 4-1`. The PDF reader no longer puts spaces between touching text runs and emails drop whitespace. When a student list has no program or year column the web dialog asks for them once per file (the app's paste import does not). APK releases are built and uploaded by hand; the Actions workflow is manual-only.
  - **React Native removed:** root `android/`, its CI jobs, Maestro job, verification scripts and workspace entry are deleted. `polycheck_mobile/android/` is Flutter's own Android project.
  - **Phone layout:** the session cockpit was unusable on phones (menu bar laid out beside the page, content 0px wide); `e2e/responsive.spec.ts` now covers 320px, popups, the account-recovery pages and fails when page content is squeezed.
  - **Students have no department field.** Create/edit use a program dropdown (the campus catalog); `User.department` mirrors the program (follows changes in course mode, or in legacy mode when it was already a copy). Import mapping no longer reads a department column. In `COURSE_SCOPE_MODE=legacy`, department-pinned registrars/heads will not see newly created students, so use `course` mode.
  - **Imports:** a class list row may identify a student by **school email** (`User.email` only, never `contactEmail`) when it has no student number; email-only rows never provision accounts. One column fills one field, the missing required column is named, unfamiliar headings are recognised by content, and the web dialog explains each step with a blank CSV template. The activation-link option is always shown to account admins (disabled with the reason until `activation_email_enabled` and a mail provider are set).

- **Section officers made to work on web and app (2026-11-27):**
  - **President:** `POST /session-permissions` accepts `durationHours` (1-168, default 24; web and app offer 8h / 24h / custom). Creating a session consumes the permission in the same transaction (one session per grant); removing the role deactivates it. Bulk creation, activation and ending stay teacher-only, so **a president cannot start the QR** (tokens are signed with the professor's device key).
  - **QAC:** new pages `/student/qac` (web) and `/student/qac` (app, "Photos" tab), shown only to QAC officers, backed by `GET /proofs/qac/mine`. The upload window is `isProofWindowOpen` (`shared/src/utils/proof-window.ts`, mirrored in Dart): QR live **or** the scheduled class time plus 15 minutes (previously only while the QR was live). At most 4 photos per officer per session, enforced inside a section-locked transaction. A president permission no longer allows photo upload.
  - **Compression:** both clients re-encode before upload (web canvas, app `image` package), apply camera rotation and drop EXIF (including location); the server cap for class photos is 1.5 MB. A 788 KB+ test image stored at 193 KB or less.
  - **Why it looked broken:** web showed a camera icon instead of the photo, the app teacher had no photo view, and the app student view only rendered `data:` URLs while the server returns an endpoint path. Web and app now show the real images (teacher can delete).
  - **Super admin sign-out (app):** header button plus a sign-out card on the admin dashboard.
  - Browser journey: `e2e/officers.spec.ts`. Released in APK 1.1.7.

- **President runs their own sessions (2026-11-27):** supersedes the "one session per grant / president cannot start the QR" notes above.
  - **Quota:** `SessionPermission.sessionLimit`/`sessionsUsed` (professor chooses 1-20; a new grant restarts the count). `revokedAt` records a revoke apart from expiry: the time limit covers **creating and starting**; a session already started can still be ended after it, but not after a revoke, role removal or enrollment removal. The Create Session button is greyed out when none are left.
  - **Signing:** the professor's flow is unchanged (own device key, offline activation included; `POST /sessions/:id/activate` and `/end` stay teacher-only). For a president start the **server** signs the same token format with a key derived from `BETTER_AUTH_SECRET` + session id (`sessions/president-signer.ts`); no private key is stored or sent anywhere. `Session.hostStudentId`/`hostPublicKey` are set at creation, `hostStartedAt` only by a president start. Verification uses the session key **only when `hostStartedAt` is set** (`attendance/session-signing-key.ts`, used by the scan validator and forensics, mirrored in the ingest writer); otherwise the professor's key exactly as before. Changing `BETTER_AUTH_SECRET` does not break stored public keys.
  - **Routes:** `GET /sessions/:id/host`, `POST .../host/start`, `POST .../host/end` (student only; host + president + enrolled + not revoked on every call). The live list is names, status and check-in time only; no editing.
  - **President attendance:** marked present at start only if their location passes the scan rules (inside the class area, accurate, fresh, not mocked or rooted), appended to the ledger in the activation transaction (lock order: session ledger, then student-section). Starting never requires location.
  - **Offline:** sessions carry `hostPublicKey` ahead of time and both clients accept either key when queueing. **APK 1.1.6 does not know `hostPublicKey`:** its offline scan of a president's QR works only if the phone refreshed the session after the president started it; online scanning works.
  - Needs migration `20261127120000_president_hosted_sessions` before the new server or ingest images serve traffic.

- **Sign-up removed (2026-11-30, owner request):** the temporary sign-up (added 2026-11-27) is gone from the
  server (`registrations/` module, its public CORS exception, `REGISTRATION_ORIGINS`, `registration_enabled`), the
  web login pages, the admin review page and the landing page. Accounts come from the administrator or import.
  At the owner's choice, migration `20261130150000_remove_sign_up` drops the `RegistrationRequest` table and
  deletes the saved requests; approved accounts stay. Do not add sign-up back.

- **AI consent, daily limits, courses in AI and exports (2026-11-28):**
  - **Consent first.** `POST /ai/chat` answers `403 ai_terms_required` until the account accepts the current `AI_TERMS_VERSION` (`POST /ai/terms/accept`; `User.aiTermsVersion/aiTermsAcceptedAt`, migration `20261128090000_ai_terms_consent`, audit `ai.terms.accepted`). Web and Flutter show the same text before the first message. The text lives in `shared/src/constants/ai-terms.ts`, mirrored in `core/utils/ai_terms.dart` (parity test). **It states what the code does** (what each role's tools send, 7-day chats, activity log without message text, the provider's own retention): change the version whenever that changes. Do not add a "we keep nothing" claim: chats are kept 7 days and the provider's retention is outside our control.
  - **Chat list holds no message text.** `ai:user-threads:<id>` stores ids and dates only; titles are read from each chat, so they expire with it.
  - **Daily limits per role**: settings `ai_daily_limit_student` (default 10), `ai_daily_limit_teacher` (20), `ai_daily_limit_super_admin` (`AI_MAX_MESSAGES_PER_DAY`, else 100), 0–1000, 0 hides the assistant for that role. Days are campus time (Asia/Manila). Refused tries are not counted and a message with no reply is given back. `GET /ai/capabilities` returns `terms`, `usage` and the provider host; clients treat their absence as an older server.
  - **Courses**: the AI has `list_courses` (the same eight choices as the student form), finds sections and students by course, and no longer searches or reports departments. Master lists and session attendance files have a **Course** column with catalog codes; the class record says **Subject** (was "Course") and shows the section's course instead of "College / Department".
  - The Coolify compose file passes no `AI_*` variables: configure the provider in Institution Settings. Command Code's base URL is `https://api.commandcode.ai/provider/v1` (OpenAI format; its Claude models are Messages-only and will not work).
  - **APK 1.1.7 cannot show the consent screen**: with the new server its assistant refuses until that account accepts on the website.
- **Pilot UI fixes (2026-11-28):** the Flutter header reserved more height than its toolbar (empty strip under every subtitle); faculty stat cards are two per row and all open something (Sections and Students open a section list; web cards are links); the app's administrator dashboard has a light/dark switch and no back arrow. The admin "core service is unavailable" card was a bug: `DashboardService` imported `RedisService` and `AuditLogsService` as types only, so Redis always showed down and recent activity was always empty. **Never `import type` an injected Nest class.**

- **Subject archive and 90-day evidence erasure (2026-11-28):**
  - `POST /subjects/:id/archive | restore | delete-permanently {confirmCode}`, `GET /subjects/:id/lifecycle`, `GET /subjects?archived=true`. Creator only, refused while another teacher has a section in the subject or a class is running. `Subject.archivedAt/archivedById/evidencePurgedAt`, migration `20261128150000_subject_archive`. Subject codes are unique **among active subjects only** (partial index Prisma cannot express).
  - Archived subjects are hidden from lists, dashboards, queues, standing, at-risk, AI tools and QAC pages (`IN_ACTIVE_SUBJECT`), and read-only: put `@BlocksArchivedSubject(target, 'params.id' | 'body.x')` on **every new write route** under a subject. Offline check-ins taken before archiving may still sync.
  - Nightly (4 AM) `SubjectLifecycleService.purgeDueEvidence` erases, 90 days after archiving: class photos, excuse photos, record coordinates and scan attempts. **Attendance results are kept; never rewrite `timestamp`** (ledger preimage). 90 days is `ARCHIVE_EVIDENCE_RETENTION_DAYS`; the published Privacy Policy (landing repo, v1.4) states it, so change both together.
  - **Delete permanently** removes everything including attendance records. It writes a `ledger.records_removed` audit row so ledger verification accounts for rows an anchor had counted; without it verification reports tampering.
- **Pilot bug wave (2026-11-28):**
  - **Starting a class creates a `pending` row for every student.** The row proves nothing: use `hasCheckedIn` (`shared/src/utils/check-in.ts`, mirrored in `student_scan_service.dart`). The old "any cached row" test rejected first scans with "already saved on this device". The app now applies it only offline.
  - The server sends the QR token to the instructor only; for students a missing token does not mean the class has not started.
  - Import "Check rows" sends no Idempotency-Key; "Import now" derives it from the request content (`importIdempotencyKey`).
  - `PATCH /sessions/:id` reschedules a class that has not started (labelled Rescheduled). Class windows are 15 minutes to 12 hours (`sessionTimeIssue`, server and both apps).
  - `GET /docs/proof-photos?sessionId|sectionId|subjectId&from&to` compiles time-stamped class photos (professor, admin, section QAC); `GET /docs/subject-attendance/:id` exports every record.
  - Manual status changes always confirm (`StatusChangeDialog` / `showStatusChangeDialog`); disputed and excused rows go through their queues on both clients. Destructive one-click actions confirm. Number fields reject non-digits and show the reason under the field; form problems sit directly above the submit button (`FormProblems` in Flutter).
  - The assistant is told to answer without tables, and both clients turn any table into a list (`flattenMarkdownTables`). Lists use the shared `ListControls`/`ListPager` (Flutter) and `SearchAndSort` (web).

- **Attendance import (2026-11-28, `plan/attendance-import-plan.md`):** a professor imports their own sheet (Excel, CSV, text PDF, scanned PDF or photos) into their own section, for students who could not scan.
  - **The server does everything** (`backend/src/attendance-import/`): reading, column and date guesses, matching, conflicts, saving. Web (`/faculty/sections/[id]/import-attendance`) and Flutter only show results and send choices; do not copy matching rules into a client. Contract: `shared/src/types/attendance-import.ts`.
  - **Nothing uploaded is stored.** Excel and PDF are parsed in a worker thread (`readers/file-reader.worker.mjs`, shipped by the `nest-cli.json` asset rule) with memory and time limits.
  - **AI only reads scans and photos**, off by default (`ai_sheet_reading_enabled` + `ai_vision_model`; a separate `ai_vision_base_url` needs its own sealed `ai_vision_api_key`, never the chat key). Two readings; differences become `?`, which blocks saving; every AI page needs a "compared" tick. Crop and cover happen **on the device** before sending. The model gets the picture only: no tools, no class list. The notice (`AI_SHEET_NOTICE_*`, mirrored in `attendance_import_notice.dart`, parity test) is separate from the assistant terms; clients send the version of the text they show.
  - **Recording rules:** blanks skipped; `/ X 1 0` have no default meaning; name-only matches and a number beside a different name need confirmation; existing marks are kept unless chosen; `disputed`/`excused`/pending-excuse records are never changed; running and future classes are blocked; missing past classes are created ended with no QR or location. Imported rows have `importId`, no coordinates, `timestamp` = class start, and show "Imported by teacher". Save recomputes the preview under the ledger locks and refuses if the checksum differs.
  - **Undo** keeps anything changed since. Removing chained rows writes `ledger.records_removed` **with `removedHashes`**; verification accepts a broken link only to a hash such a record names.
  - `@ReadOnlyRequest()` keeps analyze/preview out of the activity log. Never put it on a route that writes.
  - Manual marking no longer copies the classroom's coordinates onto new records.
  - **Android Back (fixed 2026-11-30):** with predictive Back on, closing any pop-up on a faculty detail screen made the next Back leave the app. `android:enableOnBackInvokedCallback="false"` is set in `AndroidManifest.xml`; keep it unless the nested-navigator case is retested on a device.
  - Real model accuracy is **unmeasured**: run `backend/scripts/sheet-reading-accuracy.mjs` with the chosen model before teachers rely on it. Owner steps before turning AI reading on: DPO/adviser approval and publishing Privacy Policy v1.5 (landing repo).

- **Monitoring forms (2026-11-30, `plan/monitoring-form-plan.md`):** the campus's two paper forms, generated from records.
  - **Class Monitoring Form** (one per class held): the class list with **Time of Attendance** where signatures were. **A time is printed only when the student's own check-in produced it** (`monitoring-form/logic/attendance-entry.ts`). Typed, imported and seeded rows also carry timestamps that are not check-ins; never print one. Absent never shows a time.
  - **Faculty Attendance Monitoring Form** (per section and month, 13 x 8.5 in): one row per class held, the evidence cell is the class's own sheet drawn small, with a switch to attach the full sheets. It is separate from the 7-day, 30-day and semester reports. Plain text header from Institution Settings; no logos or footer art (owner's choice).
  - Typed fields: `Session.onlinePlatform/meetingLink/activities/teachingStrategy`, section default platform and link (used by online classes only), `User.printedName`, settings `form_academic_head_name` and `form_campus_director_name`. Migration `20261130120000_monitoring_forms`. Session replies strip the four class fields.
  - Professors edit their own; super admins download only. Web `/faculty/sections/[id]/monitoring-form`; Flutter `monitoring_form_screen.dart`. Photos are only those taken during class (the proof window is unchanged).
- **Catalog and room fixes (2026-11-30):** "Use anyway" on a busy room always failed with a 500 (`allowRoomOverlap` was saved as a column; mocked tests could not see it, so check saved keys against `Prisma.SessionScalarFieldEnum`). Subject codes are now unique ignoring capitals and extra spaces; editing has the same limits as creating; a teacher cannot edit a subject other professors teach (`409 subject_shared`). Renaming a subject or room updates classes not yet started (`common/catalog.ts`). A room's name, building and capacity can be erased on both clients.

- **Room reservations, online meetings, subject picker (2026-11-30, `plan/room-reservations-meetings-subjects-plan.md`):**
  Reservations were **removed on 2026-12-02**; see "Rooms are monitored, not reserved" below. The notes on
  reserving, releasing and `PATCH /sessions/:id/room-reservation` are history. What still holds: availability is
  never decided from `endedAt` or `isActive`, and every booking write locks the room first.
  - **A reservation holds its time even after attendance closes** (`Session.roomReserved` without `roomReleasedAt`); the old `endedAt: null` filter made a room look free mid-class. Rules live in `backend/src/rooms/room-bookings.ts`; status is `occupied | reserved | available | inactive`. **Never decide room availability from `endedAt` or `isActive`.**
  - Every booking write checks inside a transaction that first locks the room (`RoomsService.assertAvailable` / `assertAllAvailable`). A new route that books a room must do the same.
  - **No override.** `allowRoomOverlap` is accepted and ignored (APK 1.1.9 sends it). This replaces the "Use anyway" notes above. Release: `PATCH /sessions/:id/room-reservation`; an institution admin can only cancel.
  - Meeting link/platform: set at creation or in Class details at any time; replies carry them **only for online classes**. Face to face prints N/A; `heldOnline` relabels an unscanned face-to-face record. The section "usual meeting" fields were removed from both clients.
  - **Professor-created subjects wait for approval** (`Subject.approvedAt`); only the creator sees or uses them until `POST /subjects/:id/approve`. Use `subjectsUsableBy` for any teacher-facing subject query. This replaces "never blocked" above. Existing subjects were backfilled as approved.
  - Migration `20261130180000_room_reservations_subject_approval` must run before the new server serves traffic.

- **Re-evaluation changes: monitoring first, office-managed schedules, filters and UI (2026-12-01,
  `plan/admin-schedule-flow-plan.md`):** built on branch `feat/monitoring-reevaluation`.
  - **Class schedules:** the institution administrator uploads one professor's template
    (`/faculty/class-schedules`, website only; `scripts/make-class-schedule-template.py`). The server previews,
    then saves exactly what was previewed, one term at a time under an advisory lock. Setting
    `admin_managed_schedules` (default **off**) makes professors read-only on website and app, enforced by the
    server (`403 schedules_managed_by_admin`). This replaces the older "super admins must not create sections"
    rules for this one console. Migration `20261201090000_admin_managed_schedules` lets two courses share a
    section name.
  - **Homes show monitoring first.** The admin home (`AdminOverview.monitoring`, new and optional) shows running
    classes, today's attendance, rooms and waiting requests. It replaces the earlier "no classroom feeds for
    admins" rule; admins still change nothing in a class. Professor: today's classes, waiting requests,
    students to check on. Student: scan, today, standing.
  - **Lists:** one filter pattern (status tabs, search, up to three filters, More filters, removable chips).
    Capped lists are filtered by the server through new `/page` endpoints (`/attendance/at-risk/page`,
    `/disputes/page`, `/attendance/excuses/page`, `/sections/terms`); the old array endpoints stay for
    installed apps. Terms come from the free-text `Section.semester` through `parseTerm` (shared
    `utils/term.ts`, Dart `core/utils/term.dart`) and the `current_term` setting. Review queues start on all
    terms. Shared parts: web `components/list/`, app `core/widgets/paged_list.dart`.
  - **Wording and display:** one date format (`utils/display-format.ts`, Dart mirror); activity is described in
    plain words (`utils/audit-activity.ts`; the Dart copy is generated from it) with the raw action under
    Details; "Professor", "Attendance Reports", "Issue Reports", "Sign out". DM Sans and Lora now actually load.
  - **Faults fixed:** At-Risk stopped at 50 rows; dispute history times were 8 hours behind; "This semester"
    asked for 120 days against the server's 90-day limit and silently failed; Reject now names the status it
    restores; Issue Reports' "Load more" replaced the list instead of adding to it.
  - Section uniqueness now includes the course, plus a partial index (not expressible in Prisma, keep it) for
    sections without one. Upgrade tested on a database holding classes: applies, reruns harmlessly, loses no
    rows, still refuses duplicates. This supersedes "upgrade of a database that already holds data ... not
    tested" below, for the schema change only (not tested with a copy of the live data).
  - **Rule: a screen with a term filter sends no hidden date range.** `getAttendanceReport` and
    `exportAttendanceCsv` add the 30-day default only when no `term` is given, and the server covers 366 days
    when one is (including `all`). With the old default, "All dates" showed an empty term.
  - **Current term:** unset, lists open on the newest term that has classes. Set **Current term** before
    uploading next term's schedules, or every list moves to the new term at once.
  - **Verification (2026-12-01):** shared 297, backend 1,823 (1 skipped), web 843, Flutter 1,087. Local
    Docker: all migrations apply to an empty database; a schedule upload walk-through passed 13/13, including
    two simultaneous saves. Chromium E2E 142 passed, 7 skipped (email, assistant and excuse journeys; the
    excuse request and approval were checked by hand). Firefox, WebKit, a real phone and an upgrade of a
    database that already holds data were not tested. Screenshots (made-up data, new screens only):
    `documentation/screenshots/reevaluation-after/`.

- **UX refinement, deeper monitoring, no registrar (2026-12-01, `plan/ux-refinement-plan.md`):** branch
  `feat/ux-refinement`.
  - **Layout:** pages use the full width (`page-shell`), every page opens with the maroon masthead
    (`PageHeader`, in `components/list/ListParts.tsx`), figures use `SummaryStrip` (one `hero`), blocks use
    `components/layout/Panel`, downloads use `components/documents/DocumentCard` (say what the document is for).
    Square corners everywhere; round only for dots, spinners and map pins. App equivalents:
    `core/widgets/page_parts.dart`.
  - **Section page:** tabs Meetings / Students / Documents & reports / Officers (`?tab=`), Create Session in the
    header. The app puts Create Session first.
  - **Attendance Reports:** `GET /attendance/report/overview|classes|students` (+ `mode` filter on the report and
    export). The rate is the standing rule (present+late over present+late+absent+incomplete) everywhere.
    Sections with no class held are listed on purpose. The old `/attendance/report` stays for installed apps.
    The app gained an administrator screen at `/admin/reports`.
  - **Class Schedules:** month calendar (planned weekly classes overlaid with real meetings), week time grid,
    paged class table, overlap warnings. `GET /calendar/events?teacherId=` (administrators only).
  - **Audit Log:** `audit-logs/audit-rules.ts` is the one table for what is routine (hidden unless asked), which
    request entries are twins of a named entry (hidden when successful), and what is highlighted (`critical` =
    rule broken, `review` = changed by hand). **Add a new audit action there.** `audit-describe.ts` adds names
    and plain text at read time. Named entries without an outcome read as succeeded (they used to read
    "Incomplete"). New entries: `attendance.status.changed`, `session.geofence_off_campus` (class area over
    500 m from campus) and `session.geofence_wide` (radius over 150 m). The interceptor saves only
    allow-listed body fields and the refusal reason, never secrets.
  - **No registrar role.** Only administrators create and manage accounts. The `User.isUserRegistrar` column
    is kept but unused (no data dropped), and `UpdateUserDto` still accepts and ignores it for installed apps.
    This replaces every "registrar suite" note above. Importing the registrar office's spreadsheets stays.

- **Dependency security upgrades (2026-12-01):** `pnpm audit` went from 31 advisories (2 critical, 10 high) to
  none. Next 16.4.6, `pdfjs-dist` 6.5.438, Vitest 4.1.12, plus `pnpm-workspace.yaml` overrides for the
  transitive ones (`effect`, `handlebars`, `brace-expansion`, `js-yaml`, `minimatch`, `glob`, `esbuild`,
  `fast-uri`).
  - **`@napi-rs/canvas` in the server must be the same version `pdfjs-dist` resolves** (now 1.2.1). With two
    versions installed, drawing a PDF page fails and the reader can crash the process (segmentation fault).
    Check `pnpm why @napi-rs/canvas` shows one version after upgrading either package.
  - `pdfjs-dist` 6 has no `PDFDocumentProxy.destroy()`; close the loading task (`task.destroy()`).
  - PDF text and page drawing were checked on `node:22-alpine`, the server's base image.
  - **Verification of this branch (2026-12-01):** shared 295, backend 1,820 (1 skipped), ingest 103 (22 need a
    database and were skipped), web 851, Flutter 1,082; type checks, lint and builds clean. Chromium E2E 147
    passed, 7 skipped, against a throwaway local copy (database and cache in Docker, server and web run on
    the host). The server's Docker image was then built from this branch; PDF reading and
    `prisma validate` work inside it. Firefox, WebKit, a real phone and a copy of the live data were not
    tested. No database migration.

- **Lively design layer, website and app (2026-12-01):** the developer found the refined screens clean but
  lifeless. New screens and rows use these shared parts; do not hand-roll them. Website:
  `components/visual/visual.tsx` and `globals.css`. App: `core/widgets/lively.dart`, `now_card.dart`.
  - **Signature:** nested squares, like a QR code's corner marks (`FinderMark` / `.finder`). `PageHeader` and
    `CampusHeader` carry them; web headers also get the page's menu emblem from the address.
  - **Every row has an anchor:** `Monogram`/`NameMonogram` for people, `CodeTile` for subjects, `DateTile` for
    meetings, `TimeBlock`/time tile for today's classes, `RateMeter` (with the required rate marked, amber
    below it) or `SquareGauge` for rates, `LiveDot` for anything running, `EmptyState` for empty lists.
    Class meeting state on the website is `SessionStatusPill`.
  - **Right now:** professor and student homes open with `NowCard` (running class, else the next one).
    Students also get "Where I stand", one meter per subject from `GET /me/standing`.
  - **Movement:** web animation lives in `globals.css` inside `prefers-reduced-motion: no-preference` and in
    the base/components layers, and leaves no transform behind. In the app every movement except loading
    placeholders **ends by itself** (an endless one hangs `pumpAndSettle`) and respects reduced motion.
    `CountUp` is off in website tests.
  - `LoadingSpinner` and `CampusLoading` now draw the outline of the coming list; the compact size is still a
    spinner. Calendars show planned classes by subject code, never "No session".
  - No database or server change.

- **Steady page changes on the website (2026-12-01).** Rules for every signed-in page; breaking one brings
  back a white screen, a false "nothing here" or a menu that stops sticking.
  - **One menu.** `components/layout/AppShell.tsx` (in the faculty, student and profile layouts) keeps the
    sidebar on screen. Pages still render `<Sidebar>`; inside the shell it only passes on the back link.
  - **Never blank.** No `return null` or `fallback={null}` for a whole page: use `PageLoading`. Start the
    page's user with `signedInAs(rule)` (`lib/signed-in.ts`), using the same rule as the page's redirect.
    `SessionGuard` shows "Verifying your session" only for an account this tab has not confirmed yet.
  - **Loading is not empty.** Page data lives in `useRemembered` (`lib/remembered.ts`) or a named
    `usePagedList`. Until the third value is true, draw an outline: no empty message, zero or "unavailable".
    Set the value the page waits on **last**. `keepPrevious` holds rows while a filter loads. The store is
    memory only, per account, cleared at sign-out and after a `useRunMutation` success. Do not use it for
    the live class screen, tokens or unsaved form values.
  - **Sticky works only without a scroll box.** Do not put `overflow-y-auto` on a page's `<main>`; use
    `min-w-0`. Side columns use `useStickySide()` with a `sticky` class.
  - Ask for independent things together (`Promise.all`). The student standing comes from
    `loadMyStanding()`. `staleTimes` in `next.config.ts` reuses visited routes.
  - App: the student home waits for its first answers before it can say the day is clear.

- **Section documents (2026-12-01, website and app):**
  - **One attendance grid** (`docs/register-grid.ts`): one row per student, one column per class, online
    classes shaded; it splits only past about 37 classes. Never print one row per student per class again
    (a 45-student, 34-class term took 41 pages). Layouts and the default live in
    `shared/types/attendance-export.ts`.
  - **Class record** columns are weeks, class dates, or week and date; PDF, Word or CSV. Week 1 is the week of
    the first class and weeks stretch to the last marked class (limit 53). Do not drop classes outside 18 weeks.
  - **Class photos** are chosen class by class (`GET /docs/proof-photos/sessions`, `?sessionIds=`, limit 100).
    An online class's photos are its **proof of meeting**, printed with its platform and link.
  - **Who adds proof:** the professor on the class day or any time later (`canProfessorAddProof`), 4 at a
    time with no total; QAC officers only during class plus 15 minutes, 4 per class.
  - **Monthly form:** meeting links and platforms are typed on the class list and saved together;
    `GET /monitoring-form/sections/:id/csv?month=` is its spreadsheet. The campus PDF layout is unchanged.
  - Every spreadsheet goes through `common/utils/spreadsheet.ts` (BOM, formula-safe). Master list, class
    record and monthly list all offer CSV. No database migration.

- **Guided tour (2026-12-01, website and app; APK 1.5.0):** students and professors, not administrators.
  - It opens on the first visit to the home page, **once per account on each browser or phone**, after
    password change and privacy consent. Existing accounts see it too. Replay it from Profile.
  - Website: `components/onboarding/`, targets marked `data-tour`. App: `core/onboarding/`, targets wrapped
    in `AppTourTarget` or given `tourId`. A step's text and target live in each side's `tour-content`
    file. Raise `APP_TOUR_VERSION` / `appTourVersion` only to show the tour to everyone again.
  - **The tour locks the page, so Next must always be reachable.** The website places the card by its
    measured height; the app's buttons wrap. Both broke on small phones before release; keep the
    narrow-screen tests.
  - Browser tests skip it through `skipAppTour` in `e2e/helpers.ts` (called by `installSessionCleanup`
    and the sign-in helpers).

- **Offline GPS and scans from outside (2026-12-02, website, app, server and gateway):**
  - **Never reject an outside scan on the device only.** It is sent (or queued) so the server saves a denied
    attempt for the radar. It is not a check-in, must not block a later one from inside, and its queue row
    shows as delivered with no Retry. A late replay from outside never creates a disputed record.
  - **The app waits for a good position** (`features/student/data/scan_location.dart`): up to 75 s, taking
    the first fix within 50 m, and switching to the phone's own location service if Google's gives none in
    20 s. The scanner warms GPS up only when the phone knows of a face-to-face class that day.
  - **A fix may follow the scan by up to 90 s** (`MAX_LOCATION_LEAD_MS`, server and gateway;
    `maxLocationLead`, app). Keep the app's wait below it. **A server without this rejects slow offline
    scans as stale, so deploy the server before the app.**
  - `/attendance/scan` answers a refusal with `{ error }`, not a record.
  - The web radar keeps a student's outside pin after they check in. Mock GPS is still blocked on the
    device and does not reach the radar. The new GPS code has not run on a real phone or emulator.

- **Who may join a section, and no departments (2026-12-02, website, app and server):**
  - **One set of rules for every way in** (`sections/enrollment-eligibility.ts`; a student's own code, the
    professor adding them, a roster import). A section with a course refuses a student of another program
    (`409 student_program_mismatch`); the professor may add that student after confirming
    (`allowDifferentProgram: true`), and an import warns but adds. A subject can be taken **once a term**:
    another section of it in the same term refuses the student for everyone (`409 student_already_in_subject`).
    The same subject in an earlier term is allowed and shown as **Retake** on the roster (there are no grades, so
    a failed subject cannot be told from a passed one). A student or section with no program or course is not
    judged. **Any new way to create an `Enrollment` must call `assertEligibleForSection` inside its
    transaction.** Imports reuse existing issue codes (an installed app cannot read a new one).
  - **Not checked, because the data does not exist:** year level against a subject, a curriculum, section
    capacity.
  - **Departments are gone from every screen**; a professor or head needs none. `COURSE_SCOPE_MODE` now
    defaults to `course` (`legacy` is only a switch back). A head with no courses assigned sees only their own
    sections until an administrator picks courses. The `User.department` column stays (a student's mirrors the
    program) and an administrator already limited to one department keeps that limit; none can be created from
    the screens. **If Coolify sets `COURSE_SCOPE_MODE=legacy`, change or delete it.**

- **Rooms are monitored, not reserved; cancelling a class; stricter inputs (2026-12-02, website, app and server):**
  - **Rooms:** nothing holds a room. `GET /rooms/status` and the room pages show what is scheduled or running
    (the wire status `reserved` stays for installed apps and is labelled **Scheduled**: a class is listed now
    but has not started; `occupied`: it has started). A class saved in a room another section already has at
    that time is **asked first, never refused**: `RoomsService.assertAvailable` answers `409 room_conflict`
    with who is there, the screen shows "Use it anyway", and the repeat carries `allowRoomOverlap: true`. That
    confirmed case writes `session.room_overlap_acknowledged` (review level, after the class is saved,
    fail-open). A typed room name that matches a catalog room counts. `ROOM_CONFLICT_ENFORCEMENT=false` skips the
    question but still audits. `reserveRoom`, `roomReserved` and `roomReleasedAt` are accepted/kept for old apps
    and ignored. The endpoint `PATCH /sessions/:id/room-reservation`, the release and the admin cancel (and its
    notification) are gone. Installed apps that send no confirmation see the 409 message and must change the
    room or time until they update.
  - **Cancel a class:** `POST /sessions/:id/cancel { reason }` (teacher, the class's own professor; reason 5-300
    characters, required). Only a class that has not started (no attendance, scan, photo, QR or auto-end) can be
    cancelled; the delete re-checks that and writes the `session.cancelled` audit entry **in the same
    transaction**, so a class cannot disappear without it. The class is deleted (nothing else references it),
    enrolled students get a `session_cancelled` notification with the reason, and the super admin reads it in the
    Audit Log (review level, with subject, date, room and reason). Reschedule now writes `session.rescheduled`
    (from/to, same transaction) and notifies students (`session_rescheduled`). Website: **Cancel class** in the
    sessions list menu; app: a cancel icon beside Reschedule. New notification types must be added to the shared
    union, the web maps and `NotificationType` in Dart (a contract test counts them).
  - **Stricter inputs:** a section's weekly schedule must be real class times (15 minutes to 12 hours) with no
    two meetings overlapping on a day (`weeklyScheduleIssue`, shared TS and Dart, also checked by the server on
    create **and** update); a class cannot overlap another class of the same section on the same day (create,
    reschedule and bulk; `409 section_session_overlap`); a dispute can only be resolved while it is open
    (`409 dispute_not_open`) and an override must end as present, late or absent; `UpdateSectionDto` now has the
    same length and array limits as create; text a person types is trimmed before it is validated (`@Trim()` in
    `common/dto/trim.ts`, so spaces alone no longer pass a minimum length); names must contain a letter.
    **Any new text field should use `@Trim()` and a `@MaxLength`.**

- **Room swaps (2026-12-02, website, app and server):** professors sometimes exchange rooms, so two professors
  can swap the rooms of two classes held at overlapping times without double-booking either room.
  - **Flow:** a professor opens **Swap rooms** on an unstarted face-to-face class in a listed room
    (`GET /room-swaps/candidates?sessionId=` lists other professors' classes that day, in a different room, at an
    overlapping time, not already in a request), and asks (`POST /room-swaps`). Nothing changes. The other
    professor sees it in the **Room swaps** panel on the sessions page (website and app) and accepts, declines
    (`POST /room-swaps/:id/accept|decline`), or the asker withdraws (`/cancel`). Open requests lapse when the
    first class starts or after 72 hours, whichever is first (checked when read; there is no cron).
  - **Accept is one transaction:** it locks both rooms in a fixed order (`lockRoom`), claims the request, re-checks
    both classes (unstarted, still in the rooms they were asked in, rooms still active), refuses with
    `409 room_swap_conflict` if a swapped class would land on a third class in that room, moves both rooms, and
    writes `session.rooms_swapped` (review level, both professors, both classes, both rooms) in the same
    transaction. It cannot be accepted twice (`409 room_swap_closed`). Students of both sections and the
    professor who asked are notified (`room_swapped`, `room_swap_answered`); the other professor gets
    `room_swap_requested`. One open request per class (`409 room_swap_pending`).
  - **Table `RoomSwapRequest`** (migration `20261202120000_room_swap_requests`; cancelling a class deletes its
    requests). Status is a plain string (`pending|accepted|declined|cancelled|expired`).
  - Contract: shared `RoomSwapSide`/`RoomSwapRequest` + `ApiClient` methods; Dart `RoomSwapSide`/`RoomSwapRequest`
    + `RoomsApi`. Three new notification types (shared union, web maps, Dart enum; the contract test counts 21).
  - Not done: swapping with a class that has no catalog room, online classes, or a class that has started.

- **Plain words, code-entry switch, map dots, offline reliability, projector (2026-12-02, website, app, server and gateway):**
  - **Say it plainly.** Screens that students and professors read never say token, hash, signature, geofence,
    ledger or ED25519: they say class code, QR code, class area, check-in map. Raw reasons stay in the audit
    log's Details. Audit and forensics labels (`attendance-forensics.service.ts`) follow the same rule.
  - **Delete subject is gone** (server route, web and app). A subject can only be archived; archived subjects
    still erase their evidence after 90 days (that part is unchanged).
  - **Typing the class code is a professor switch** (`allowCodeEntry` in the signed QR, "Class QR settings"
    in the cockpit) **and** a school switch (`allow_code_entry`, default on, Institution Settings). Both must
    allow it for an in-person class; online classes always allow it. Server answers `code_entry_not_allowed`
    (professor off, including old QR codes made before the switch existed) or `code_entry_off` (school off);
    the gateway applies the same rule (`services/ingest/src/core/scan.ts`). Shared helper `codeEntryAllowed`.
    The decoded token always carries `allowCodeEntry` (false when absent).
  - **Map dots show only real check-ins.** Starting a class creates a `pending` row per student carrying the
    class centre, so plotting every record drew "ghost" students. Plot only `hasCheckedIn(record, online)`;
    the check-in map (`GeofenceRadarModal`, `CampusMap`) shows a count of students still waiting instead. Dot
    popups use `lib/map-copy.ts` (plain denial reasons, method, distance).
  - **Scanning offline for a class this device never prepared is saved, not refused** (website `submitScan`,
    app `student_scan_service.dart`): the row goes to the encrypted queue and the server decides on sync.
    A class that is known and fails the local checks is still refused on the device. The app also refreshes
    its cached classes quietly (at most every 8 minutes, `SyncLifecycleBinder`) so a class made after
    "Prepare for offline" is usually already there.
  - **Website location** (`frontend/src/lib/geolocation.ts`): asks for a rough fix and a precise one together,
    keeps watching up to 45 s, accepts at once at 50 m or better, accepts up to 500 m at the end, and explains
    the real cause (permission off, phone location off, no signal) instead of "cannot determine location".
  - **Website offline reload:** service worker `polycheck-v5` caches page documents (signed-in pages too, since
    the server renders nothing account-specific into them), keyed without the query string as a fallback, never
    caches redirects, API or Next data requests, and purges documents on sign-out (`CLEAR_API_CACHE`). A page never
    opened on this device falls back to `/offline`. Bump `VERSION` whenever this policy changes.
  - **Projector** (`/faculty/sessions/[id]/kiosk`): the QR fills the height of the screen
    (`min(100vh - 19rem, 88vw)`) with a time bar and large countdown; subject, room, check-in count and three
    plain steps sit beside it. `KioskQrRing` and `KioskCapacityRing` remain only for their math helpers.
  - Browser tests changed with the wording: radar counters read "Checked in" / "Not accepted"; the radar
    opens from "Open the live check-in map".

- **Offline check-ins that arrive after the class ended (2026-12-02, server, website and app settings):** the old
  rule sent every offline scan that reached the server after the class closed to disputes
  (`delayed_offline_sync`), so offline mode credited almost nobody. Now an **in-person** offline check-in that is
  otherwise valid (signature, class area, scan time inside the QR window, no fake-GPS flags) and was made **before
  the class closed** counts automatically as present or late when it reaches the server within
  `offline_sync_accept_hours` after the class ended (default 24, 0-168, Institution Settings > Sessions; 0 = always
  dispute). The record keeps the risk signals `delayed_offline_sync` + `delayed_offline_accepted`, and it replaces
  the "absent" the class close wrote (never a mark the professor set by hand: the write requires
  `manuallySet: false`). Online classes, scans dated after the class closed, and anything past the limit still go to
  disputes. Only the main server decides this: the gateway never handles offline replays (`offline: false`), so its
  mirror in `services/ingest/src/core/scan.ts` is unreachable and was left unchanged.
  - Pending rows (made when a class starts) cannot be disputed: the website and app no longer offer Report Issue on
    them (the server refused with "Pending attendance cannot be disputed").
  - Browser journeys must not leave a class running: an open class gives the seeded student a pending row that
    other journeys trip over. End what you start (see `e2e/map-and-code-entry.spec.ts`).

- **Fake GPS reported, online classes on a timer, meeting links to students, QR presets (2026-12-03, website, app,
  server and gateway; branch `feat/online-checkpoints-mock-audit`):**
  - **A fake-location (mock GPS) scan is sent, never stopped on the phone.** The app keeps `mocked: true` and submits
    (or queues it once per class when offline); the server checks mock first among the in-person location checks (API
    validator and gateway mirror), so it is never mislabelled "outside the area". It stays a **denied** attempt (no
    attendance credit), shows as a labelled red **FAKE GPS** pin with the student's name on the web check-in map, a
    tagged row in the app's denied-attempts log, writes `attendance.mock_location_detected` (critical: "Fake GPS (mock
    location) at check-in") to the audit log, and notifies the professor once per student per class
    (`mock_location_attempt`). The student sees "FAKE GPS DETECTED … reported to your instructor". Web browsers cannot
    detect mocking.
  - **Online classes: two QR codes on a timer.** Each checkpoint runs 1–60 minutes (was 60–300 seconds;
    `MAX_ONLINE_CHECKPOINT_VALIDITY_SECONDS = 3600` in the API, gateway, DTOs and shared zod), default 10 minutes, with
    an optional start-of-class grace (default none). **A student who scans only one of the two QR codes is now `absent`**
    (`notes: missed_checkout | missed_checkin`) and is notified like any absence; earlier rows keep `incomplete`. If the
    end-of-class QR was never opened, the start scan alone still counts (unchanged).
  - **Meeting links reach students.** An online class created (or bulk-created) with a link, or given one later in
    Class details, sends enrolled students an `online_class_link` notice (one notice for a recurring schedule) pointing
    at the class, where the existing Join class button opens the meeting. Helper: `notifyOnlineClassLink` in
    `backend/src/common/meeting.ts`.
  - **QR timing is picked, not typed.** Both clients use preset choices from `shared/src/constants/qr-timing.ts`
    (mirrored in `core/utils/qr_timing.dart`): face-to-face validity 1–15 min and grace None–60 min; online timer 1–60
    min and start grace None–30 min. Web `components/sessions/MinuteChoices.tsx` (radio group), app
    `core/widgets/minute_choices.dart`. Browser specs click `radiogroup "QR Validity" → radio "5 min"`.
  - Two new notification types (shared union, web maps, Dart enum and link map; the contract test now counts 23).

- **Two-step sign-in for staff (2026-12-04, website, app and server; branch `feat/online-checkpoints-mock-audit`):**
  - **Who:** super admins must use it (`MFA_REQUIRED_SUPER_ADMIN`, default true; set false only for automated test
    stacks, since the seeded admin would otherwise stop at the setup screen); professors may, and the setting
    `mfa_required_professors` (default off, Accounts tab) makes it required for them. Students never use it.
  - **Sign-in is two requests.** `POST /auth/login/faculty` and `/auth/mobile/login/faculty` check the password
    first; with two-step on they answer **401 `mfa_required`** with `mfaToken`, `mfaMethods`, `emailHint`, and the
    client repeats the same email and password plus `mfaCode`. **No password or secret is stored between the two
    requests; keep it that way.** Codes: authenticator (RFC 6238, ±1 step, each step accepted once via
    `UserMfa.lastUsedStep`), 10 single-use backup codes (SHA-256 hashes, optimistic `version` lock), or an emailed
    6-digit code (`POST /auth/mfa/email-code {mfaToken}`, public, through the `AccountMail` outbox as kind
    `mfa_code`, valid 10 min, hashed in Redis). 5 wrong codes per 15 min → 429 `mfa_locked`, audited critical and
    the owner notified.
  - **Setup gate:** `MfaSetupGuard` (right after `PasswordChangeGuard`) answers 403 `mfa_setup_required` on every
    route except those marked `@AllowPendingMfaSetup()` or `@AllowPendingPasswordChange()`. `/auth/me` and login
    replies carry `mfaEnabled` and `mfaSetupRequired`; web `SessionGuard` and the app router (`/mfa-setup`) show
    the setup screen first. `User.mfaEnabled` is a Better Auth additional field so the guard needs no query.
  - **Storage:** `UserMfa` table (secret sealed with `secret-box`, key `MFA_ENCRYPTION_SECRET` →
    `AI_KEY_ENCRYPTION_SECRET` → `BETTER_AUTH_SECRET`). Migration `20261204120000_two_step_sign_in`.
    **Changing those secrets makes every enrolled authenticator unreadable.**
  - **Recovery:** `POST /users/:id/mfa/reset {reason}` (super admin, never for oneself; resetting another admin
    needs institution scope) signs the account out and audits `admin.user.mfa_reset`. Last resort on the server:
    `node dist-seed/prisma/reset-mfa.js <email>`. Turning it on signs out every other session of that account.
  - Code: `backend/src/mfa/`, web `components/auth/Mfa*.tsx` + `components/profile/TwoStepPanel.tsx`, app
    `features/auth/presentation/mfa_setup_screen.dart` + `features/surface/presentation/widgets/two_step_panel.dart`.
    Shared contract `shared/src/types/mfa.ts`, Dart mirror `core/models/mfa.dart`.

- **Audit Log details panel and IT coordinator powers (2026-12-04, website, app and server):**
  - **Audit Log:** clicking a row (one button over time, person and summary) opens the full record: exact and
    campus time, name, role, account ID, **IP address**, plain summary and the **raw action**, target kind and ID,
    outcome, highlight and why, and **Copy details** (plain text). **Open** stays a separate link and never shares
    the row's click. Website: right-side Radix dialog (`components/audit/AuditEntryDrawer.tsx`; full width on
    phones, Escape closes, focus returns to the row). App: tall bottom sheet
    (`features/admin/presentation/widgets/audit_entry_sheet.dart`). No new endpoint: the list payload already
    carries it.
  - **IT coordinators** (designation `it_operations`; super admins pass too) now **read the audit log and run the
    ledger check** (both read-only) and have an **IT Console** (`/faculty/it-console`, app `/admin/it-console`;
    IT coordinators only on screen since the later rebuild):
    - **Accounts:** disable / turn on, sign out everywhere, temporary password. Each needs a 5–300 character
      reason and writes `it.account.*` (review level). **Coordinators act on students and plain professors only;
      super admins, other IT coordinators and oneself are left to a super admin** (`it_account_protected`).
    - **Sign-in sessions:** every unexpired session (person, phone or browser from the `mobile-`/`web-` device id,
      IP, user agent, times); ending one writes `it.session.ended` and leaves the person's other devices signed in.
    - **Diagnostics:** BullMQ queues (counts and the reasons recent jobs failed, **never job data**), the email
      outbox (sent today vs cap, waiting, failures), and a storage write test.
  - **Every backend instance** reports itself to Redis every 5 s (`server:instance:*`); Server Status and the
    console list all of them, not only the one that answered.
  - **Alerts** (`it-operations/system-health.service.ts`, once a minute under a Redis lock): database, Redis,
    failing jobs (≥5 new failures), failing emails (≥3 in an hour), storage (every 10 min), maintenance left on.
    Start and recovery are notified in-app to IT coordinators and super admins (`system_alert`, 24 notification
    types now) and pushed live to the Server Status room (`server:alert`). History lives in **Redis**, so a
    database outage is still recorded; its in-app notice arrives when the database is back.
  - **Maintenance can be scheduled and ends itself.** `maintenance_starts_at` switches it on (then clears);
    `maintenance_auto_end` (default true when unset) switches it off at `maintenance_until`. Changes go through
    `SettingsService.set` as actor `system`, so they are audited and every instance's cache refreshes. **This
    replaces the old rule that `maintenance_until` is display-only.** With auto-end off, an alert fires 15 min
    past the end time; with no end time, after 4 hours.
  - **Retention is read-only for IT** on the website System tab too (it was editable there and then refused with a
    403); IT saves only maintenance keys. The app already behaved this way.

- **Tamper check replaces "Verify Ledger Integrity" (2026-12-04, website, app and server):** the same read-only
  re-scan, explained for an administrator. Wording lives in `shared/src/constants/tamper-check.ts` (mirrored in
  `polycheck_mobile/lib/src/core/utils/tamper_check.dart`, parity test): **never say hash, chain, anchor or ledger on
  screen.** Web `components/audit/TamperCheckPanel.tsx`, app `widgets/tamper_check_card.dart`, both at the top of
  the Audit Log.
  - `GET /audit-logs/ledger/last` returns the latest `ledger.verified` row as "Last checked [when] by [who]"; over
    24 h it says to run it again. A stored failure stays on screen until someone checks again.
  - A failure names the subject, section, class date and student (`brokenAt.details`, looked up after the scan by
    `audit-logs/tamper-check.ts`), says what to do, and offers a plain-text report (download on web, share in the
    app; `tamperCheckReport`). Super admins also get "Open the class". Results carry `checkedAt` and `durationMs`.
  - Nothing to check (no attendance) and records saved before protection began are two separate, neutral messages.
  - `ledger.verified` metadata now keeps `status`, counts, `brokenAt` and duration; the critical highlight keys on
    `status: 'broken'`, so "nothing to check" is no longer flagged as tampering. Older rows are read back with
    `resultFromMetadata`.
  - No date-range option on purpose: deleting the last records of a day is caught only by comparing each day's
    nightly count over the whole table, so a partial "intact" would claim more than it checked.

- **IT console for IT coordinators only, rebuilt (2026-12-04, website, app and server):** super admins no longer see
  it (web menu, `canUseConsole` redirect, app `adminAccessFor` and `canOpenAdminPath`); they manage accounts from
  User Management. The server routes still let a super admin through.
  - New read routes (`backend/src/it-operations/it-insights.service.ts`): `GET /it/overview` (figures: signed in now
    by device, disabled, waiting on a password, staff without two-step, two-step lockouts in 24 h, IT changes in 7
    days), `GET /it/accounts/:id` (account, every unexpired session, last 20 history entries: changes to the
    account and the person's own security steps) and `GET /it/activity` (every `it.*` change, filters `kind`,
    `mine`, campus-date `from`/`to`).
  - More filters: accounts `signedIn`, `twoStep`, `setup` (must_change | invited), `program`, `sort` (name, newest,
    sessions); sessions `device`, `since` (hour, day, week), `activity` (recent | quiet), `userId`, `sort`. The
    conditions are `accountWhere`/`sessionWhere` (tested). Session rows carry `deviceLabel` ("Chrome on Windows",
    "PolyCheck app on Android") from `device-label.ts`; it is read from the user agent, so a hint.
  - Website: masthead, figure strip (each figure opens its filtered list), tabs Accounts / Signed-in devices / IT
    activity / System checks, shared `FilterToolbar`, rows with monogram and labels, a right-side account panel
    (`components/it/ItAccountDrawer.tsx`) and a reason dialog with common reasons (`ItReasonDialog.tsx`). System
    checks open with a plain list of what needs attention. Wording lives in `frontend/src/lib/it-console.ts`,
    mirrored in `polycheck_mobile/lib/src/features/admin/domain/it_console_copy.dart`.
  - App: same tabs with `SummaryTiles`, `StatusTabs`, `ListControls` (new `showSearch: false` for filter-only lists),
    account sheet (`widgets/it_account_sheet.dart`) and cards in `widgets/it_console_parts.dart`.
  - No database migration.

- **Attendance is recorded after a correction window (2026-12-04, website, app and server):** a professor may change
  marks by hand while the class runs and for `attendance_edit_window_hours` after it ends (super admin setting,
  Sessions tab, 0-168, default 24; 0 records at the end). The window starts at `endedAt`, else the scheduled end in
  campus time. Rules: `shared/src/utils/attendance-edit.ts`, mirrored in
  `polycheck_mobile/lib/src/core/utils/attendance_edit.dart` (tests on both sides).
  - After it, `PATCH /attendance/:id/status` and `POST /attendance` answer `403 attendance_recorded`. A mark changes
    only through a dispute, an excuse approval, or an attendance import. On a recorded class the import fills only
    students who never checked in (pending, or the system's absent); a check-in, a hand mark or an earlier import
    shows as `locked`.
  - Hand edits never touch disputed or excused records (`409 attendance_in_review`), and nobody sets `disputed` by
    hand. Adding a mark for a student with no record is now audited too (`attendance.status.changed`).
  - The setting is in the teacher read allowlist so the class screens can say until when marks can be corrected.
  - **Any new route that changes a mark must call the same check**, or the lock can be bypassed.

- **Faster, smaller sessions list on the website (2026-12-04):** `/faculty/sessions` shows the copy saved on the
  device at once (`api.getSavedSessionList`), then the server's answer (`api.fetchSessionList`: skips the network when
  the browser is offline, gives up after 5 s, saves to the device after returning). When the list on screen is the
  saved copy, a notice says so with when it was saved, and rescheduling, room swaps, cancelling and downloads are
  disabled; opening a class and starting attendance still work. One slim header per section ("Usually AVR · 12
  classes, 3 coming up", collapsible), one-line rows with a small date block, a room only when it differs from the
  section's usual one, and quieter completed rows. The first tab is now **Upcoming & today** (soonest first); an
  `All` tab (`?status=all`) and "Show N completed classes" reach the rest. Website only; the server still returns
  every class (a term filter there is a later change).

- **Every class shows its mode (2026-12-05):** website sessions rows carry a "Face to face" / "Online" tag; app session
  cards show "Face to face · room" or "Online" under the time (the ONLINE-only pill is gone).
- **Meeting attendance from Google Meet and Microsoft Teams (2026-12-05, website, app and server; setup in
  `documentation/MEETING_ATTENDANCE_SETUP.md`):** a report beside an online class (or one recorded as held online):
  who was in the meeting, first joined, last left, minutes, rejoins, others (guests, professor, unmatched) and
  enrolled students not found. **It never changes an attendance mark.**
  - Two sources: the professor uploads the platform's attendance file (`POST /meeting-attendance/sessions/:id/upload`;
    Teams' current and older reports, Meet's attendance sheet, most attendance CSVs; read on the server in
    `meeting-attendance/logic/parse-file.ts`, dates like 4/12 vs 12/4 read the way that lands on the class date), or
    a connected Google/Microsoft account reads the meeting on the class's link
    (`POST /meeting-attendance/sessions/:id/fetch`; Meet REST API / Microsoft Graph attendance reports, read scopes
    only, in `meeting-attendance/providers.ts`). "Try with a sample file" (website) builds a Teams file from the class
    list.
  - Matching reuses the attendance import's `matchRow`: school email, then an exact full name; never a partial one.
  - Accounts: Profile → Meeting accounts (website only; the app reads with a connection made there). One-time OAuth
    state in Redis; the callback `GET /meeting-attendance/oauth/:google|microsoft/callback` is public. Only a refresh
    token is stored, sealed (`MEETING_TOKEN_SECRET` → `AI_KEY_ENCRYPTION_SECRET` → `BETTER_AUTH_SECRET`); an expired
    grant deletes the connection and asks to connect again.
  - Keys (Coolify, backend): `GOOGLE_MEET_CLIENT_ID/SECRET`, `MICROSOFT_TEAMS_CLIENT_ID/SECRET`,
    `MICROSOFT_TEAMS_TENANT` (default `organizations`). Without them only the upload works. Microsoft has no Graph
    meetings for personal accounts; Meet on personal Gmail is unconfirmed until tested.
  - Tables `MeetingAttendanceReport` and `MeetingConnection`, migration `20261205120000_meeting_attendance`. Reports
    are erased with a subject's evidence 90 days after archiving. Audit: `meeting.attendance.imported|fetched`,
    `meeting.account.connected|disconnected`.

- **Check-in maps redrawn (2026-12-05, website):** the class page's map (`components/CampusMap.tsx`, now "Check-in
  map") and the live check-in map draw only the class area, no campus buildings. Both use one dot design
  (`components/radar/RadarPin.tsx`): a square with the student's initials, green on time, gold late, red outside the
  class area (labelled "N m out"), dark red Fake GPS (labelled), red with "!" for other refusals; refused dots pulse.
  The class page map now also reads the scan attempts (every 30 s while running and on each new check-in), shows
  counts per kind and a "Refused check-ins" list with the reason. Dot rules and states live in
  `components/radar/radar-data.ts` (`pinStateOf`). The app has no map yet (its class screen lists refused attempts).

- **Incomplete is an online class's live state (2026-12-05, server, website and app):** scanning one of the two QR
  codes makes the record `incomplete` at once; scanning the other makes it the check-in's present or late at once
  (`onlineLiveStatus` in `attendance.service.ts`); when the class ends, rows still `incomplete` (or `pending`) go
  through the closer and become absent with `missed_checkout` / `missed_checkin` (`resolution.ts` now reads both
  states; an end QR never opened still keeps start-only check-ins). Nobody sets `incomplete` by hand (400 on both
  hand-edit routes; removed from the website and app choices). Face-to-face classes hide the Incomplete box and
  filter unless an old record still has it; online classes explain it under the counts.

- **Steadier offline website (2026-12-05):**
  - **Reload offline no longer lands on "unavailable":** `restoreSession` keeps the account saved on the device when
    the server gives no usable answer (no connection, timeout, proxy 502/503/504 that is not maintenance), not only
    when the browser says offline; with a saved account the check gives up after 6 s. A 401 still signs out and a
    maintenance 503 still shows the maintenance screen.
  - **Fast fallback:** `fetchWithTimeout` fails at once when `navigator.onLine` is false, and for 30 s after a network
    failure reads wait at most 4 s (`connectionLooksDown()`), so cached copies appear quickly on weak Wi-Fi.
  - **Service worker `polycheck-v6`:** a page load with a saved copy waits at most 5 s for the network, then opens the
    saved page (the network answer still refreshes it).
  - **"Ready for offline class":** waits until the store is bound to the account (`initializeOfflineStore` now emits
    `SYNC_STATE_EVENT`) instead of reading an empty store after a reload; `preSyncOfflineData` records `prepared_at`
    (meta, cleared on account switch) and returns `{ prepared }` (false when the run hit a network failure); the chip
    shows when it was saved, offers Update, says when preparing had no connection, and asks for an update after 24 h.
    Ready no longer needs a class today or tomorrow.

- **Review fixes (2026-12-05, server, website and app):**
  - **Dispute and excuse deadline:** `request_window_days` (super admin setting, Sessions tab, 0-365, default 14,
    0 = no limit). `POST /disputes` and the excuse request answer `403 request_window_closed` after it
    (`backend/src/common/request-window.ts`; rules in `shared/src/utils/attendance-edit.ts`).
  - **Classes list by term on the server:** `GET /sessions?term=<key>` returns only that term's classes (by the
    section's semester, `parseTerm`); without `term` it returns everything, so old apps keep working. The website asks
    once the term list is known and again when the term changes; the app reads the current term before its classes.
  - **One editing rule:** the app's class screen now allows hand marks before a class starts, like the website and
    server; only the correction window closes them.
  - **Wording:** "Classes" (menu, page, app bottom bar), "Not scanned" for a pending record in a running class,
    Rescheduled folded into Scheduled / Upcoming (website `?status=rescheduled` still reads as Scheduled).
  - **Online classes** hide the check-in map card on the website; the website student page marks recorded classes
    with a lock; dispute reviews (website and app) show the student's time in the class's latest Meet/Teams report.
  - **App offline chip** shows when the data was saved and an Update button.
  - **Tour:** super admins get a short tour (website and app); IT coordinators get IT steps; outdated steps were
    rewritten and new ones added (online classes, check-in map, correction window). People who already finished the
    tour see a one-time **What's new** tour (`WHATS_NEW_VERSION` / `appWhatsNewVersion`; change it when its steps
    change, instead of raising the main tour version).

- **Refused check-ins show a rough position; Fake GPS list (2026-12-05, server, website and app):**
  - **A refused scan never leaves the server with its exact spot.** `GET /attendance/attempts` and the live
    `attendance:anomaly` event send a refused attempt at its true distance from the class area along the nearest of
    eight compass directions (`approximateRefusedPosition`, `shared/src/utils/refused-location.ts`), with
    `approximate: true`; accepted check-ins (inside the area) stay exact. The attempt list now returns only the
    `ScanAttemptView` fields: it used to spread the raw row (full device id, token hash, risk signals). **Never spread
    a ScanAttempt row into a response.**
  - The nightly shredder erases a refused attempt's coordinates after `REFUSED_LOCATION_EXACT_DAYS` (7), before the
    general 7-90 day setting; the row itself is still deleted at 90 days (`DENIED_SCAN_RETENTION_DAYS`).
  - **Fake GPS list:** `GET /attendance/fake-gps` (professor's own classes, administrator's scope; denied attempts with
    reason `mocked_location`, newest first, no location). Website `/faculty/fake-gps` (Requests group for professors,
    Monitoring for super admins), app `/faculty/fake-gps` from the More sheet; grouped by student
    (`lib/fake-gps.ts`, Dart `core/models/fake_gps.dart`).
  - Privacy Policy v1.6 (landing repo) states all of this, plus meeting attendance reports, two-step codes and the IT
    console's view of signed-in devices. The in-app consent version is the server's `PRIVACY_NOTICE_VERSION` setting.

- **Class schedule upload reads more ways of writing the section (2026-12-05):** `splitCourseSection` accepts the
  PUPSIS form (`BSIT-SM 4-1`), PolyCheck's own display (`Section 1 · BSIT`, `Section 1 · Bachelor of Science in
  Information Technology`, either order, with `·`, `|`, `,` or a dash), and a full program name before the section.
  An uploaded file with the website's wording was refused before.

- **Faster search and manual enroll (2026-12-05, website, app and server):**
  - **Filters never call `router.replace`.** `useUrlFilters` (and the global search page) change the address with
    `replaceAddress` → `window.history.replaceState`, which Next keeps in step with `useSearchParams`; `router.replace`
    fetched the route from the server on every change, one round trip per keystroke. Use `replaceAddress` for any new
    query-string-only change, always with `null` state (`window.history.state` carries Next's `__NA` marker, so Next skips
    the sync and the next page change needs a reload). Page tests: `src/test/navigation.ts` follows `history.replaceState` too.
  - **The shared search box (`FilterToolbar` `SearchField`) shows each letter at once and searches after a 300 ms
    pause** (`SEARCH_PAUSE_MS`); clearing or Enter searches at once; an outside change (Clear all) replaces the text.
  - **Manual enroll searches the server:** `GET /sections/:id/enroll-candidates?q=` (section's own professor, 2-80
    characters) returns ten active students not in the section by name, number or email, plus `more`. The website
    (`useEnrollCandidates`) and app (`EnrollStudentSheet`) no longer download every student (`/users/students` only
    returned students already in one of the professor's classes, so a new student could not be found).
  - **App enroll sent the student number as `studentId`;** the server looks up the account id, so it answered
    "Invalid student". It now sends the account id.

- **At-risk counts the term's remaining classes; section names are picked (2026-12-05, server, website and app):**
  - `attendanceStandingFromRate(rate, threshold, upcomingSessions)`: with classes still to come in the section
    (`upcomingSessionWhere`: not ended, dated today or later in campus time) "absences left" is how many of the
    remaining classes may be missed while the term still ends at or above the threshold. A student who has missed
    no counted class is **never at risk** (one class held and attended used to read "At risk · Impending drop" at
    100%). At-risk list, `/me/standing`, the referral gate and the CHED notice all pass the count. The website shows
    "Impending drop" only for at-risk or below-threshold rows.
  - Section create (website `components/sections/SectionNameField.tsx`, app `core/widgets/section_name_field.dart`)
    picks Year 1-5 and Section 1-7 and saves "4-1"; "Type another name" keeps free text. Year level on the user
    forms is a 1-5 list (`YearLevelSelect` / `YearLevelDropdown`; an older value outside it stays a choice).

- **Evaluation revisions (2026-12-05, website, app and server):**
  - **Share the QR to Messenger.** The class screen (website: card, online checkpoint card, full screen; app: Share on
    the QR panel and full screen) shares the QR picture with text: subject, how to scan, the meeting PIN (online), and
    the typed class code only when students may type it (online, or the professor allowed it). Website
    `lib/share-qr.ts`: the system share menu where the browser supports files (phones: Messenger is listed), otherwise
    picture and text are copied (or the picture saved) and messenger.com opens to paste. **Never `fetch()` a `data:` URL on the
    website**: the CSP's `connect-src` blocks it (this made every Share fail); decode it as `dataUrlToFile` does. App
    `widgets/qr_share.dart` (picture drawn with `QrPainter`, white margin, `share_plus`).
  - **Temporary passwords are short and expire.** Settings `temporary_password_length` (default 8, 6-16; letters and
    digits without look-alikes, no symbols) and `temporary_password_valid_hours` (default 24, 0-720, 0 = never),
    Accounts tab. `backend/src/common/temporary-password.ts` is the only generator. `User.temporaryPasswordIssuedAt` is
    stamped by a **database trigger** (migration `20261205180000_temporary_password_expiry`) whenever a password is
    written with `mustChangePassword` on, and cleared when it is turned off, so every issuing path is covered. Sign-in
    with an expired one answers `403 temporary_password_expired`. Super admins never expire (nobody could reset the
    only one). Temporary passwords issued before the upgrade have no stamp and never expire. Replies that hand out a
    password carry `temporaryPasswordExpiresAt`; the website credential dialog shows "Works until".
  - **Student handbook QR timing in Institution Settings (Sessions tab).** `default_qr_validity_minutes` (present,
    default 15), `default_grace_period_minutes` (late after that, 15), `default_online_checkpoint_minutes` (10),
    `default_online_start_grace_minutes` (0), all counted from the moment the QR is actually started, plus
    `qr_timing_locked` (default off). Unlocked they are the professor's starting choice (added to the choice lists when
    not in them); locked, the QR prompts offer only the school's values and the server refuses any other timing at
    activation (`400 qr_timing_locked`, `backend/src/common/qr-timing-policy.ts`, mirrored in shared
    `schoolQrTimingFromSettings` and Dart `SchoolQrTiming`). Session creation also takes these defaults. The five keys
    are in the teacher read allowlist.
  - **Add class.** Class Schedules has Add class in the header, also before choosing a professor (the form then asks
    which one). A class can now list up to 7 weekly meetings (`CLASS_SCHEDULE_MAX_MEETINGS`; the upload template still
    has two), with Add another meeting, Remove and "Same time and room for all meetings"; every pair is checked for
    overlap.

- **Short class code (2026-12-05, website, app and server):** Copy and Share on the class screen now give an
  8-character code such as `K7MQ-2XPA` instead of the long signed QR text (also shown big under the QR in full screen
  and on the app panel). It is the first 40 bits of SHA-256 of the QR text (`shared/src/utils/short-class-code.ts`,
  mirrored in `core/utils/short_class_code.dart`, parity fixture `QRDKAPJT`); nothing is stored. A student who types it
  calls `POST /attendance/code` (`attendance/class-code.service.ts`): the server hashes the QR codes of the student's own
  running classes (enrolled, not ended), refuses when typing is not allowed (professor or school switch; online always
  allowed), limits guessing to 20 per 10 min, and returns the QR text, which the client then submits as a normal typed
  check-in (class area, window and PIN still apply). Typing the short code needs internet; the long QR text still works
  offline when pasted. A regenerated QR has a new code.

- **QR timing wording and enrollment code sharing (2026-12-05, website and app):** at the evaluators' request the
  face-to-face QR prompt says **Grace period** for the present window (`qrValidityMinutes`) and **Considered absent
  after** for the late window (`gracePeriodMinutes`); the online start QR's late window is also "Considered absent
  after". Only labels changed: field names, settings keys and the server are as before, so `gracePeriodMinutes` is
  what the screen calls the absent time. Browser specs pick `radiogroup 'Grace period'` and
  `'Considered absent after'`. The section page's enrollment code has Copy and Share (website
  `lib/share-enrollment.ts`, app `_shareCode` in `section_detail_screen.dart`).

- **Class Monitoring Form photos on their own page (2026-12-05):** the form ends with its signatures right under the
  class list; class photos ("Attachments:") start on a new page after it (`layoutSheet` in
  `monitoring-form/logic/forms-pdf.ts`). So the small copy in the monthly form's evidence column (page 1) no longer
  shows photos.

- **"Start class" and a full-screen enrollment code (2026-12-05, website and app):** the class screen's QR button says
  **Start class & generate QR** (face to face and the online start QR); its prompt is titled and confirmed with
  **Start class**. The online end QR keeps "Generate end QR". Behaviour is unchanged (starting still means generating
  the first QR). Browser specs click `'Start class & generate QR'` then the dialog's `'Start class'`; app tests tap
  `find.widgetWithText(TextButton, 'Start class')` because the title says it too. The section page's enrollment code
  has **Full screen** (website `components/sections/EnrollmentCodeFullscreen.tsx`, app `EnrollmentCodeFullscreen` in
  `section_detail_screen.dart`): the code large on maroon with how to enroll, Copy and Share.

### Blocked
- (none)

## Key Decisions
- **Password hashing is native (`@node-rs/bcrypt`), not `bcryptjs`.** The pure-JS implementation ran on the event loop, pinning one core and capping login at ~51–113/min; at cost 12 it also starved Prisma long enough to produce P2028 500s. `@node-rs/bcrypt` was chosen over the `bcrypt` npm package because `Dockerfile.backend`'s prod-deps stage installs with `--ignore-scripts` and the image is Alpine/musl with no toolchain — `@node-rs` ships per-platform N-API packages as ordinary optional deps (`linux-x64-musl` and `win32-x64-msvc` both resolve). `UV_THREADPOOL_SIZE=16` (libuv default 4) is what parallelises it. Legacy `$2a$` hashes from bcryptjs still verify, so no re-hash migration is needed. Measured: backend CPU 100 % → 398 %, 2,000-student provisioning 100 min → 10 min, login p95 827 ms at cost 12.
- Section course is a **plain nullable string column** (`Section.course`, program short code like `BSIT`) backed by the shared `CAMPUS_COURSES` constant — no course table and no backfill. The web form requires it; the API keeps it optional so the Android composer keeps validating until parity lands. Display uses `formatSectionHeading` at web sites that hold the Section; composed `sectionName` payloads stay bare so mobile's `Sec …` labels are unaffected.
- Bulk session creation accepts **two shapes**: `slots` (one entry per class meeting with its own times) wins when present; the legacy `daysOfWeek` + one time pair remains valid and behaves exactly as before. The per-row unique key `(sectionId, date, startTime, endTime)` lets different meetings share a date; the date-level existing-session conflict check is preserved.
- Student disputes use `reason: 'other'` for the free-form option (added to the shared union, backend allowlist, and both teacher rails); the description is validated client-side to the backend's 10–1000 rule and API failures are surfaced inline instead of being swallowed.
- **Student device-integrity state machine**: one active student login at a time — a login from a device that is not the holder is **rejected** (`403 active_session_elsewhere`) and never replaces the active session; same-device logins pass and purge that device's stale rows; logout (or self-service unregister) arms a per-account cooldown where only `cooldownDeviceId` is exempt; teacher Emergency Device Release is the audited escape hatch. Gate + session-create are serialized per account by a 15s Redis lease (`student-login:<userId>`, bounded retries → 409, fail-open when Redis is down). Enforced backend-first on `/auth/login/student` and `/auth/mobile/login/*`; web sends `web-…` ids, mobile `mobile-…`; staff are exempt and keep concurrent devices. Successful student logins never bump `authVersion`, delete siblings, or emit `auth:session-replaced`; revocations (password reset, status/role change, rotation) still bump it and kill every session.
- V2 concurrent-conflict is a **flag for teacher review, never a silent penalty**: the windows test decides whenever clocks parse (recency only for malformed times; a stale still-active session never opened for today's slot does not veto an unrelated window); teacher manual attendance is exempt; the first (legit) class record is never touched.
- V4 teacher-location evidence is optional by design: absent fix = offline-first behavior unchanged; online sessions must never send coordinates (RA 10173 extends to activation); overrides are audited fail-open rather than blocking, and `allowedDistanceMeters = max(geofenceRadius, tolerance)` keeps large-radius rooms from false-flagging.
- V3 tombstones are stamped on removal inside the guarded transaction and only lifted by explicit teacher action (single enroll or bulk import); student code enrollment can never delete a block, and expired-code errors keep precedence over the block.
- `auth:session-replaced` is now emitted only by security revocations (password reset, status/role change, forced rotation) — never by student logins — and force-disconnects the user's rooms. Client termination paths still treat an event as *suspicion, not proof*: the in-flight own-login window (`isOwnLoginInFlight`) remains as defense-in-depth, and only an authoritative `GET /auth/me` failure (null) or 401 elsewhere terminates the device. Network failures never sign the user out; single-session is enforced server-side by the login-time active-session gate plus the `generation`/`authVersion` check on every request.
- Dark mode on mobile: use NativeWind `dark:` variants for static colors and `isDark` only where a native API requires a computed color value; never mix `className` and `style` on the same element.
- `Pressable` replaces `TouchableOpacity` for clickable list items to avoid scroll-touch interference.
- Timeline for session activation: Teacher generates QR (1–15 minutes) → scans within validity → Present; scans during the configured grace period (up to 60 minutes) → Late; after grace expiry the backend auto-ends the session and marks remaining Pending records Absent. A teacher can end the session earlier.
- `gracePeriodMinutes` is enforced by online validation, delayed offline validation, Redis TTLs, and the automatic expiry job.
- QR rendering uses `react-native-qrcode-svg` on mobile and `qrcode` on web so generated attendance tokens are scanner-compatible.
- `expo-sharing` + `react-native-svg` ref are used for sharing the QR image on mobile; web also supports token copy/download.
- **Hybrid attendance**: `Session.mode` is immutable; online sessions forbid geofences by schema/service and never persist coordinates (`null` end-to-end, no location heuristics — RA 10173). Dual checkpoints use seconds (`60–300s`), start grace `0–60m`, end grace fixed `0`. The legacy single-`qrToken` columns remain in-person-only. Between checkpoints rows stay `pending`; `end()`/the `autoEndAt` cron resolves `present`/`late`/`incomplete`/`absent` (disputed + manuallySet exempt). `incomplete` counts in the standing denominator, not the numerator, and is excusable.
- **Meeting PIN**: 2–4 digits hashed client-side with PBKDF2-HMAC-SHA256 (100k iterations, per-token salt, `@noble/hashes`); the hash is signed into the token and stored on the session (`startPinHash`/`endPinHash`); the server verifies against the DB copy with timing-safe comparison and locks after 6 attempts / 10 min per student per checkpoint. Plaintext PINs never leave the teacher device, are never logged, and offline queue copies live only in the encrypted per-account store.
- Screenshot/link QR fallbacks are always available for `online` sessions (`shouldShowScanFallbacks` on Android; web modal enables them per decoded/known session mode) regardless of the global fallback env pins; in-person keeps the hardened opt-in policy.
- Audit logging fails open: if the initial audit-row insert fails, the mutation still runs and the failure is logged with full request context (method, path, actor) rather than returning 500. This preserves in-class availability when the audit table is briefly unavailable; the trade-off (a possible missing audit row for that one mutation) is accepted and observable in logs. Audit completion/failure updates remain best-effort and merge request context.
- Signing-key rotation serializes against activation cache publication via the per-teacher `key-rotation:<id>` Redis lock; cache publication is best-effort and skips (DB fallback) when rotation holds the lock. Production image references must be `@sha256:` digests — tags are retargetable and rejected by `validate-production-images.sh`.
- Device binding is student-only, but device identity now covers **web + mobile**: web sends `web-…` on login/logout, mobile its SecureStore `mobile-…`. Binding is written lazily on mobile login success and accepted scans (write-on-change). `AuthSession.deviceId` records the holder (legacy null rows never block). Self-service unregister clears the binding, revokes all sessions, and arms `deviceCooldownUntil = max(existing, now + device_cooldown_hours)` with the unregistering device exempt; during cooldown only `cooldownDeviceId` may log in, others get `403 code=device_cooldown_active` + `remainingMinutes`/`remainingSeconds`, and teachers clear it instantly through the audited Emergency Device Release. Institution switches are a master gate: per-teacher overrides (`null` = inherit) can restrict but never enable a disabled capability.
- Delegated temporary passwords are generated server-side (`node:crypto`, unambiguous alphabet) so every credential satisfies the 12-character PUP policy; they are returned exactly once and force rotation (`mustChangePassword`). Audit actions follow the lowercase-dot convention (`teacher.password_reset`, `teacher.device_release`, `student.device_unregister`, `contact.updated`); generated account creations reuse `admin.user.created` with `generatedPassword: true`.
- Self-service password changes bump `authVersion` and advance the current Better Auth session's `generation` in the same transaction — other sessions die immediately while the rotating session survives; an account cooldown/limit is enforced server-side on every delegated action even if the UI hides the button.
- **Dual-hat designations are additive teacher flags** (`isItCoordinator`/`isDepartmentHead`/`isUserRegistrar`). Super admins implicitly hold every suite; designation writes are super-admin-only (`PATCH /users/:id`, audited `admin.user.designations_changed`) and rejected for other actors with `403 designations_admin_only` before any field is applied. `admin-scope.ts` semantics are untouched — registrar scoping lives in `common/designations/department-pin.ts`.
- **Registrar scope is department-pinned**: list/create students, create department teachers, reset passwords, enable/disable, and run bulk imports inside their own `User.department`; role changes, admin creation, email edits, capability overrides, and designation writes stay super-admin-only.
- **Department-head scope** expands attendance reports/excuses/at-risk to the actor's department through `AttendanceScopeService` and the at-risk/excuse services; a plain teacher (or a head without a department) keeps today's own-session behavior. IT coordinators get server-status, SR triage, and maintenance controls but never academic oversight; heads never get telemetry.
- **Maintenance mode** is settings-driven and default-off: Redis snapshot (60 s) + 2 s in-process memo, invalidated by `settings.maintenance-changed` on write, failing open (log-only) when both cache and DB are unreadable. Since 2026-12-04 `maintenance_until` also ends the window unless `maintenance_auto_end` is 'false', and `maintenance_starts_at` starts one (see the Done entry). Exemptions are super admins + IT coordinators; the four `@Public` login routes enforce the same rule inside `AuthService` after credential validation. `/maintenance/status` and the health probes stay public (health lives under the global `/api` prefix).
- **IT coordinators may only write the three maintenance setting keys** (`PUT /settings/:key` per-key policy); every maintenance write is audited `system.maintenance_changed`.
- **E2E enrollment hygiene**: the student enrollment journey uses a disposable student account because instructor removal stamps a V3 `EnrollmentTombstone`, which would block a reused seeded student from code enrollment on subsequent runs.
- **Flutter port is a new sibling package, not a replacement:** `polycheck_mobile/` (Flutter 3.44+, Riverpod/go_router/freezed/drift/dio) ships with app id `app.polycheck.mobile` alongside the RN `android/` app; `android/` stays byte-identical as the reference/shippable client, and `backend/`/`frontend/`/`shared/` remain read-only contracts.
- **Flutter mirrors the backend contract exactly:** identical dispute unions (`StudentDisputeReason` 7 + `SystemDisputeReason` 12 incl. `concurrent_session_conflict`), notification types, device-integrity 403 payloads/countdown semantics, maintenance/forced-password gates, and designation suites (`adminAccessFor` over `/admin/*`: super-admin all; IT server-status/system-reports/settings-System; registrar department-pinned users).
- **Ed25519 token format parity:** `<base64url(payload JSON)>.<base64url(signature)>`, signature over the base64url payload string; Flutter stores a 32-byte seed (also reads legacy 64-byte nacl keys) and uploads the 32-byte public key via `POST /auth/provision-key`, failing closed with a typed 4xx when the device was never provisioned.
- **TrustedClock rule:** all validity/expiry/countdown decisions use device-UTC epoch ms + the persisted `/health` midpoint offset; the raw device wall clock is never trusted, and timer UI is anchored to trusted time.
- **Zero-radius PUP design system:** `#7B1113`/`#FFDF00`/ink tokens, Lora display + DM Sans body, 1 px borders, no rounded cards — matching web/RN.
- **Flutter offline attendance engine:** owner-scoped drift queue (no plaintext PIN at rest), batches ≤100 with receipt polling, first-arrival-wins `DISPUTED_DUPLICATE`, retry/backoff for transient failures, terminal evidence retained, drains on app resume / connectivity regain / student session + manual **Sync now**.
- **Cockpit QR is real and scannable:** tokens render through `qr_flutter`'s `QrImageView` in-panel and on the fullscreen maroon stage; the raw token remains as the copy/share/manual-entry fallback.
- **Flutter release pipeline:** `android/key.properties` is opt-in; without it release AAB/APK fall back to the debug key for local verification only (never upload). R8/shrink stay enabled, `versionCode` comes from `pubspec.yaml` `+N`, and `RELEASE.md` carries the Play checklist.

- **Auth Landing Animation & Layout Fix**: Moved auth pages from `app/login/` into `app/(auth-landing)/login/` (with role sub-routes `faculty` and `student`) within a shared route group. This preserves layout state and prevents full unmounts, restoring smooth CSS/motion animations and logo transitions when switching between login views.
- **Student Scan QR Fallback Options (Web & Mobile)**:
  - Web fallbacks are enabled by default (`NEXT_PUBLIC_ALLOW_QR_FALLBACKS !== 'false'`); mobile fallbacks are **opt-in** (`EXPO_PUBLIC_ALLOW_QR_FALLBACKS === 'true'` via `hooks/qr-fallback-policy.ts`) and pinned `false` in the EAS production profile.
  - Web modal (`ScanQrModal.tsx` & `ScanQrViews.tsx`) now exposes all 3 accessible check-in channels: **Camera**, **Upload Image** (local QR decoding via `BarcodeDetector` / ZXing with drag & drop and 10 MB file validation), and **Enter Token** (manual input / paste of teacher-signed QR token with whitespace and surrounding quote sanitization).
  - Both fallback channels strictly require and enforce client-side GPS location capture against classroom geofence before submission.
  - Added warning banner in upload view when camera permissions are denied or unavailable on the device.
  - Mobile scanner (`android/app/(tabs)/scan.tsx`) exposes `Upload QR Image` and `Enter Code` fallbacks alongside live camera.
- **Database Migration Self-Healing**: Added idempotent pre-checks and backfills in `20260907090000_domain_constraints/migration.sql` to gracefully handle dirty development databases or re-runs without crashing the migration service container.
- **Docker Compose Local Developer Experience**: Added automated 1-click startup scripts (`start-local.bat`, `start-local.sh`, `stop-local.bat`, `stop-local.sh`) and passed `NEXT_PUBLIC_ALLOW_QR_FALLBACKS: "true"` to local container builds.
- **Comprehensive Automated Test Coverage**: 2,220 total passing automated tests across 190 suites/files monorepo-wide (shared 176 / 14, backend 993 / 82 suites, web 397 / 59 files, Android 654 / 35 suites). Chromium E2E: **130 passed / 3 skipped / 0 failed**, including the 8 wow-suite journeys (ledger verify, dispute timeline, radar, class-record/CHED/DPO downloads, outage replay, kiosk finale) and the 28 responsive-gate tests. Firefox/WebKit were not rerun for this wave (previous baseline 64 / 10 / 0).

## Next Steps
- Run the attendance hash-chain backfill from the seed entrypoint (it is compiled to `dist-seed` but never executed, so a fresh volume has unhashed rows), and make `ledger/verify` report `insufficient_data` rather than "intact" when no hashed records exist — see `plan/defense-day-bugfix-plan.md` Deviation 8.
- Connect sessions page to section context when navigated from section detail.
- Add dispute notification badge on faculty sidebar/tab bar.
- Add OS-scheduled background sync; the encrypted SQLite queue already syncs opportunistically while the app is active.
- Web push (VAPID) for installed PWAs remains deferred; Android Expo push shipped in Wave 4 (requires a dev client/EAS rebuild).
- Add academic calendar integration (semester dates, holidays).
- Add dark mode support parity across all pages.
- Mobile import file picker (`expo-document-picker`) as the fast-follow to the shipped paste-first flow (requires a native rebuild).
- Run the super-admin Maestro flow and device smoke (users edit/role/add-admin + live Server Status) — not executed locally because adb/Maestro are unavailable.
- Run the Lighthouse PWA checklist and physical iOS/installed-PWA offline verification before enabling `NEXT_PUBLIC_PWA_OFFLINE` in production.
- Run the 5,000-user load simulation on staging (plan/load-simulation-plan.md LT4–LT6); the local harness is validated (200 students paced as 4×50 waves pass, 200-simultaneous burst documents the single-instance limit).
- AI assistant follow-ups: add Maestro/Playwright journeys for faculty extraction → share/download and the student standing question; device-test Android file sharing and keyboard layout; add a per-thread send lock (concurrent `POST /ai/chat` is last-write-wins); get PUP sign-off on the external AI endpoint policy and set `AI_*` in production.
- Confirm the attendance standing threshold policy (`attendance_min_rate_percent`, default 75) with the registrar and adjust the seeded default if needed.
- Run `e2e/designations-maintenance.spec.ts` on Firefox/WebKit (new spec verified on Chromium only this wave) and add a Maestro flow for the mobile More-sheet suites + maintenance overlay.
- Device-smoke the Android maintenance overlay, the exemption pill, and the offline preservation notice during a real maintenance window.
- Confirm the campus registrar policy (department-pinned today) with the Branch Director before onboarding the Registrar's Office beyond CCIS.
- Run `e2e/responsive.spec.ts` + `e2e/visual-capture.spec.ts` on Firefox/WebKit and device-smoke the installed PWA (safe-area insets, month-day tap target, week autoscroll) before the next release.
- Run `e2e/wow-suite.spec.ts` on Firefox/WebKit (MapLibre WebGL + blob downloads) and device-smoke the demo arc: kiosk on a projector, radar with a real denied scan, hologram screenshot legibility, outage arm→scan→receipt→restore→reconcile.
- Add `expo-sensors` in a dev-client/EAS build to activate the dormant accelerometer parallax on the ID hologram.
- Kiosk/finale and radar journeys are Chromium-verified; add Maestro coverage for the Android denied-attempt log + finale banner when device runs resume.

## Critical Context
- `android/metro.config.js` is load-bearing: it wires NativeWind v5 (`withNativeWind` → `react-native-css` custom Metro transformer + resolver). It must stay tracked; the root `.gitignore` only ignores the root-level `/metro.config.js`. Without it EAS builds silently ship an empty stylesheet (`className` dead, inline `StyleSheet` styles still render).
- NativeWind v5 is a thin wrapper over `react-native-css` + Expo's CSS transform; there is **no babel plugin** — `android/global.css` uses Tailwind v4 `@source` directives for content scanning.
- Styled-bundle fingerprint: a corrected production Hermes bundle contains `twsa-safe-area`, `color-red-50`, and `color-zinc-700`; a config-less bundle contains zero of them. Enforced by `scripts/verify-android-bundle-styles.mjs` in CI and documented in `android/RELEASE.md`.
- Metro 0.84.5+ (Expo 57.0.32 line) ships its own image parser and no longer depends on `image-size`, so no pnpm patch/override is needed for the old image-size v2 incompatibility.
- EAS `preview` profile uses the EAS `preview` environment and pins `EXPO_PUBLIC_API_URL` to the deployed staging API in `eas.json`; physical-device local testing needs the LAN IP (never `10.0.2.2`).
- Android release builds are **EAS-only** on Windows: the local CMake path-length limit (`react-native-worklets` >250-char object paths under `.pnpm`) makes `gradlew assembleDebug` unreliable; see `plan/apk-readiness-plan.md` APK8.
- Android package: `edu.pup.polycheck`; iOS bundle: `edu.pup.polycheck`.
- Hardening flags (V1–V4): `CONCURRENT_SESSION_CONFLICT_DETECTION` (default true) + `CONCURRENT_SESSION_LOOKBACK_MINUTES` (default 30); `TEACHER_ACTIVATION_LOCATION_ENFORCEMENT` (default true) + `TEACHER_ACTIVATION_TOLERANCE_METERS` (default 150); `ROOM_CONFLICT_ENFORCEMENT` (default true; `false` downgrades the occupied-room 409 `room_conflict` to warning-only). V3's block table is `EnrollmentTombstone`; blocked students see `403 code=student_blocked_from_section`; teacher enroll/import clear blocks. In-person activations may carry teacher coordinates; overrides are audited `session.activation_override`.
- Student logins never replace sessions (`backend/src/auth/session-policy.ts`): a successful student login stamps the current `authVersion` (no bump), purges only that device's stale duplicates, and emits no `new_login` broadcast; a second device is rejected with `403 code=active_session_elsewhere` while the active device keeps its session. Staff logins likewise stamp the current `authVersion` and never delete siblings, so faculty/super-admin credentials work on the web dashboard and mobile app simultaneously. Security revocations (password reset, status/role change, forced rotation) still bump `authVersion` and kill every session.
- Device-integrity login gate: `POST /auth/login/student` (web) and `/auth/mobile/login/*` accept an optional `deviceId` (web `web-…`, mobile `mobile-…`) and both run `DeviceBindingService.assertLoginAllowed` — cooldown first, then active-session. Rejections: `403 active_session_elsewhere` (`activeDeviceKind`, `activeSessionLastActiveAt`) and `403 device_cooldown_active` (`remainingMinutes` + `remainingSeconds`). `POST /auth/logout` accepts `{ deviceId?, armDeviceCooldown? }`; students arm only with a non-empty `deviceId` and `armDeviceCooldown !== false` (revoke-then-arm, client IP audited), staff/device-less logouts never arm. `AuthSession.deviceId` + `(userId, deviceId)` index and `User.cooldownDeviceId` come from migration `20261111120000_login_device_integrity` (nullable, idempotent, no backfill; legacy null-device sessions never block, but an unidentified attempt with any active session fails closed). The `student-login:<userId>` Redis lease has a 15s TTL, bounded retries → 409, and fails open when Redis is unreachable. `activeSessionLastActiveAt` is `AuthSession.updatedAt` (Better Auth lazy `updateAge`, informational only). Android sends its installation id (server-gated) but renders only the generic `active_session_elsewhere` error, has no countdown/explainer, and sends no device id on logout (never arms) — LI4 parity follow-up.
- Permissions: camera (QR scan), location (geofence check) — already requested in `scan.tsx` via `useCameraPermissions` + `expo-location`.
- Runtime mock data has been removed. Web and mobile use the NestJS API; mobile retains only its SQLite offline cache and sync queue.
- `AttendanceRecord.status` now includes `'disputed'`. `AttendanceRecord` has optional `manuallySet?: boolean`. `AttendanceSummary` has `disputed: number`.
- `Session` no longer has `tokenWindowSeconds`; replaced by `qrValidityMinutes: number`. `qrGeneratedAt?: string` tracks when QR was generated.
- API client methods include `generateQrCode`, `submitScan`, `endSession`, `getDisputedRecords`, and `resolveDispute`.
- `createQRTokenData` signature changed: `(sessionId, subjectId, teacherId, teacherName, validityMinutes, gracePeriodMinutes)`. Note: `subjectId` param is actually `sectionId` in the new model; kept as `subjectId` for token backward compat.
- `isTokenInValidityWindow(payload, serverTimeMs?)` returns `{ valid: boolean, inGrace: boolean }`.
- Mobile QR rendering uses `react-native-qrcode-svg`; web QR rendering uses `qrcode`.
- Mobile scan uses real `CameraView` with `onBarcodeScanned` from `expo-camera`.
- Faculty layout has a `disputes` tab with `gavel` icon.
- Grace period: after QR validity expires, valid scans are Late. The backend auto-ends the session when grace expires, or the teacher can end it earlier.
- Web offline: `frontend/public/sw.js` + IndexedDB (`frontend/src/lib/offline/*`); flag `NEXT_PUBLIC_PWA_OFFLINE`; sync uses the existing `/sync/attendance/batches` receipt contract.
- Bulk import endpoints: `POST /api/users/students/import` (`?background=true` optional), `GET /api/users/students/import/jobs/:id`, `POST /api/sections/:id/enrollments/import`; execute requires the validate `rowChecksum`.
- Forced password rotation: `User.mustChangePassword` blocks protected routes with 403 `password_change_required` until `POST /auth/change-password` succeeds (web + mobile gates).
- The mobile import sheet is paste-first by design (`expo-document-picker` deferred to avoid a native rebuild); credentials share through `android/services/file-sharing.ts`.
- Admin console endpoints: `GET /dashboard/admin-overview`, `GET /dashboard/server-status`, `GET /users?role&q&department&status&limit&offset`, `PATCH /users/:id`, `PATCH /users/:id/role`, `POST /users/admins`. Realtime server metrics use `server:subscribe` / `server:subscribed` / `server:metrics` in the `/attendance` namespace (super_admin only, 5s, idle when unsubscribed).
- AI assistant: `GET /ai/capabilities`, `POST /ai/chat` (teacher/super_admin/student; accepts `regenerate: true` to re-run the last user turn), `GET /ai/threads` (per-user summaries), `GET /ai/threads/:id`, `DELETE /ai/threads/:id`; the reply streams over Socket.IO `ai:thread:join` / `ai:thread:stream` (delta/done/error) in the `/attendance` namespace. Threads and the per-user summary index live in Redis (7-day TTL) and are ownership-checked. The provider is OpenAI-compatible and disabled until configured: `AI_BASE_URL` (or the `ai_base_url` setting) + `ai_api_key` (super-admin settings, stored encrypted; `GET /settings` never returns it) or `AI_API_KEY` env fallback + `AI_MODEL` (or `ai_model`); caps via `AI_MAX_MESSAGES_PER_DAY`. OpenCode Go uses `https://opencode.ai/inference/go/openai/v1` and requires `x-opencode-session` (the provider sends the thread id).
- Document exports: `GET /docs/master-list/:sectionId?format=pdf|docx` and `GET /docs/session-attendance/:sessionId?format=csv|pdf` (teacher/super_admin, scoped). Master list columns are fixed (`MASTER_LIST_COLUMNS`) for future OCR/template work.
- Standing evaluation: `GET /me/standing` (student only) is deterministic (no LLM); `attendance_min_rate_percent` (default 75, institution-editable) drives the dashboard banner and the student assistant. Pending/disputed records are excluded from the rate and reported as a caveat.
- AI availability settings (all default true): `ai_assistant_enabled` (master; off hides the assistant everywhere including super admins), `ai_assistant_teacher_enabled` (teachers only; super admins exempt), `ai_assistant_student_enabled` (students). `GET /ai/capabilities` returns `policyBlocked: true` with the administrator reason, and `POST /ai/chat` rejects with 403. Settings are read per request — no restart needed.
- Institution settings UI categories: Institution · Sessions & attendance · Accounts & access · AI Assistant (web `?tab=`; Android segmented tabs). `allow_teacher_student_provisioning` lives under Accounts; `enrollment_code_expiry_days` now controls section enrollment-code lifetime.
- Notifications/excuses: `GET /notifications`, `GET /notifications/unread-count`, `POST /notifications/read`, `POST /notifications/push-token`; Socket.IO `notifications:new` in the user's `auth:user:<id>` room. Excuse flow: `POST /attendance/records/:id/excuse` (student, absent/late), `GET /attendance/excuses`, `POST /attendance/records/:id/excuse/decision` (teacher only; approve → `status=excused`). `excused` is excluded from the standing denominator with a caveat. At-risk: `GET /attendance/at-risk?sectionId&limit`. Report totals include `excused`; `AttendanceReportFilters.department` is admin-scoped.
- Android push requires a dev client/EAS rebuild (`expo-notifications` plugin + `POST_NOTIFICATIONS`); web push (VAPID) remains a deferred, env-gated follow-up.
- Account governance endpoints: `POST /api/users/students/:id/teacher-reset-password` (`{ sectionId }`, teacher; returns the one-time `temporaryPassword`), `POST /api/users/students/:id/device-release` (`{ sectionId, reason, note? }`, teacher; returns `hadBinding`/`hadCooldown`), `POST /api/users/me/device/unregister` (student self-service; body `{ deviceId? }`), `PATCH /api/users/me/contacts` (`{ contactEmail?, contactPhone? }`, empty string clears). Both student login routes accept an optional `deviceId`; cooldown failures return `403 code=device_cooldown_active` + `remainingMinutes`/`remainingSeconds`, and an active session on another device returns `403 code=active_session_elsewhere` + `activeDeviceKind`/`activeSessionLastActiveAt`. `POST /api/auth/logout` accepts `{ deviceId?, armDeviceCooldown? }`. Teacher-effective capabilities arrive via `GET /auth/me` → `delegatedPermissions`.
- Governance settings (`Institution Settings → Accounts & access`): `allow_teacher_password_reset` (default true), `allow_teacher_emergency_device_unbind` (default true), `device_cooldown_hours` (1–24, default 2). Per-teacher nullable overrides live on `User.canResetStudentPasswords` / `canEmergencyUnbindDevices` and are edited through `PATCH /users/:id` (teacher targets only).
- System reports: `POST /api/reports` (student/teacher only, telemetry auto-captured client-side, 5/hour/user; `REPORT_CREATE_RATE_LIMIT`/`_WINDOW_SECONDS` tunable), `GET /api/reports/my`, super-admin `GET /api/reports` (+`?category&severity&status&role&search&startDate&endDate&limit&offset`), `GET /api/reports/stats`, `GET /api/reports/:id`, `PATCH /api/reports/:id/status` (institution scope; department chairs read-only), `GET /api/reports/:id/screenshot`. Audit action `admin.report.status_changed`; notification type `system_report_resolved`. Screenshots stream through the proof storage driver (local `/uploads` or `s3://` references in `SystemReport.screenshotUrl`); mobile screenshots must be fetched with the bearer token (`api.getReportScreenshotDataUrl`).
- Hybrid attendance endpoints: `POST /sessions/:id/activate` accepts `{ checkpoint: 'start'|'end', validitySeconds, gracePeriodMinutes?, regenerate?, token }` (online) or the legacy `{ validityMinutes, gracePeriodMinutes?, token }` (in-person); `POST /sessions/:id/end` resolves the checkpoint matrix. `POST /attendance/scan` and `/attendance/check` accept optional `pin` and nullable coordinates (online must omit coordinates).
- Meeting PIN format: `p1$pbkdf2-sha256$<iterations>$<b64url salt>$<b64url digest>` stored in `Session.startPinHash`/`endPinHash` and inside the signed token (`pinRequired`, `pinHash`); PIN attempts use Redis `pin-attempt:<sessionId>:<studentId>:<checkpoint>` (6 attempts / 10 min).
- Online sessions: `Session.mode = 'online'`, geofence columns null, `AttendanceRecord.latitude/longitude` null, `autoEndAt` drives the every-minute cron. Between checkpoints rows remain `pending`; final statuses resolve to `present`/`late`/`incomplete` (`notes` tag)/`absent`.
- Mobile scan fallback policy: `shouldShowScanFallbacks(<env>, mode)` in `android/hooks/qr-fallback-policy.ts` — `online` always shows screenshot/manual fallbacks; in-person still requires `EXPO_PUBLIC_ALLOW_QR_FALLBACKS=true`.
- Shared crypto: `@noble/hashes@1.8` (`pbkdf2.js`/`sha256.js` subpaths) is used by `shared/src/utils/pin-hash.ts`; v2 is ESM-only and breaks backend ts-jest.
- Campus designations: `User.isItCoordinator` / `isDepartmentHead` / `isUserRegistrar` (default false, teacher accounts only). Helpers live in `shared/src/utils/designations.ts`; backend enforcement uses `@RequireDesignation(...)` + `DesignationsGuard` (registered after `RolesGuard`). Super admins pass every designation route implicitly.
- Designation suites: IT Operations (`/faculty/server-status`, `/faculty/system-reports`, `/faculty/settings?tab=system`, `GET /dashboard/server-status`, `server:subscribe`, SR triage routes), Academic Oversight (`/faculty/reports`, `/faculty/excuses`, `/faculty/at-risk`, `GET /attendance/report|excuses|at-risk` — department-pinned), Registrar (`/faculty/users` and the department-pinned user-admin routes).
- Maintenance mode: settings `maintenance_mode_enabled` / `maintenance_message` / `maintenance_until` (string rows; `''` clears). `GET /api/maintenance/status` is public; protected requests by non-exempt actors return `503 { code: 'system_maintenance', message, estimatedEnd? }`; `GET/PUT /settings` per-key policy lets IT coordinators write only the maintenance keys. Exemptions: `role: 'super_admin'` or `isItCoordinator`; login routes enforce the same rule inside `AuthService`; health probes are `GET /api/health` and `/api/health/ready` (public, global `/api` prefix).
- The module name `MaintenanceService` (`backend/src/common/services/maintenance.service.ts`) is still the cron pruning service; the maintenance-mode subsystem lives in `backend/src/maintenance-mode/` (`SystemMaintenanceService`). Do not conflate them.
- Seed designees: `bry.mis@example.edu.ph` (IT coordinator), `chair.ccis@example.edu.ph` (department head), `reg.campus@example.edu.ph` (registrar; department `CCIS` so local demo data is in scope).
- `Section.course` is a nullable PUP Santa Maria program code (e.g. `BSIT`); the catalog lives in `shared/src/constants/campus-courses.ts` (`CAMPUS_COURSES`, `campusCourseByCode`, `campusCourseName`, `campusCoursesByDepartment`) and is exported from the shared package root. `formatSectionHeading(section)` renders `Section X · COURSE` and degrades to `Section X` when absent.
- Bulk sessions accept `slots: [{ day, startTime, endTime }]` (slot-aware, each meeting keeps its own times) or the legacy `daysOfWeek + startTime + endTime` pair; when both are sent, `slots` wins. Backend `createBulk` still rejects a request when any target date already has a session for the section.
- Student dispute `reason='other'` is valid (backend allowlist + both teacher label/icon maps); the web dialog also client-validates the description to 10–1000 trimmed characters before enabling submit.
- `polycheck_mobile/` is the Flutter port (not `android/`): `flutter pub get`, `dart format lib test`, `flutter analyze` (release gate 0), `flutter test` (476 hermetic tests), `flutter build apk --debug`, `flutter build appbundle --release`. Build-time flags: `API_BASE_URL` (default staging `https://api.polycheck.live/api`, must include `/api`), `WS_BASE_URL` (derived `…/attendance`), `ALLOW_QR_FALLBACKS` (default false; online sessions always allow upload/manual), `ENABLE_OUTAGE_SIMULATOR` (default false), `APP_VERSION`.
- `polycheck_mobile` package: `app.polycheck.mobile`; minSdk 26 / targetSdk 36; R8 + shrink on; debug APK 200,649,186 B; release APK 90,984,782 B; AAB `build/app/outputs/bundle/release/app-release.aab` 81,103,989 B — **debug-signed fallback** until `android/key.properties` exists. `flutter doctor` reports `cmdline-tools` missing, so `flutter build appbundle` exits 1 after writing a valid bundle (install cmdline-tools for a clean exit 0 + `apkanalyzer` symbol check).
- Flutter sync engine: `OfflineAttendanceQueue` rows are owner-scoped and never store a plaintext PIN; PINs live in the process-lifetime `AttendancePinVault`, so a cold-start replay of a PIN-protected scan is rejected terminally (`pin_required`) with evidence retained. Terminal evidence is never deleted; transient failures back off 5 s → 5 min; 401/maintenance aborts release rows back to pending. Teacher cockpit activation/end/manual writes are network-only (no offline activation queue).
- Flutter routes put the admin/designation console under `/admin/*` (dashboard/users/settings/audit-logs/server-status/system-reports/search); `/faculty/*` keeps classroom surfaces and the shared `/assistant`, `/profile`, `/notifications`, `/privacy` routes. Kiosk is intentionally absent. The guard ladder is `restore → auth → role → mustChangePassword → maintenance → shared → role section` and treats `/faculty`/`/student` as redirects to their dashboards.
- The Flutter scanner verifies token shape/window/meeting PIN/geofence locally but leaves Ed25519 signature verification to the backend; in-person upload/manual QR fallbacks are opt-in while online sessions always allow them.

## Relevant Files
- `shared/src/types/session.ts` — Session now has `qrValidityMinutes`, `qrGeneratedAt?`; removed `tokenWindowSeconds`
- `shared/src/types/attendance.ts` — AttendanceStatus includes `'disputed'`; AttendanceRecord has `manuallySet?`; AttendanceSummary has `disputed`
- `shared/src/validation/index.ts` — SessionCreateSchema enforces `qrValidityMinutes` (1–15) and `gracePeriodMinutes` (0–60)
- `shared/src/utils/token.ts` — `isTokenInValidityWindow` replaces `isTokenExpired`; `createQRTokenData` takes `validityMinutes` + `gracePeriodMinutes`
- `android/services/api-client.ts` — real NestJS HTTP client with SQLite-backed offline behavior
- `android/metro.config.js` — required NativeWind v5 / react-native-css Metro wiring (transformer + resolver); must stay tracked for EAS
- `scripts/verify-tracked-build-files.mjs` — CI gate: release-critical files are present, tracked, and not ignored
- `scripts/verify-android-bundle-styles.mjs` — CI gate: production Android export contains the compiled NativeWind stylesheet fingerprint
- `scripts/build-shared-if-available.mjs` — guarded root postinstall that builds `@polycheck/shared` only when sources/tooling exist
- `android/jest.config.js` — in-band Android test execution (Windows jest-worker shutdown race)
- `plan/apk-readiness-plan.md` — executed APK readiness plan + deviations
- `android/services/api-config.ts` — device-safe backend URL resolution
- `frontend/src/lib/api-client.ts` — real NestJS HTTP client
- `frontend/src/lib/api-config.ts` — browser backend URL configuration
- `android/app/(faculty)/sessions/[id].tsx` — full overhaul: QR gen, student roster, manual override, end session, countdown
- `android/app/(tabs)/scan.tsx` — wired `CameraView` QR scanning + manual code entry
- `android/app/(faculty)/disputes.tsx` — new dispute review screen with accept/reject/override
- `android/app/(faculty)/_layout.tsx` — added disputes tab with `gavel` icon
- `android/app/(faculty)/dashboard.tsx` — fixed subject card navigation to `subjects/[id]`
- `android/app/(faculty)/sessions/create.tsx` — `qrValidity` replaces `tokenWindow` (VALIDITY_OPTIONS 5–60 min)
- `frontend/src/app/faculty/sessions/[id]/page.tsx` — new session activation page (QR gen, student roster, end session)
- `frontend/src/app/faculty/disputes/page.tsx` — new dispute review page
- `frontend/src/components/layout/sidebar.tsx` — added "Disputes" nav item with `Gavel` icon
- `frontend/src/app/faculty/sessions/create/page.tsx` — removed grace/validity sliders, Santa Maria defaults
- `frontend/src/app/faculty/page.tsx` — disputes count now uses `api.getDisputedRecords().length`
- `frontend/src/components/MapPicker.tsx` — Santa Maria default, "Use My Location" button
- `frontend/src/components/ScanQrModal.tsx` — full student QR scan (camera/upload/manual)
- `frontend/src/app/faculty/students/[id]/page.tsx` — 3D ID flip card rewrite
- `android/app/(faculty)/sessions/create.tsx` — removed sliders, Santa Maria defaults, use-my-location
- `android/app/(faculty)/sessions/[id].tsx` — expanded QR prompt, state prefill with grace/validity
- `android/components/MapView.tsx` — recenterSignal prop, marker/viewport effects
- `backend/src/sessions/dto/create-session.dto.ts` — DTO field optionality, ActivateSessionDto grace param
- `backend/src/sessions/sessions.service.ts` — defaults on create, grace storage at activate, auto-expiry cron
- `backend/src/attendance/attendance.service.ts` — ensureOfflineActivation relaxed grace check
- `backend/src/users/device-binding.service.ts` — both-channel device-integrity login gate (cooldown + active-session), session device stamping/purge, logout-armed cooldown, unregister, effective teacher permissions
- `backend/src/users/password-generator.ts` — server-side `PCK-…` temporary credential generator
- `backend/src/users/users.service.ts` — delegated reset/release/contacts, generated credentials, permission overrides
- `backend/prisma/migrations/20261030120000_account_governance_device_binding/` — device/permission columns + governance settings seeds
- `frontend/src/components/faculty/StudentGovernanceActions.tsx` — shared teacher reset/release actions
- `frontend/src/components/profile/` — universal profile page, password/contacts/device panels
- `frontend/src/components/admin/credential-result-dialog.tsx` — one-time temporary credential modal with copy
- `android/app/profile.tsx` — universal mobile profile + unregister flow
- `android/app/(faculty)/student/[id].tsx` — mobile teacher reset/release actions and credential sheets
- `shared/src/utils/permissions.ts` — effective-permission merge + cooldown countdown helpers
- `backend/src/reports/reports.service.ts` — issue intake service: rate limits, telemetry stamping, fail-open screenshot/audit, triage + notifications
- `backend/prisma/migrations/20261031120000_system_reports_and_feedback/` — SystemReport model + enums + indexes
- `frontend/src/app/faculty/system-reports/page.tsx` — super-admin triage cockpit
- `frontend/src/components/reports/ReportIssueDialog.tsx` — accessible intake dialog (sidebar + profile host)
- `frontend/src/components/reports/MyReportsPanel.tsx` — profile "My reports" tab
- `frontend/src/lib/report-telemetry.ts` — pure web diagnostics capture
- `android/app/report-issue.tsx` — mobile intake screen (More-sheet + profile entry)
- `android/app/(faculty)/system-reports.tsx` — mobile triage cockpit
- `android/lib/base64.ts` — RFC-4648 encoder for auth'd screenshot streaming





- `shared/src/utils/pin-hash.ts` — PBKDF2 meeting-PIN hashing/verification + CSPRNG PIN generation (`@noble/hashes@1.8`)
- `shared/src/utils/token.ts` — token normalization, `validitySeconds` window support, checkpoint/pin payload extras
- `backend/prisma/migrations/20261101120000_hybrid_mode_dual_checkpoint/` — session modes, dual checkpoints, `autoEndAt`, nullable coordinates, per-leg attempt FKs
- `backend/src/attendance/resolution.ts` — dual-checkpoint status matrix shared by `end()` and the auto-end cron
- `backend/src/attendance/scan-validator.service.ts` — online zero-GPS branch + meeting-PIN gate + per-checkpoint token matching
- `backend/src/sessions/sessions.service.ts` — dual-arm activation, bounded regeneration, `autoEndAt`, cache TTL from the deadline
- `frontend/src/app/faculty/sessions/[id]/page.tsx` — two-step online cockpit with PIN toggle/announce chip and per-leg roster badges
- `frontend/src/components/ScanQrModal.tsx` — mode-aware scan (no geolocation online) + meeting-PIN phase
- `android/app/(faculty)/sessions/[id].tsx` — online cockpit parity (dual steps, PIN sheet, zero-GPS card)
- `android/app/(tabs)/scan.tsx` — location suppression for online tokens, PIN modal, mode-aware screenshot fallbacks
- `android/hooks/qr-fallback-policy.ts` — `shouldShowScanFallbacks` (online always allows screenshot/manual)
- `e2e/hybrid-attendance.spec.ts` — online checkpoint arming + zero-GPS PIN scan journey

- `frontend/src/components/AuthSessionMonitor.tsx` — module-scope replacement verifier: own-login window skip + `/auth/me` probe before destructive logout
- `frontend/src/lib/api-client.ts` — `isOwnLoginInFlight`/`noteLoginStarted`/`clearLoginInFlight` in-flight login tracking on both login methods
- `android/lib/session-replacement.ts` — `shouldTerminateForReplacedSession` decision helper (in-flight window + `/auth/me` probe)
- `android/services/api-client.ts` — same in-flight tracking helpers on `loginStudent`/`loginFaculty`
- `android/__tests__/session-replacement.test.ts` — self-signal/probe/network-failure cases
- `android/app/_layout.tsx` — root-layout monitor now terminates only via the verified helper
- `e2e/auth.spec.ts` — new re-login-from-signed-in-browser journey + GOV Profile sidebar expectation fix
- `backend/src/auth/session-policy.ts` — login never bumps `authVersion`/deletes siblings/broadcasts; `purge-same-device` for students; revocation generation checks unchanged
- `backend/src/auth/session-policy.spec.ts` — role × active × generation matrix + broadcast gate
- `backend/src/auth/better-auth.service.ts` — session `create` hooks consume the policy
- backend/test note — `auth.service.spec.ts` asserts student logins emit **no** `auth.session-replaced` broadcast (revocations only)

- `backend/src/attendance/resolution.ts` (+spec) — `endArmed` branch: never-armed online closes keep check-in credit
- `backend/src/sessions/sessions.service.ts` — V1 endArmed derivation (pre-claim) + V4 `assertTeacherAtClassroom` gate/audit
- `backend/src/attendance/attendance.service.ts` — V2 `applyConcurrentSessionConflict` + env knobs + persistable conflict reason
- `backend/src/sections/{sections.service.ts,enrollment-import.service.ts}` — V3 tombstone gate/clear/upsert ordering
- `backend/prisma/migrations/20261102120000_enrollment_tombstone/` — `EnrollmentTombstone` DDL + FK cascade
- `shared/src/types/{attendance,api}.ts` — `concurrent_session_conflict` + `TeacherActivationLocation`
- `backend/src/common/{constants/error-codes.ts,config/env-validation.ts,filters/all-exceptions.filter.ts}` — new codes, env parsing, geofence-error forwarding
- `frontend/src/app/faculty/sessions/[id]/page.tsx` — one-shot geo capture + override alertdialog
- `frontend/src/lib/api-client.ts` — `generateQrCode` 4th param + ApiHttpError distance fields
- `android/app/(faculty)/sessions/[id].tsx` — expo-location fix + native override Alert
- `android/services/api-client.ts` — carried teacherLocation + ApiRequestError distance fields
- `e2e/hardening-fixes.spec.ts` — V2/V3/V4 journeys (Chromium/Firefox/WebKit)
- `android/lib/session-replacement.ts` — `shouldTerminateForReplacedSession` decision helper (in-flight window + `/auth/me` probe)
- `android/services/api-client.ts` — same in-flight tracking helpers on `loginStudent`/`loginFaculty`
- `android/__tests__/session-replacement.test.ts` — self-signal/probe/network-failure cases
- `android/app/_layout.tsx` — root-layout monitor now terminates only via the verified helper
- `e2e/auth.spec.ts` — new re-login-from-signed-in-browser journey + GOV Profile sidebar expectation fix
- `backend/src/auth/session-policy.ts` — login never bumps `authVersion`/deletes siblings/broadcasts; `purge-same-device` for students; revocation generation checks unchanged
- `backend/src/auth/session-policy.spec.ts` — role × active × generation matrix + broadcast gate
- `backend/src/auth/better-auth.service.ts` — session `create` hooks consume the policy
- backend/test note — `auth.service.spec.ts` asserts student logins emit **no** `auth.session-replaced` broadcast (revocations only)
- `shared/src/utils/designations.ts` - pure capability helpers (super-admin short-circuit, department oversight)
- `shared/src/types/maintenance.ts` - maintenance status/503 contracts, setting keys, status path, settings-changed event
- `shared/src/validation/maintenance.ts` - status/503 parsing + settings-input validation
- `backend/prisma/migrations/20261102120000_campus_designations_maintenance_mode/` - designation columns, partial designee index, maintenance setting seeds
- `backend/src/maintenance-mode/` - `SystemMaintenanceService` (Redis+2s memo, event invalidation, fail-open), `MaintenanceGuard` (post-auth, pre-rate-limit), public status controller
- `backend/src/common/guards/designations.guard.ts` + `common/decorators/require-designation.decorator.ts` - route-level suite gates
- `backend/src/common/designations/department-pin.ts` - registrar scope, account-admin scope, designation diff helpers
- `backend/src/auth/auth.service.ts` - login 503 interlock for all four login routes; designation flags in sanitized profiles
- `backend/src/settings/settings.service.ts` + `settings.controller.ts` - maintenance keys, audit + invalidation event, per-key IT policy
- `backend/src/attendance/attendance-scope.service.ts` - department-head scope branches (reports/excuses/at-risk/lists)
- `frontend/src/components/maintenance/` - Provider/Overlay/Page/Screen + countdown helpers
- `frontend/src/components/layout/sidebar.tsx` - capability-driven designee suites (super-admin list unchanged)
- `frontend/src/components/admin/user-profile-dialog.tsx` - designations editor + registrar restrictions
- `frontend/src/app/faculty/settings/settings-config.ts` + `page.tsx` - System tab, IT-only tab visibility, maintenance controls
- `frontend/src/app/faculty/at-risk/page.tsx` - department at-risk oversight
- `android/lib/maintenance.ts` - process-lifetime maintenance store + classifier + countdown
- `android/lib/more-items.ts` - pure More-sheet derivation for designations
- `android/components/maintenance/MaintenanceScreen.tsx` - offline preservation notice + exemption semantics
- `android/app/(faculty)/server-status.tsx` / `at-risk.tsx` - IT/Oversight parity screens
- `e2e/designations-maintenance.spec.ts` - IT/head/registrar isolation + maintenance open/close journey
- `android/__tests__/maintenance.test.ts` / `more-items.test.ts` - mobile designation/maintenance unit coverage
- `e2e/responsive.spec.ts` + `e2e/responsive-routes.ts` - 7-role × 4-viewport overflow gate over 37 routes (zero exemptions)
- `e2e/visual-capture.spec.ts` - mobile evidence captures for every route (gitignored `e2e/captures/mobile/`)
- `frontend/src/app/layout.tsx` - `viewportFit: 'cover'` for safe-area insets
- `frontend/src/app/globals.css` - <640px 16px form-control rule (iOS auto-zoom)
- `frontend/src/components/ui/input.tsx` - `text-base sm:text-sm` touch input sizing
- `frontend/src/components/FilterBar.tsx` - full-row filter fields on phones
- `frontend/src/components/layout/sidebar.tsx` - safe-area mobile chrome + 44px menu/close/bell targets
- `frontend/src/app/faculty/users/page.tsx` - desktop table (md+) + stacked cards (<md) with shared row actions and a matchMedia DOM gate
- `frontend/src/app/faculty/audit-logs/page.tsx` - desktop table (md+) + stacked cards (<md)
- `frontend/src/app/faculty/schedule/page.tsx` / `student/schedule/page.tsx` - month dot collapse + phone day panel; contained snap week + today autoscroll
- `frontend/src/components/student/StudentWeeklySchedule.tsx` - contained 7-column week on phones
- `frontend/src/app/globals.css` / `frontend/src/components/ui/input.tsx` - shared touch sizing primitives
- `plan/responsive-web-plan.md` - executed plan + addendum (harness matrix, deviations)
- `shared/src/utils/ledger.ts` - canonical chain hash math + `LedgerVerifyResult`
- `shared/src/utils/outage-simulator.ts` - flag store both clients' fetch guards consult
- `shared/src/utils/id-hologram.ts` - live-UTC stamp, device-chip masking, watermark line
- `shared/src/types/privacy.ts` - RA 10173 snapshot contract + data inventory constants
- `backend/src/attendance/ledger.service.ts` - fail-closed chain append (advisory lock) + verify
- `backend/src/attendance/attendance-forensics.service.ts` - timeline assembly + recommendation matrix
- `backend/src/attendance/attendance-referral.service.ts` - CHED referral state machine + scope
- `backend/src/docs/docs.service.ts` - class-record / CHED-notice / DPO-summary builders
- `backend/src/common/services/maintenance.service.ts` - nightly anchor (2AM) + telemetry shredder (3AM)
- `backend/src/settings/settings.service.ts` - `geolocation_retention_days` + privacy-center snapshot
- `backend/src/realtime/attendance.gateway.ts` - kiosk presence, `session:finale`, `attendance:anomaly`
- `backend/prisma/migrations/20261103120000_wow_attendance_hash_chain/` - chain columns + backfill script
- `backend/prisma/migrations/20261103130000_wow_privacy_center/` - retention setting seed
- `backend/prisma/migrations/20261103140000_wow_at_risk_referrals/` - `AtRiskReferral` model
- `frontend/src/app/faculty/sessions/[id]/kiosk/page.tsx` - projector stage, rings, ticker, finale
- `frontend/src/components/radar/GeofenceRadarModal.tsx` - live geofence radar (pins/counters/legend)
- `frontend/src/components/dev/OutageSimulator.tsx` - flag-gated arm/restore + receipt chip
- `frontend/src/components/disputes/DisputeTimeline.tsx` - forensic rail + recommendation chip
- `frontend/src/components/student/HologramOverlay.tsx` - sweep + live UTC watermark (both ID faces)
- `frontend/src/app/faculty/settings/` - privacy (RA 10173) read-only tab + retention field in System
- `frontend/src/app/faculty/audit-logs/page.tsx` - Verify Ledger Integrity button + result banner
- `frontend/src/app/faculty/at-risk/page.tsx` - CHED notice action + Referrals queue (all faculty)
- `android/components/HologramOverlay.tsx` / `DisputeTimeline.tsx` / `OutageSimulatorSheet.tsx` - mobile parity
- `android/lib/radar-overlay.ts` - attempt shaping + denied log + finale banner mapping
- `android/app/(faculty)/sessions/[id].tsx` - radar overlay + finale banner on the session map
- `android/app/(faculty)/audit-logs.tsx` - mobile ledger verify + banner
- `e2e/wow-suite.spec.ts` - the 8 defense journeys (ledger/timeline/radar/downloads/referral/privacy/outage/kiosk)
- `frontend/src/components/ui/pagination-bar.tsx` - reusable, accessible PUP-styled `PaginationBar` component with summary counts, responsive Prev/Next navigation, and page buttons. Integrated pagination across all faculty and department management views: Sessions directory (`faculty/sessions`), Excuses queue (`faculty/excuses`), Disputes console (`faculty/disputes`), At-Risk oversight (`faculty/at-risk`), Attendance overview (`faculty/attendance`), Reports (`faculty/reports`), Subjects grid (`faculty/subjects`), Section Sessions card (`faculty/sections/[id]`), and Subject Sessions list (`faculty/subjects/[id]/sessions`) with full test coverage.- `shared/src/constants/campus-courses.ts` - PUP Santa Maria course catalog (draft, confirm with registrar) + lookup/grouping helpers
- `shared/src/utils/section-label.ts` - `formatSectionHeading`/`sectionCourseLabel` shared section labels (course-aware)
- `backend/prisma/migrations/20261110120000_section_course/` - nullable `Section.course` (idempotent DDL, no backfill)
- `frontend/src/app/faculty/sections/create/page.tsx` - required catalog-backed Course selector (grouped options + "Other — specify manually")
- `frontend/src/lib/session-slots.ts` - pure class-meeting helpers (weekday math, slot labels, per-slot occurrence counting, payload shaping) + tests
- `frontend/src/app/faculty/sessions/create/page.tsx` - "Class meeting" selector (single) + per-slot bulk rows sending `slots`
- `frontend/src/lib/student-dispute.ts` - dispute description validation + typed submit-error describer + tests
- `frontend/src/components/student/StudentDashboardDialogs.tsx` - dispute dialog min-length/counter/submitting/`role=alert` + `other` reason
- `e2e/section-session-fixes.spec.ts` - course display + class-meeting selector/per-slot bulk + dispute submit regression journey
- `shared/src/types/room.ts` - `Room`, `RoomOccupant`, `RoomAvailabilityResult/Query/Window(Result)`, `Create/UpdateRoomInput` (subject-catalog-rooms W1)
- `shared/src/validation/index.ts` - `RoomCreateSchema`/`RoomUpdateSchema`/`RoomAvailability(Query|Window)Schema` + `roomId`/`allowRoomOverlap` on section/session/bulk schemas
- `backend/src/rooms/` - rooms module: `rooms.service.ts` (`resolve`/`assertAvailable`/`bulkConflicts`/CRUD + `ROOM_CONFLICT_ENFORCEMENT_ACTIVE`), `rooms.controller.ts`, `dto/room.dto.ts`, `rooms.service.spec.ts`
- `backend/prisma/migrations/20261129120000_subject_catalog_rooms/` - `Room` table, `Section/ScheduleDay/Session.roomId` FKs (SetNull), `(roomId, date)` index, room-string backfill + links
- `backend/src/subjects/subjects.service.ts` - `GET /subjects/catalog` (active, no sections), institution-super-admin catalog writes, teacher-create flag (`subject.created_by_teacher` + `subject_flagged`)
- `backend/src/subjects/subject-lifecycle.service.ts` - institution-admin archive/restore/force-delete branch (department admins refused)
- `frontend/src/components/rooms/RoomSelect.tsx` + `RoomOverlapConfirm.tsx` - catalog room picker (Available/Occupied chip, D-C occupant details, sequenced fetch) + "Use anyway" alertdialog
- `frontend/src/app/faculty/rooms/page.tsx` - super-admin room catalog console (table+cards, create/edit/deactivate/delete, duplicate/delete 409 inline)
- `frontend/src/components/subjects/EditSubjectDialog.tsx` - admin subject edit dialog
- `frontend/src/app/faculty/subjects/create/page.tsx` - catalog-first teacher flow + super-admin access
- `frontend/src/app/faculty/sections/create/page.tsx` - optional subject picker + RoomSelect default/per-meeting rooms
- `frontend/src/app/faculty/sessions/create/page.tsx` - RoomSelect (single window + bulk preflight `checkRoomAvailability`), online hides room, `allowRoomOverlap` confirm gate
- `frontend/src/components/faculty/RescheduleSessionDialog.tsx` - room picker + overlap gate on reschedule
- `polycheck_mobile/lib/src/core/models/room.dart` - freezed `PolyRoom`/availability models + `RoomOverlapConflict`
- `polycheck_mobile/lib/src/core/api/rooms_api.dart` - `getRooms`/`getRoomAvailability`/`checkAvailability`/CRUD
- `polycheck_mobile/lib/src/features/faculty/presentation/widgets/room_picker.dart` + `room_overlap_confirm.dart` - mobile picker + D-B confirm
- `polycheck_mobile/lib/src/features/faculty/presentation/widgets/subject_catalog_sheet.dart` - shared catalog-first subject picker
- `polycheck_mobile/lib/src/features/admin/presentation/admin_subjects_screen.dart` / `admin_rooms_screen.dart` - admin console parity
- `e2e/subject-catalog-rooms.spec.ts` - overlap 409→acknowledge + D-C occupant details, two-teacher same-subject isolation, admin rooms console, teacher room field
- `shared/src/types/device-integrity.ts` - `ActiveDeviceKind` + `DeviceIntegrityErrorPayload` (cooldown/active-session 403 bodies)
- `shared/src/utils/device-integrity.ts` - `formatCooldownCountdown(totalSeconds)` (`m:ss` / `h:mm:ss`, ceil)
- `backend/prisma/migrations/20261111120000_login_device_integrity/` - nullable `AuthSession.deviceId` + `(userId, deviceId)` index, nullable `User.cooldownDeviceId` (idempotent, no backfill)
- `backend/src/auth/dto/logout.dto.ts` - optional `deviceId` + `armDeviceCooldown` for student logout arming
- `frontend/src/components/auth/StudentLoginDeviceGate.tsx` - ticking cooldown panel + active-session explainer
- `frontend/src/lib/hooks/use-trusted-now.ts` - ticking trusted clock from the `/health` offset
- `frontend/src/app/(auth-landing)/login/student/page.tsx` - device-integrity gate states on the student login page
- `e2e/device-integrity.spec.ts` - two-browser gate → logout cooldown → same-device instant → teacher release journey
- `e2e/helpers.ts` - `installSessionCleanup()`, non-arming `apiLogout`, `getWebDeviceId`, `releaseStudentDevice`
- `polycheck_mobile/lib/src/core/polycheck_core.dart` - Flutter core barrel (models, api, network, providers, router, sync, theme, utils, widgets)
- `polycheck_mobile/lib/src/core/router/router_decision.dart` + `core/router/routes/*.dart` - pure guard ladder + auth/student/faculty/admin/surface route tables
- `polycheck_mobile/lib/src/core/sync/sync_engine.dart` + `attendance_pin_vault.dart` + `sync_lifecycle_binder.dart` - offline drain, receipt reconciliation, process-memory PIN vault, resume/reconnect triggers
- `polycheck_mobile/lib/src/core/providers/trusted_clock.dart` - persisted `/health` midpoint offset + `TrustedClock.now`
- `polycheck_mobile/lib/src/features/student/data/student_scan_service.dart` + `features/student/presentation/scan/student_scan_screen.dart` - scanner pipeline (window/PIN/geofence/queue) + camera/upload/manual UI
- `polycheck_mobile/lib/src/features/faculty/data/teacher_signing_key.dart` - Ed25519 key provisioning + token signing parity
- `polycheck_mobile/lib/src/features/faculty/presentation/session_cockpit_screen.dart` + `widgets/qr_token_panel.dart` - dual-checkpoint cockpit, `QrImageView`, fullscreen QR/PIN stage, realtime + overrides
- `polycheck_mobile/lib/src/features/faculty/data/session_wizard.dart` + `core/utils/session_slots.dart` - slot-aware bulk session payloads
- `polycheck_mobile/lib/src/features/admin/domain/admin_access.dart` - designation capability matrix (K13)
- `polycheck_mobile/lib/src/features/surface/data/notification_links.dart` - notification type → deep-link map
- `polycheck_mobile/lib/src/core/network/api_config.dart` - `API_BASE_URL` / `WS_BASE_URL` + Socket.IO namespace derivation
- `polycheck_mobile/android/app/build.gradle.kts` + `android/app/proguard-rules.pro` - opt-in release keystore with debug fallback, R8 rules
- `polycheck_mobile/RELEASE.md` - version/signing/Play data-safety runbook

### Done (cont.)
- **Flutter mobile hardening wave (W1/W2 — parity with the RN reference):** ported the RN anti-cheat layer 1:1 into `polycheck_mobile/`: `core/utils/device_security.dart` (runtime root/hook/emulator probes — same path lists and heuristics as `android/services/device-security.ts`; sent with every scan and replayed batch, flagged scans marked for instructor review), offline **Ed25519 local verification** before queueing (`verifyToken` in `token_crypto.dart`; forged tokens refuse with "QR token signature is invalid"), server-parity **50 m accuracy** + **2 min staleness** gates (−30 s tolerance) with RN error copy, trusted-clock-derived `locationCapturedAt`, cached "already saved" short-circuit, **encrypted offline PIN persistence** (drift schema v2 `pinEncrypted`, AES-256-GCM, key `polycheck.offline-encryption-key.v1` — cold-start drains now replay PIN-protected scans), 30 s foreground drain timer, per-row retry (`SyncController.retryOne`), and the `auth:session-replaced` **realtime termination monitor** (in-flight-login skip + `/auth/me` probe, RN copy). UX parity: offline prep orchestrator + web-parity `READY FOR OFFLINE CLASS` chip ("Prepare for offline class" → caches subjects/sections/sessions/attendance/clock), dashboard sync panel with last-sync/issues/per-row retry, admin console back buttons + fallback leading, student sign-out confirmations (profile + dashboard, shared `confirmSignOut`), student **month schedule** tab with day dots + drilldown, and the cockpit **denied-attempts log**. Residual deferrals: offline session activation/end queue, FCM push. Verified: `flutter analyze` 0, **570 tests**, debug APK builds, `android/` byte-identical. Gap evidence in `documentation/flutter-parity-gap-report.md`.

### Done (cont.)
- **Flutter bug sweep (FIX1–FIX7)**: dialog-context fix for the sign-out crash (root cause: caller-context pop on nested shell navigator → go_router empties matches → blank screen + `logout()` never ran, leaving the server session alive); nested-shell test harness replaces the flat-router test that hid it; profile gained a real back path (tab switching is local-state, stackless landings get a fallback back arrow) and lost the duplicate floating pills (Assistant moved to the AppBar); student dashboard gained **My classes** (max 4 + View all, officer chips, rate bars) with a `/student/subjects` list route; gate explainer now tells wiped-device students how the seat is freed; faculty gained a ShellRoute bottom nav (Dashboard · Subjects · Sessions · Disputes) + More sheet with designation-gated consoles; date-bound month test made clock-injectable and off-schedule sessions plot instead of crashing; remaining caller-context dialog pops converted (profile unregister, assistant delete, admin user sheet). Verified: `flutter analyze` 0 · **620/620 tests** · debug APK builds · `android/` byte-identical.

### Done (cont.)
- **Flutter device-bug round 2 (six fixes)**: roster deserialization crash — `GET /sections/:id/students` omits `role`, Flutter `User.role` was a required cast → `Null is not a subtype of String` on BOTH section detail and session cockpit (plus a latent global-search site); fixed via `@Default(UserRole.student)` + regenerated freezed/json (unknown wire values still fail loud) and a `models_contract_test` with recorded backend serializer snapshots (roster row, `presentSection` ±course, Session `present()` in_person/online, AttendanceRecord nullables). Course picker rebuilt as a stateful sheet — 65% height cap (`showCampusBottomSheet(maxHeight:)` global), live code/name search, group headers, manual path always reachable. Student schedule sliver crash died via `ValueKey(_view)` + hoisting the month watches to screen level (both branches plain widgets). New shared `core/widgets/`: `campus_month_cell.dart` (faculty 54px geometry, maroon-today fill, `+N` dot overflow; consumed by both faculty + student grids with per-scope dot palettes) and `campus_bottom_nav.dart` (full-width flat bar, hairline top, gold edge indicator; both shells consume; faculty floating-box styling deleted). Officer permission staleness: `studentSectionDetail/SessionDetail` providers now `autoDispose` + screens invalidate on init, tri-state `OfficerPermissionCheck` (authorized/denied/errored) with a "couldn't verify — tap to retry" banner instead of fake denial. Verified: analyze 0 · **663/663 tests** · android byte-identical. Suggested backend one-liner (owner's call, not shipped): add `role: 'student'` to the roster row map in `sections.service.ts:238-241`.

### Done (cont.)
- **Flutter device-bug sweep 2 (SW-1–SW-7)**: admin console gained a shared `CampusBottomNav` shell (per-designation items from `adminSectionsFor`, popup overflow, registrar popup-only); profile lost the duplicate Notifications tab (bell/`?tab=notifications` now push the notification center with a back arrow); assistant gained stackless-back fallback; scanner manual-token/PIN dialogs now own their controllers in `State` (fixes the `_dependents.isEmpty` crash caused by disposing a `TextEditingController` while the dialog exit transition was still mounted — proven red→green by a new widget test) and the confirm label is `SUBMIT CHECK-IN TOKEN`; offline signature failures now distinguish a missing cached teacher key ("Reconnect once and run Prepare for offline class") from a bad signature, readiness checks `hasVerifiableKeys` (32-byte b64url) and shows `KEY MISSING — PREPARE ONLINE AGAIN`, prep records a `teacher_key` failure, and a TS(tweetnacl)→Dart fixture test pins the crypto math; offline banner extracted to a provider and the scanner header pads the strip. Verified: analyze 0 · **710/710 tests** · debug APK built · `android/` untouched.

### Done (cont.)
- **Defense-Day Bugfix Plan executed (`plan/defense-day-bugfix-plan.md`, DD-1–DD-6, 60 findings):**
  - **Flutter offline engine (DD-F1–F4, F9, F16, F19–F21)**: drift schema v3 adds `inputChannel` + `locationCapturedAt` with an idempotent v2→v3 migration (v1→v3 in one open); the replay payload is now byte-parity with the live `POST /attendance/scan` body, so the backend `missingCoreEvidence` gate no longer stamps every replay `disputed / missing_scan_evidence`; in-person rows carry the trusted fix timestamp while online stays location-free (RA 10173). Disputed receipts reconcile to new `AttendanceSyncStatus.confirmedFlagged` (+`SyncDrainReport.flagged`, "synced — flagged for instructor review" copy, panel renders them distinctly with no retry). 4xx classification terminalizes only `{400, 409, 422}`; 403 privacy-consent (notice-version bump), 404, 405 and 413 release the claimed rows to retryable with backoff — a consent bump can no longer destroy up to 25 queued check-ins. In-flight drains are keyed per owner (a foreign future is never joined; `ownerChanged` has honest copy), `retryOne` awaits then re-drains, the staleness tolerance applies only to the clock-ahead side, and prep steps catch `on Object`.
  - **Flutter faculty/scan UX (DD-F5–F18)**: schedule day/event sheets own their context (no caller-context pop); dispute override clamped to present/late/absent; cockpit ticker stored + cancelled + visibility-gated; cockpit realtime self-heals with capped backoff, never overlapping sockets, and re-reads the token on every connect (`setAuthFn`); at-risk gained mounted guards + `on Object`; end-of-session summary separates disputed/excused buckets; torch state reads from the controller; Restore & replay triggers a drain; month fetch falls back to cache with a retry banner; notification realtime is guarded.
  - **Dispute-reason contract (DD-C3)**: `missing_scan_evidence` **and** `implausible_client_timestamp` added to the shared union, the Dart enum, and both clients' label/icon maps, with unknown-value fallbacks — a wire value can no longer crash the web Disputes page (\"Element type is invalid\") or blank the Flutter disputes list (`UnknownApiValue`).
  - **Web offline engine (DD-W1–W4, W24–W26, DD-C4)**: offline window/`present`/`late` decisions use the cached `/health` offset and fail closed when it is absent; the accuracy policy mirrors the server (500 m); the not-synced check precedes signature verification; terminal results delete the phantom cached row; drain-on-mount with capped backoff that continues past retryable rows; `logout()` is queue-preserving by default with `requestUserLogout()` prompting when rows are pending (all user-initiated handlers wired; programmatic/replaced-session termination never wipes); service worker **v2** caches only `/api/health` behind a credential guard and answers `CLEAR_API_CACHE` on logout/account switch; `EditableAttendanceStatus`/`ResolvableAttendanceStatus` narrow the client contract to the backend DTO allowlists.
  - **Web pages (DD-W5–W23, W27, W28)**: one shared `useRunMutation` (in-flight dedupe + notification + per-action busy) across ~20 mutations; every init/fetch chain ends in a rendered error state with retry instead of a permanent spinner, a blank `return null`, or a silent empty list; search debounced 300 ms behind a monotonic guard; settings use `Promise.allSettled` per key; cockpit back link replaces `router.back()`; manual records send nullable coordinates; `deriveSessionStatus` drives badges and `STATUS_CYCLE` includes `incomplete`; the session-create duplicate check is sequenced (a stale response can no longer disable submit); the kiosk applies per-record status deltas.
  - **Backend (DD-C1, DD-C2, DD-B1–DD-B7)**: scan-armed offline activation now writes `autoEndAt`, so the cron ends the session and resolves the roster instead of leaving every row `pending` forever; offline online check-outs replayed after close land `delayed_offline_sync` instead of `checkpoint_not_armed`; disputes stamp `disputePreviousStatus` (migration `20261112120000_dispute_previous_status`) so `reject` restores `late`/`present` rather than forcing `absent`; new `common/utils/attendance-rate.ts` is the single source of truth for at-risk, `/me/standing`, the class-record grid and the CHED notice (denominator includes `incomplete`); offline clock-behind replays land `disputed / implausible_client_timestamp`; `UpdateSectionDto` validates weekday + `HH:mm`; a manual `pending` is rejected at the DTO; department scope is case-insensitive in every admin-scope fragment; `GET /reports/export` accepts `department` with the reports-list scope rule; roster rows carry `role: 'student'`.
  - **Verification**: shared **202 / 18 files**, backend **1059 / 84 suites**, web **502 / 76 files**, Flutter **749**; backend `typecheck` + `lint:check` + `format:check` + `prisma validate`/`generate`, frontend `tsc --noEmit` + eslint (0 problems) + `next build`, `dart format lib test` (369 files, 0 changed) + `flutter analyze` 0, and root `pnpm build` all clean. `android/` is untouched. DB-level behaviour was subsequently verified against a real Postgres (see the live-verification bullet below); the Flutter app was not run against a backend (no device attached).
  - Note: the drift "`AppDatabase` created multiple times" warning in `test/router/app_router_test.dart` is a pre-existing test-harness artifact (the provider is a singleton per container and closes via `ref.onDispose`), not a leak.
  - **Live verification (local Docker stack, 2026-11-12)**: the compose stack was rebuilt and brought up (postgres/redis/migrate/seed/backend/frontend healthy); migration `20261112120000_dispute_previous_status` applied against real Postgres (**27 applied**) and the `disputePreviousStatus` enum column exists. A 27-check API smoke against the running server passed 27/27 — roster `role`, section PATCH 400s for `day:"Funday"` and `"9:00"` (valid body still 200), `GET /reports/export?department=CCIS` 200 with rows, the full dispute flow (file → `disputed` + stamped previous status → teacher `reject` → restored `late`, not `absent`), `/me/standing` vs `/attendance/at-risk` agreeing on rate **and** status with one `incomplete`, and the auto-end cron ending a seeded session with 13 pending rows leaving **0 pending** (resolved `absent`). Running the full Chromium E2E file set exposed **five failures, all triaged to test/env causes rather than product regressions**: two were pre-existing spec bugs (`section-session-fixes.spec.ts` never authenticated its Playwright `request` context; its bulk assertion assumed 2027 rows appear on page 1 of the now-paginated list), one pinned the old 3-state `STATUS_CYCLE` that DD-W23 intentionally extended to four, one was data pollution from the smoke script, and one was the hash-chain backfill never running from the seed (Deviation 8) — after repairing the specs, scoping the assertion with `?sectionId=`, resetting the volume, and running the backfill, the previously-failing tests pass.
  - **Ledger truth + residual E2E fixes (same day, follow-up wave)**: the seed now chains history — `backfillAttendanceLedger(prisma)` is exported and awaited at the end of `prisma/seed.ts`, so a fresh volume logs "Attendance ledger backfill: 2 sessions inspected, 9 rows chained" and verifies **9/9 hashed** with no manual step. `LedgerVerifyResult` gained `status: 'verified' | 'broken' | 'insufficient_data'` + `unhashedRecords` (optional for the read-only RN fixtures); `verify` now returns `insufficient_data` with `verified: false` instead of claiming integrity over zero checked rows, and web + Flutter render three distinct banner states. **A real chain-corruption bug was found by the E2E run**: `resolution.ts` (both status matrices) and `sessions.service.ts` (expired activation) rewrote `timestamp` when collapsing `pending` → `absent`, and `timestamp` is part of the hash preimage while `appendLedger` is a no-op once hashed — so *every session ended with unscanned students silently broke its own chain*. All three paths now preserve the timestamp (the session's `endedAt` records resolution time) and the three specs that pinned the old shape were re-pinned. Playwright isolation was fixed at the cause: `student.spec.ts` logged a disposable student into the **same browser context**, replacing the cookie so teardown could only revoke the disposable session and the seeded student's row survived the file, poisoning later unidentified logins with `403 active_session_elsewhere`; new `revokeBrowserSession(page)` is called before every in-context account switch and `apiLoginStudent` uses a stable `web-e2e-api-context` device id with a one-shot self-heal. Backend after the fixes: **1063 tests / 85 suites, all passing**; `android/app/(faculty)/disputes.tsx` gained the two new `DisputeReason` entries so the RN reference app typechecks again.
  - **The app's first E2E layer (`polycheck_mobile/integration_test/`)**: `integration_test` SDK package only (no new pub deps), a `--dart-define` base URL (default `http://10.0.2.2:4000/api`), disposable teacher/student/section/session fixtures, a `ProviderContainer` wired to the real drift DB + real API client, and a guard that fails if the app client and harness target different backends. **4/4 tests pass on `emulator-5554` against the live stack**: (1) offline in-person scan — teacher signs a token locally with the app's Ed25519 key, student scans with the outage simulator armed, row lands in the encrypted Drift queue carrying `inputChannel` + `locationCapturedAt`, disarm → real `SyncEngine` drain → **server row `status: present`** with real coordinates (proving DD-F1/F2 end to end); (2) authoritative sign-out preserves the queue and owner keys then drains to `present`, while the explicit user sign-out purges; (3) portal login with a disposable student lands on the dashboard. Runbook: `polycheck_mobile/INTEGRATION_TESTS.md`. Two `lib/` bugs were fixed on the way: `sync_lifecycle_binder.dart` read `ref` inside `State.dispose()` (Riverpod 3 throws on any teardown with `bootstrap: true`) — the monitor is now captured in `initState` and stopped from the field; and `test/features/student/officer_permission_test.dart` was a **time bomb** (its only fixture hardcoded `expiresAt: 2026-11-11T18:00:00Z`, so four "authorized" cases flipped to `denied` the moment that instant passed) — now relative to `now`.
  - **Final full gates after all of the above**: Chromium E2E **121 passed / 0 failed / 5 skipped** over 126 tests (every previously red spec green, including F9 on a fresh 9/9-chained ledger); backend **1063 / 85 suites**; shared **202 / 18**; frontend `tsc --noEmit` + eslint clean; Flutter `dart format` 377 files 0 changed + `flutter analyze` 0 + **4/4 device integration tests**; root `pnpm build` 3/3.


### Done (cont.)
- **Ingestion Gateway Multi-Core Scaling (`plan/ingest-gateway-scaling-plan.md`, executed 2026-11-14)**:
  - **Root cause found by profiling**: `tweetnacl`'s pure-JS Ed25519 verify costs ~16 ms of CPU per token (V8 profile: >90 % of sampled CPU), which — not only single-core scheduling — explains the baseline p50 1.65 s / 13.11 % timeouts at 15 s. New Node-only entry `@polycheck/shared/token-node` (`shared/src/utils/token-node.ts`) verifies the same token format with `node:crypto` + a cached SPKI KeyObject (~0.1 ms); the gateway scan path **and** the drainer's authoritative re-verify use it. `signQRToken` (tweetnacl) stays the signing path; the browser-safe shared root never re-exports the Node entry; a parity test signs with tweetnacl and verifies natively. The NestJS backend still uses the shared tweetnacl `verifyQRToken` (same optimization available later, not on this hot path).
  - **Roles + cluster**: `INGEST_ROLE=all|http|drain` (default `all` = previous behaviour). Role `http` runs a `node:cluster` primary that forks `INGEST_HTTP_WORKERS` (compose default 4) on the shared listening handle, respawns crashed workers (10 exits/60 s crash-loop guard), forwards SIGTERM, and aggregates worker metrics over IPC on `INGEST_METRICS_PORT` 4003. Compose now has `ingest` (http) + `ingest-drain` (single instance, `INGEST_CONSUMER_NAME: ingest-drain`, own `/health/ready` + `/metrics` on 4002) in both local and coolify files; `Dockerfile.ingest` unchanged.
  - **Stream lifecycle (drainer-owned)**: producers never trim (a backlog > cap would evict accepted-but-unwritten scans). The drainer trims on every tick (self-throttled 30 s): `XTRIM MAXLEN ~ 50000` when the PEL is empty, `XTRIM MINID <oldest pending>` when it is not, looping up to 20 rounds because Redis approximate trims are chunked (~10k/call) — an idle pass converged 100,003 → 50,002. `ingest_buffer_depth` now reports pending (XPENDING; true backlog) and `ingest_stream_length` reports XLEN; backpressure and `/health/ready` gate on pending. `XAUTOCLAIM` (30 s idle) at startup and on idle ticks reclaims entries stranded by dead consumers; restart replays its own PEL. Fixed the old `oldestPendingAgeSeconds` parsing bug (lag was permanently 0).
  - **Drainer throughput**: one multi-row `INSERT … ON CONFLICT DO NOTHING` + one batched `UPDATE … FROM (VALUES)` claim per session inside the same `pg_advisory_xact_lock` transaction (was ~4 ms/scan of per-row round trips); hashes computed sequentially in stream order, `createdAt` strictly increasing so the head read is deterministic, row-count mismatch rolls back and retries (fail closed); distinct sessions commit with bounded concurrency ≤ 4.
  - **Keep-alive**: Fastify has no `headersTimeout` option; server now sets `keepAliveTimeout: 72_000` explicitly and `server.headersTimeout = 73_000` (must exceed keep-alive; nginx upstream idle is 65 s).
  - **Verification**: ingest **69 tests / 8 files**, shared **202 / 18**, contract gate OK, typechecks clean. Live stack: `/health/ready` `{redis,buffer,lag}` = ok and drainer `{redis,drainer,writes}` = ok; `e2e-smoke.mjs` **17/17**; ledger verify `verified: true` (45,752 records, 0 broken); k6 200-VU cold-cache runs: **10k → p50 58–66 ms / p95 104–124 ms / 0 % failed / 3,112 rps**; **50k → median 48.9 ms / p95 79.2 ms / 0 % failed / 3,903 rps** (baseline: p50 1.65 s, 13.11 % timeouts, ~121 rps); `ingest_drain_failures_total` 0 throughout; stream idle at XLEN 50,002, pending 0. Rollback = `INGEST_ROLE=all` (single process) or dropping the `gateway` profile.

### Done (cont.)
- **Ingestion gateway hardening follow-up (same day)**:
  - **Writer integration suite**: `services/ingest/test/writer.integration.test.ts` — six Postgres-backed cases (insert chaining in arrival order, claiming an activation-seeded pending row in place incl. `createdAt` rewrite, duplicate suppression without rewriting the earlier decision, deterministic cross-batch head, failed signature stored `disputed`/`invalid_signature` with `disputePreviousStatus='pending'`, "earlier decision wins" for a resolved seed). Runs only when `DATABASE_URL` is set (CI verify job provides one with migrations) and skips otherwise; random fixture ids + `afterAll` cleanup.
  - **One head predicate**: `LedgerService.appendLedger` selects the session head by `(createdAt DESC, id DESC)` — the same rule as the drainer writer — instead of `(timestamp DESC, id DESC)`. `createdAt` is the write-order proxy; scan timestamps are payload (offline replays can arrive out of order). Ledger spec re-pinned; residual no-chain-position-column caveat documented in code (verification only requires each `prevHash` to reference an existing row).
  - **Backend native verification**: `scan-validator.service.ts` (every scan/sync), `attendance.service.ts` (offline activation), `sessions.service.ts` (activation token) and `attendance-forensics.service.ts` (dispute timeline) now call `verifyQRTokenNative`; specs rebind their mocks to the new entry. tweetnacl remains for web/Android and the root shared export.
  - **Backpressure tuning**: local compose `INGEST_MAX_BUFFER` default 150000 → 45000 (just below the 50k stream cap) now that the gauge measures pending (XPENDING), not retained XLEN.
  - **Verification**: ingest **75/75** (69 + 6 integration with `DATABASE_URL`; 6 skipped without), shared **202/202**, backend **1063/1063 (85 suites)**, contract gate OK; live backend scan + manual decision + ledger verify after the backend image rebuild.

### Done (cont.)
- **Two-core deployment profile + capacity-error mapping**:
  - **Sizing** (`docker-compose.local.yml`, all env-overridable): `INGEST_HTTP_WORKERS` 4 → **1**, `INGEST_CLUSTER_ENABLED` → **false**, `UV_THREADPOOL_SIZE` 16 → **4**, backend `connection_limit` 50 → **12**, `INGEST_DB_POOL_SIZE` 8 → **4**, and `cpus: ${SERVICE_CPU_LIMIT:-1.0}` on backend/ingest/ingest-drain so a stray run or benchmark degrades itself instead of the host. Two-container split kept (the drainer still isolates DB write latency from the HTTP loop).
  - **Capacity → 503**: `AllExceptionsFilter` maps pg-pool acquire timeouts (`timeout exceeded when trying to connect`, `Connection terminated due to connection timeout`) and Prisma `P2024` to **503 `database_busy`** with `retry-after: 5` + `retryAfterSeconds: 5`; a genuine outage (`Connection terminated unexpectedly`, `connection refused`) intentionally stays a 500 so it alerts. Four regression tests added (mapping ×3, non-mapping ×1).
  - **Login decision**: bcrypt cost 12 retained by explicit product call — ~400 ms/login, core-bound (~15–20 admitted logins/s/instance), 2,000 students ≈ 2 minutes if perfectly synchronized. Levers if that changes: cost 10 or more cores, not replicas on 2 cores.
  - **Verification**: backend **1067 tests / 85 suites** pass, typecheck clean, compose config valid, stack recreated at the new sizing with all three health probes green.
