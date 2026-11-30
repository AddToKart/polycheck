# Room reservations, online meetings and the subject picker

Executed 2026-11-30 on web and Flutter. Owner-approved choices: reservations cannot be overridden, no
automatic no-show cancelling, a "Join class" button for students, and approval for professor-created
subjects.

## Why

- **A room showed free during class.** Clash and availability checks skipped ended classes, and PolyCheck
  ends an in-person class when attendance closes (QR validity plus grace, often about 20 minutes in).
- **Two professors could book one room** by saving at the same moment: nothing locked the room.
- A room clash reply never carried its `conflicts` list (the error filter dropped it).
- A meeting link typed on a face-to-face class printed on the monthly form beside "Face to face".
- The faculty "Create Subject" page listed the whole catalog.

## Rules

| Term | Meaning |
| --- | --- |
| Holds the room | `roomReserved` and not `roomReleasedAt`. Nobody else can book over it, ended or not. |
| Occupied | A started class, until its scheduled end or release. Started early counts only while live. |
| Reserved | The booked time of a class that has not started. |
| Available | Neither. |
| Inactive | Switched off by the administrator. |

- Face-to-face classes in a catalog room reserve it unless `reserveRoom: false`. Typed rooms cannot be
  reserved. A section never clashes with itself. Back-to-back times do not overlap.
- Every booking write (`create`, `bulk`, `reschedule`, reserve) runs in a transaction that first takes
  `pg_advisory_xact_lock('room-booking:<roomId>')`.
- `allowRoomOverlap` is accepted and ignored, so APK 1.1.9 keeps working; its "Use anyway" now returns the
  409 with a message that names who has the room.
- `PATCH /sessions/:id/room-reservation {reserved}`: the professor releases or reserves again; the
  institution super admin can only cancel (the professor is notified, `admin.room.reservation_cancelled`).
- `GET /rooms/status` and `GET /rooms/:id/schedule?date=` serve the room list.
- `ROOM_CONFLICT_ENFORCEMENT=false` still turns refusals off.

## Online meetings

- Meeting link and platform are set when the class is created (single or recurring) or later in Class
  details, also before class. A known link names its platform (`shared/src/utils/meeting.ts`, mirrored in
  `core/utils/meeting.dart`).
- Class replies include the link **only for online classes**; `activities` and `teachingStrategy` stay
  behind the monitoring-form routes.
- Face to face prints N/A. `Session.heldOnline` relabels a face-to-face record (for example an imported
  one) only when no student checked in; attendance is untouched.
- The section-wide "usual meeting" fields are gone from both clients. A value saved by 1.1.9 is still
  honoured and shown with a Remove button.

## Subjects

- `Subject.approvedAt`: null while a professor's subject waits. Its creator can use it at once; others do
  not see it in the catalog, cannot open it, and cannot create a section under it.
- `POST /subjects/:id/approve` (institution super admin). To refuse one, archive or delete it.
- Professors get an "Add a subject" page: **From catalog** (search, All / My subjects, 10 a page) and
  **Create new** (warns when the code exists). The app's picker matches. Rooms and the app's admin subject
  list are paged too.

## Migration `20261130180000_room_reservations_subject_approval`

Additive and safe to rerun. Existing subjects are backfilled as approved (only when the column is added).
Face-to-face classes from today on with a catalog room become reserved; where two already overlap, only the
older one.

## Deploy order

Server first (migrate, then backend and ingest), then the web app, then a new APK. APK 1.1.9 keeps working;
it shows no Join class button, no reservation controls and the old subject list.

## Not done

- Reservations are not cancelled automatically for no-shows.
- The president's create-class screen has no reserve switch (its class reserves a matching catalog room).
- Weekly section schedules do not reserve rooms; only classes do.
