# PolyCheck Re-evaluation Plan: Admin Schedules, Filters and UI

**Status:** planned 2026-11-30. **Sections 5, 6 and 7 were executed on 2026-11-30 and 2026-12-01** on the local
branch `feat/monitoring-reevaluation`. Nothing is deployed. Section 9 is not part of this execution. The
campus has not confirmed the flow or the file (section 3 is still open), so the switch is **off** by default.

### Where the build differs from the plan

- **Disputes have no "reported by student or by the system" filter.** The system reuses the student's reason
  names, so the two cannot be told apart reliably. Filtering is by reason.
- **Disputes and excuses open on all terms,** not the current one, so older pending work is never hidden.
- **The app's excuse tabs are Pending and Resolved** (as on the website). Each card still says Approved or
  Rejected.
- **There is no "This term" date choice.** The term filter does that. The app's history keeps Last 7 days and
  Last 30 days.
- **Department filters were kept** (under More filters, only when there is more than one) instead of removed.
- **The admin home lists the classes running now.** This replaces the earlier rule that the administrator
  console shows no classroom feeds. The console is still read-only for classes.
- **"Free on a chosen date and time" for rooms** (P3) was not built.

### Still open before the re-evaluation

New "before" screenshots (only "after" ones were taken), the demonstration video, a new APK, a real-phone
check, and the owner's approval to deploy. Deploy the server (with its migration) before or with the website.

| Part | Sections | Waits for admin data? |
|---|---|---|
| Admin-managed class schedules | 1 to 5 | Yes, confirm the flow and the file first |
| Filtering system | 6 | No |
| UI and user experience | 7 | No |

## 1. Why

The system evaluation failed on the super admin and professor flow. As reported by the developer, the
evaluator said:

- PolyCheck is becoming a scheduling system instead of a monitoring system.
- They want to see how the campus works: the administrator handles professors, subjects, sections and
  schedules.
- Rooms can stay, only for monitoring whether a room is available.
- Some professors swap classrooms with each other.
- Filters are almost non-existent.
- The UI is messy and the user experience failed in many places.

**Principle:** planning the schedule stays with the administrator, outside PolyCheck. PolyCheck receives
the finished schedule and monitors classes.

Today it is the other way around: only professors can create sections and their timetables
(`sections.controller.ts`, `@Roles('teacher')`), and the super admin can only view them.

## 2. What we know

### Confirmed by the developer

- At PUP Santa Maria the administrator handles professors, subjects, sections and schedules.
- A professor can handle several subjects and sections.
- A subject and section belong to **one** professor. Professors can share a subject only with different
  sections.
- **One schedule file per professor.** This matches PUP's process.
- A class can meet twice a week, with different times. One PUPSIS student-view line reads
  `BSIT-SM 4-1 - T/S 06:00PM-08:00PM/02:00PM-05:00PM`, followed by the professor's name. Do not copy the
  real name into the repository.

### Our assumptions (not confirmed)

- Days and times pair in order: `T` goes with the first time and `S` with the second.
- `T` is Tuesday and `S` is Saturday. The codes `M`, `W`, `TH`, `F` and `SUN` are guesses.
- A class meets at most twice a week.
- The Excel layout is **ours**. We have not seen the administrator's file, and it is not a PUP form.

## 3. Still to gather

Add answers and samples here. Remove names and student numbers from any sample.

| Item | Why it matters | Answer |
|---|---|---|
| Is this the admin flow the evaluator wants to see? | Check before building | |
| The PUPSIS headings above `2.0`, `3.0`, `3.0` | Their meaning is unknown. 2.0 + 3.0 equals the 5 scheduled hours, so they may be lecture and lab hours | |
| What the `1 -` before `BSIT-SM 4-1` means | Left out of the template | |
| All day codes PUPSIS uses | Reading and showing schedules | |
| Can a class meet three or more times a week? | The template holds two | |
| Does the admin's schedule include rooms? | The student-view line shows none | |
| Does `SM` need to be kept in the section name? | See section 5.3 | |
| Semester names the campus uses | Matching classes between uploads | |
| What happens when a schedule or professor changes mid-semester? | Update rules | |
| Who provides student class lists? | Today the professor imports them | |
| What the admin checks when monitoring, and what is reported each month | The later admin dashboard | |
| One page of the admin's own schedule file, if possible | May change the import layout | |
| Which screens did the evaluator find messy or hard to use? | Fix those first | |
| What does the admin or evaluator need to filter by? | Check the table in section 6.3 | |
| Who decides which term is current? | The default for the term filter | |

## 4. The flow

Admin chooses a professor → downloads the template → fills in the schedule → uploads it → checks the
preview → saves → the professor sees the assigned classes.

For a small change, the admin can edit on the website without uploading again.

## 5. This execution

### 5.1 Template

- Starting point: `documentation/templates/professor-schedule-template-v2.xlsx` (sample:
  `professor-schedule-sample-v2.xlsx`). The two files without `-v2` are old and can be deleted.
- One row per class, with up to two meetings. Each meeting has a day, start, end and optional room.
- Fixed positions on the `Class schedule` sheet: `C3` professor (`LAST, FIRST`), `C4` email (optional),
  `C5` school year, `C6` semester. Class rows are 10 to 27 (18 classes), columns `A` to `K`. Column `L`
  is a formula for people to compare with PUPSIS, and the upload ignores it.
- Change before use: make the semester and school year match the names the app already uses
  (`1st Semester AY 2026-2027`, `2nd Semester ...`, `Summer ...`), with a list in the cell. The seed data
  also uses `First Semester, AY 2026-2027`, so matching must treat both the same.
- The first version downloads this **blank** file. The admin picks the professor on the website.
  Pre-filled downloads come later.

### 5.2 Shared contract

- Types, validation and `ApiClient` methods for schedule preview and save, mirrored in Dart only where
  the app needs them.
- The template has two columns each named `Day`, `Start time` and so on, so read it by position, not
  with the student-list column matching. The existing browser reader is
  `frontend/src/lib/import/spreadsheet-parser.ts`.
- Test how it reads Excel time cells using the real template file.

### 5.3 Server

Follow the student import pattern: the browser reads the file, the server checks the rows, and saving is
tied to the previewed content. The server alone decides what is blocked.

- **Access:** institution super admin only. Department admins stay read-only, as with the subject
  catalog.
- **Professor:** the admin selects an active professor account. If the file has an email, it must match.
  A different name only warns.
- **Class identity:** subject, course, section and semester. It maps to one existing `Section` row, and
  each meeting maps to a `ScheduleDay`.
- **Subject:** match the code among active subjects, ignoring capitals and extra spaces. A missing one is
  created as approved. A different title warns and keeps the catalog title.
- **Course and section:** split `BSIT-SM 4-1` into course `BSIT` and section `4-1`, using the shared
  course catalog. An unknown course blocks the row. Dropping `SM` is a proposal (see section 3).
- **Rooms:** optional. A room matching the room list is linked; other text is kept as typed.
  `Section.room` is a required column today, so a blank room must be handled and checked on every
  screen that shows it.
- **Safe saving:** check ownership again while saving, inside one transaction with a lock, so two uploads
  cannot give the same class to two professors.
- **Audit:** record who uploaded, for which professor, and the counts of added and changed classes.

| Situation | Result |
|---|---|
| Required detail missing or invalid, or a class length outside 15 minutes to 12 hours | Blocked |
| The same class twice in one file | Blocked |
| The class already belongs to another professor | Blocked; show who has it |
| File email does not match the selected professor | Blocked |
| The professor has overlapping meetings | Warning |
| Two classes in the same room at the same time | Warning |
| A class the professor already created that matches a row | Update it; show the changes in the preview |

**Uploading again:** show classes as added, changed, unchanged or missing from the file. A missing class
is **never** deleted automatically. Changing a timetable does not rewrite classes already held or
scheduled, or their attendance.

**Not in this execution:** moving a class to a different professor. Block it with a clear message. The
admin can remove a wrongly assigned class only if it has no class history (the existing rule).

### 5.4 Admin website

A new super admin page, **Class Schedules**:

- Choose a professor and see their classes and weekly schedule.
- Download the blank template, upload a file, preview it and save.
- Add or edit a class by hand, with the same checks as upload.
- Remove a class that has no class history.

Admin editing is **website only** (it is an admin office task).

Build this page with the filter and page standards in sections 6 and 7. Filters: term, professor, course,
section, subject, day and room.

### 5.5 Professor, website and app

- Show assigned classes and the official schedule, read-only.
- Remove the options to create, edit or delete sections and to add a subject.
- Keep student lists and class list import, enrollment codes, officers, and creating or starting class
  meetings. The create-session form already fills in from the section timetable.
- With no assignments, show: "Your administrator has not assigned classes yet."

### 5.6 Switch

Add a setting such as `admin_managed_schedules`:

- **On:** the server refuses professor section creation, editing and deletion, and professor subject
  creation, with a clear message. Hiding buttons alone is not enough, because installed apps still show
  them.
- **Off:** today's behaviour.
- Proposed: **off** when first deployed, then the admin turns it on after checking the uploads.

Existing sections, classes and attendance stay as they are in both cases.

### 5.7 Order of work

1. Template fix and shared contract
2. Server preview and save, with tests
3. Admin page: upload, preview, save
4. Admin manual add, edit and remove
5. The switch, then professor read-only screens on web and app
6. Full checks

### 5.8 Done when

- An admin can upload a file for one professor with several subjects and sections, including a class that
  meets twice, and the professor sees exactly those classes on web and app.
- A second professor cannot be given the same subject, course, section and semester, including when two
  uploads happen at once.
- Uploading the same file again changes nothing. Uploading a changed file shows the changes first and
  keeps all attendance.
- With the switch on, a professor cannot create or edit sections, including from an older app.
- With the switch off, existing behaviour is unchanged.
- Server, website, shared and Flutter tests pass; typecheck, lint, format and analyze are clean; the flow
  is walked through on the local stack. Test data uses made-up names only.

### 5.9 Also update

- `AGENTS.md`: it says super admins must not create or change sections.
- `backend/src/common/authorization-policy.spec.ts`, which enforces those roles.

## 6. Filtering system

### 6.1 What is wrong today

Checked in the code and in website and app screenshots taken with made-up demo data (1440 x 810 browser
window). Not every screen was checked.

- Filters exist on many screens, but each is laid out differently, so they are hard to find and learn.
- **Class sessions:** eight controls and Clear all wrap unevenly. Status buttons break into two lines, From
  and To sit on different rows, and Per page is mixed in with the filters.
- **Admin reports:** seven filters fill most of the first screen before any result.
- **No term or semester filter** was found on the list screens. On the professor dashboard, **This
  semester** is really the last 120 days.
- **At-risk list, a real fault:** the website and app ask for 50 rows, the server maximum, where a row is
  one student in one class. Search and sort work only on the rows received, so a student outside them
  cannot be found. The server sends the highest risk first, so lower-risk rows are dropped first, but
  at-risk students would be dropped too if there were more than 50 such rows.
- Other lists also have maximums: disputes 200, excuses 500, raw attendance records 1,000. Filtering only
  what was loaded could hide older matches.
- The website schedule calendar has no filters.
- The class section student list has a search box; no other student filter was found.
- Users filters by a **typed department**, and admin reports also offer Department. Courses are what this
  campus uses.
- The app's student history has status and date buttons only, with no subject filter or search. The status
  buttons run off the screen.
- The app has a shared filter control on professor lists, while admin screens and student history use
  their own.
- Sessions, attendance, disputes, excuses, subjects and rooms use the shared web address filter helper.
  Admin reports, users, audit log, issue reports and at-risk do not.

### 6.2 One filter pattern everywhere

Order on every list screen: **status tabs → search and main filters → active filters → result count and
sort → list → pages**.

| Rule | Detail |
|---|---|
| One filter row | A wide search box, up to three main filters and **More filters** with a count. One line on a laptop screen |
| More filters | A side panel on the website, a bottom sheet on phones |
| Status | One line of tabs with counts, scrollable on phones with a visible hint |
| Dates | One **Date** control: Today, This week, This month, This term, Custom. From and To show only for Custom |
| Term | Defaults to the current term, with earlier terms and All terms |
| Linked choices | Course and subject narrow the section list. A choice that no longer fits is cleared |
| Long lists | Professor, subject, section and student choices can be typed to search |
| Active filters | Removable labels, such as `Course: BSIT ×`, and **Clear all**, shown only when filters are on |
| Results | "12 of 34 classes". Sort sits here; page size sits with the page buttons |
| Nothing found | Name the filters in use and offer to clear them. Different from "no records yet" |
| Remembered | Website filters stay in the page address after refresh and Back. The app keeps them after opening an item and returning |
| Export | Downloads **all matching results**, not only the visible page, and lists the filters used. Fixed forms, such as the monitoring forms, keep their own choices |
| Complete results | When a list has a maximum, the server must search, filter, sort, count and page it |
| Permissions | Filters only narrow what the account may already see. The server enforces this |
| Loading | Keep the current rows while updating, and ignore late replies from older searches |

### 6.3 Filters per screen

"Main" shows in the filter row. "More" is in the panel. Status is shown as tabs. Every list has search.

| Screen | Main | More |
|---|---|---|
| Class sessions | Term, section, date; status tabs | Subject, course, mode (face to face or online), room |
| Attendance log | Term, section, date | Subject, course, attendance status, below the required rate |
| Disputes | Section, date; pending or resolved tabs | Term, subject, reason, reported by student or flagged by system |
| Excuses | Section, date; pending or resolved tabs | Term, subject, reason, has evidence |
| At-risk | Term, course, section; standing tabs | Subject; professor for course heads and admin |
| Subjects | Term, course; current, waiting and archived tabs | Professor (admin) |
| Section student list | Standing | Officer role, account status |
| Schedule calendar | Term, section | Subject, room, mode |
| Admin attendance reports | Term, course, date | Subject, section, professor |
| Users | Role tabs, course, status | Year level, section, awaiting activation |
| Audit log | Action type, date, result | Role of the person |
| Rooms | Status tabs, building | Free on a chosen date and time |
| Issue reports | Category, severity; status tabs | Role, date |
| Student history | Subject, date; status tabs | Term |

The Rooms screen's status tabs with counts are the best starting example. **Free on a chosen date and
time** must follow whatever room monitoring decides (section 9), and must not turn into booking.

Remove the department filters once course filtering covers them, and check course-head and registrar
access first (`COURSE_SCOPE_MODE`).

### 6.4 Build

1. Shared definitions for filter options, date choices and paged results with a total.
2. A term list: match the different spellings of each semester name (section 5.1) and choose how the
   current term is set. Until schedules are imported, take terms from existing sections.
3. Server filtering and paging. Start with **at-risk**, then disputes, excuses, attendance records, users
   (course, year, section) and audit log. Check other lists' limits as each screen is changed.
4. Website: extend `FilterBar`, `ListControls` and `useUrlFilters` instead of adding another system.
5. App: extend `ListControls`, then use it on admin screens and student history.
6. Tests: filters combined, a match beyond the first 50 rows, permissions, refresh and Back, export
   matching the filters, and phone width.

App versions already installed must keep working with the changed server replies.

## 7. UI and user experience

### 7.1 Design rules we keep

This is a clean-up, not a new look.

- Maroon `#7B1113` is the main color. Gold `#FFDF00` is the accent. Deep maroon is used for dark surfaces.
- Lora for headings, DM Sans for everything else.
- Square corners, 1px borders, the existing status badge colors, and dark mode.
- The same visual language on website and app.

### 7.2 Problems found

| # | Problem | Fix |
|---|---|---|
| 1 | **DM Sans is not loaded on the website.** It is named in `globals.css`, but no font file or font link was found, so computers without it use another font. Only regular Lora is included, so bold headings are imitated by the browser | Include DM Sans and the needed Lora weights in the website itself, so they also work offline |
| 2 | **Gold text on white is hard to read** (about 1.3:1 contrast; normal text needs 4.5:1), for example the Present totals and the 76% on reports | Use gold as a fill with deep maroon text, or on dark surfaces. Never as small or key text on white |
| 3 | Very small uppercase text: about 475 uses of 8 to 10px text sizes in website code | At least 12px, body 14px, fewer all-uppercase labels. Check the digital ID separately |
| 4 | At 810px height the side menu cuts off: professors lose sight of Assistant, Profile and Search, and the admin of Settings, Profile and search. A large account block takes the space | Group the menu, shrink the account block into one row with a menu, and make scrolling obvious |
| 5 | Pages use different headers and widths. Some headings are a very large person's name | One page layout (7.3). The heading names the page |
| 6 | Summary boxes wrap and leave one alone on its own row | Fewer main numbers and a compact breakdown that fits |
| 7 | Rows are crowded with buttons. In Users, four buttons wrap and student numbers break onto two lines, so only a few people fit | One main action per row and a **More** menu. Destructive actions go in the menu and still ask for confirmation |
| 8 | Technical text is shown to users, such as `POST /api/attendance/scan`, internal IDs and IP addresses | Say "Checked in to a class". Keep technical details behind **Details** for auditing |
| 9 | Names clash: **System Reports** means attendance reports in the admin menu, and is also the issue reports page title. Teacher and Professor are mixed. Sign out says **Disconnect** | **Attendance Reports**, **Issue Reports**, **Professor**, **Sign out** |
| 10 | Dates and times vary: `21:34`, `09:24 PM`, `2026-11-23`, `11/23/2026` | One shared format, for example `Mon, Nov 30, 2026` and `9:34 PM`, in Manila time. Data files such as CSV may keep standard dates |
| 11 | Dispute history times are **8 hours behind** | Fix on the website and server, and check the app (`DisputeTimeline.tsx`, `attendance-forensics.service.ts`) |
| 12 | Issue Reports uses rounded corners | Square corners like the other screens |
| 13 | On Disputes, a subject's header shows an empty-looking maroon box, "1 records" is wrong grammar, and a website card says "Tap to review" | Readable count, correct wording and a clear **Review** button |
| 14 | In the app, header icons squeeze the page title, and on the student home the **Scan QR** button sits halfway down, below sync, credential and totals cards | Move less-used icons into a menu. Put scanning and today's class first, and make the other cards compact |

Also check, not yet confirmed: whether the dispute review buttons fit a Late record ("Keep as Present"),
and whether the app's history refreshes after a check-in.

### 7.3 One page layout and shared parts

**Header** (page name, one short line, one main button) → **tabs** → **filters** → **content** → **pages**.

Build or tidy these once, then reuse them: page header, filter bar, data table that becomes cards on
phones, row action menu, summary strip, status badge, empty, loading and error states, confirmation
dialog, and date and time formatting. Check each in light mode, dark mode and phone width, with keyboard
use and visible focus.

Forms: group related fields, show the problem beside the field, keep what was typed after an error, and
show clear progress while saving.

### 7.4 Show monitoring first

This answers the "scheduling system" feedback as much as the admin flow does.

- **Admin home:** classes happening now, room status, attendance today and requests waiting. Move account
  totals and technical activity lower.
- **Professor home:** today's classes with **Start class** or **Open**, then pending disputes and excuses,
  then students to check on. Offline sync becomes a small status unless it needs attention.
- **Student home:** scan, today's class and attendance standing.
- **Menu:** professor: Today, My classes, Requests, Tools. Admin: Monitoring, Setup, System. Designated
  roles keep their own groups.
- "Expected today but no record" numbers need the imported schedules (sections 5 and 9). Do not show
  guessed numbers.
- Review room booking and reservation wording together with the room monitoring decision.

### 7.5 Website and app

Both get the filter pattern, naming, date format and home screen order. Admin schedule editing stays
website only. Layout can differ to suit phones.

### 7.6 Priority

The deadline is December 4 to 5. **All of this plus the schedule flow may not fit.** Finish each priority
before starting the next. How P1 and the schedule flow share the time is not decided: get the evaluator's
confirmation first, and work on P1 items that do not depend on it while waiting.

| Priority | Work |
|---|---|
| **P1: before re-evaluation** | At-risk 50-row fault; dispute times; fonts, contrast and small text; names and date format; side menu; shared filter bar and page header; term filter; those standards on Class sessions, Attendance log, At-risk, Admin attendance reports and Users |
| **P2** | Other filters in 6.3; row action menus; summary strips; the three home screens; plain-language activity |
| **P3** | Remaining app polish, saved filter choices, free-room check, remaining screens |

P1 includes the app wherever it has the same screen or fault. This follows the existing rule that website
and app change together.

### 7.7 Done when

- Every changed list follows section 6.2, and search finds records beyond the first 50.
- Filters stay after refresh and Back, and an export matches the filtered results.
- DM Sans and the Lora weights load, including offline.
- Changed screens meet 4.5:1 contrast for normal text (3:1 for large text), with no text under 12px except
  where the digital ID design needs it.
- The menu is fully reachable at 1366 x 768.
- No clipped controls or sideways page scrolling at 320 to 412px wide. Wide tables may scroll inside their
  own area.
- Dates, times and names are consistent on changed screens.
- Website and Flutter tests pass, including updates for renamed labels, along with the phone-width browser
  tests.
- Before and after screenshots with made-up data are ready for the evaluator.
- The demonstration video is recorded again after the changes.

## 8. While gathering data

Room reservations from the 2026-11-30 release are **still live**. A professor can be refused a room
another professor reserved, so swapping rooms needs one of them to release it first.

Until room monitoring is built, either tell testers how to use **Release room** (or turn off **Reserve
this room**), or turn off refusals with `ROOM_CONFLICT_ENFORCEMENT=false`. The compose files do not
currently pass that variable, so it must be added to the Coolify compose file and checked on the server.
This turns off refusals only; the reservation labels remain. Not decided yet.

## 9. Next (not in this execution)

- **Room monitoring and swaps:** keep the scheduled room and the professor-reported actual room. Ask at
  **Start class**, with a **Change room** button and history. Statuses: Occupied, Expected, No class
  recorded, Inactive. Remove reservations and blocking. Two classes in one room are shown for checking.
  Decide how the check-in area follows a room change: rooms have no map location, the area is set per
  class, and offline phones may hold the old one.
- Start a class directly from today's schedule.
- Admin view of expected and recorded classes, allowing for holidays and suspensions. No record means
  "needs checking", not that the professor was absent.
- Pre-filled template download that includes the professor's current classes.
- Moving a class to another professor, keeping its history.
- Three or more meetings a week, or the administrator's own file layout.
- Remove subject approval once professors no longer add subjects.
- More items to be added.

## 10. Release notes

- Work on a separate branch. Do not push or deploy until the owner asks.
- Professor, filter and UI changes in the app need a new APK. Version 1.1.10 is built but was not uploaded
  to the download page.
- Deploy the server before or together with the website.
- Deadline: December 4 to 5, 2026.
