# Attendance Import (Excel, CSV, PDF, scans and photos)

Date: 2026-11-28. Web and Flutter. Requested after the professor's system evaluation: some students have no
phone, and teachers already keep P/L/A/E marks in their own sheets.

## Goal

A teacher uploads their own sheet for one of their sections, checks how it was understood, and PolyCheck
records the marks for the weeks they choose. Nothing is saved until the teacher confirms a preview.

## Architecture

The apps are thin. The server does all reading, guessing, matching and saving, so web and Flutter cannot
disagree.

```
file ──> POST file      (Excel/CSV/PDF read in a worker thread; scans come back as page images)
photo ─> device only    (rotate, compress, crop and cover happen on the device)
          POST read-page (AI transcription of ONE prepared image, twice, then compared)
tables ─> POST analyze   (suggested header row, columns, dates, mark meanings)
plan ───> POST preview   (matching, conflicts, problems, checksum)
plan ───> POST commit    (same checksum, one transaction)
          GET history / POST undo
```

* **Nothing uploaded is stored.** Files and images are processed in memory and dropped. The server keeps the
  file name, its SHA-256 and what changed.
* Teacher only, own section only, refused for archived subjects.

## Reading

| Input | How it is read | AI |
|---|---|---|
| `.xlsx` | `read-excel-file` | never |
| `.csv` | shared `parseCsv` rules | never |
| PDF with text | positioned text, one column per header position; a cell that cannot be placed becomes `?` | only if the teacher asks |
| Scanned PDF | pages are drawn to images | yes |
| Photo (JPEG, PNG, WebP) | stays on the device until prepared | yes |

Old `.xls`, HEIC and password-protected files are refused with what to do instead.

Limits: file 8 MB; 20 PDF pages; 10 images for AI per import; 300 rows and 80 columns per table; 60 class
meetings and 6,000 marks per import.

PDF and Excel parsing run in a worker thread with a memory cap and a timeout.

## AI reading safeguards

1. Off by default: needs `ai_assistant_enabled`, `ai_sheet_reading_enabled` and a vision model.
2. Separate settings: `ai_vision_model`, optional `ai_vision_base_url` + `ai_vision_api_key`. A different base
   URL **requires its own key**; the chat key is never sent to another host.
3. The model gets the prepared image and transcription rules only. No tools, no database, no class list.
4. The teacher acknowledges, per import, that they may send the page, and sees which host receives it.
   This is separate from the assistant terms, so APK 1.1.8 is unaffected.
5. Crop, cover and rotate before sending. The compare view shows exactly the image that was sent.
6. Two independent readings. Any cell that differs becomes `?` with both values listed. Different column
   counts reject the page. Rows found by only one reading are flagged. Both can still be wrong the same way.
7. Structure checks: row counts, ragged rows, gaps in a "No." column, and totals columns against the marks.
8. `?` blocks saving until the teacher fixes or skips it.
9. Every AI page needs "I compared this page with the image". No confidence score, no automatic saving.
10. Daily page limit per teacher (`AI_SHEET_PAGES_PER_DAY`, default 30). Failed reads are not counted.
11. Audit rows hold counts, model and host, never the image or the text.

## Recording rules

For each student and class meeting:

| Current record | Result |
|---|---|
| none | created |
| `pending` in a finished or never-started class | filled |
| same as the file | unchanged |
| different | conflict, **kept** unless the teacher chooses the file |
| `disputed`, `excused`, or an excuse waiting | locked, never changed |
| class still running, or future date | blocked |

* "Absent because they never checked in" (system absent, no scan, not set by hand) is shown separately with
  one switch to use the file for all of them. This is the no-phone case.
* Blank, `-` and `N/A` are skipped, never absent. Symbols that mean different things to different teachers
  (`/`, `X`, `1`, `0`, anything unknown) have **no default**.
* Students match by student number, then school email. A name-only match must be confirmed. Only enrolled
  students. Two rows for one student with different marks block saving.
* Every date is confirmed by the teacher. A missing class is created already finished: no QR, no location.
* Imported records have **no coordinates**, carry `importId`, and are labelled **Imported by teacher**.
  `timestamp` is the class start, so date filters stay right.
* Commit recomputes the preview inside the transaction. If anything changed meanwhile, it refuses.

## Tamper check

New rows are chained under the same per-session advisory lock as every other writer. Undo removes rows and
writes `ledger.records_removed` with the removed hashes. Verification accepts a link to a hash only when an
audited removal names it.

## Undo

Removes what the import created and restores what it changed, **only** where the record still has the imported
status and has no dispute or excuse. Anything else is kept and reported. Classes the import created are
removed when empty.

## Also fixed

Manual marking no longer copies the classroom's coordinates onto a new record.

## Will not break

* Migration only adds nullable columns, two tables and settings rows.
* API changes are additive; APK 1.1.8 ignores `importId`.
* Assistant terms, QR signing, scanning and the ingestion gateway are untouched.

## Verification

Shared, backend, web and Flutter tests; static checks; migration on real Postgres; end-to-end API run with a
stand-in AI server (import, conflicts, undo, tamper check); browser and emulator runs.
`backend/scripts/sheet-reading-accuracy.mjs` measures a real model against generated sheets and reports every
wrong cell that was **not** flagged. Real accuracy is unknown until that runs with the owner's key.

## Owner steps

1. DPO or adviser approval before turning AI reading on.
2. Publish the Privacy Policy change (landing repo).
3. Choose a vision model, enter it in Institution Settings, run the accuracy script.
4. Redeploy the server, push the web app, and build a new APK.

## Addendum: results (2026-11-28)

**Added during the build**

* Undo, and a frozen row/name column on both clients (wide sheets pushed names off screen).
* `@ReadOnlyRequest()` keeps analyze and preview out of the activity log.
* A cover drag that stops within 2% of an edge snaps to it. On the emulator, a drag starting one pixel
  inside left a column of the covered area in the picture that was sent.
* The Flutter editor keeps the picture clear of the screen edges, where a swipe means Back.

**Verified**

* Flutter 974 tests, analyze clean. Web 757, tsc and eslint clean. Shared 279.
* Backend: 1,661 passed, 1 skipped; 1 user-creation test hit its 5 s timeout in the full run and passes alone
  (56/56). Lint and types clean; Prettier flags only the 7 files it flagged before.
* Live API check against the rebuilt Linux containers: 70/70 (access rules, three file types, conflicts,
  concurrent save, undo including a later record linking to a removed one, tamper check, stand-in AI).
* Real Chromium: all checks, desktop and 390 px, including every pixel of a covered area.
* Android emulator, debug build installed beside the released app: system file picker, Excel save and undo,
  photo picker, cover, AI reading with a stand-in service, correction and save.

**Not verified**

* Real model accuracy, and whether any particular provider's model reads images.
* A physical phone and the camera capture button.
* The full Chromium E2E suite and the responsive gate were not rerun.

**Found, not changed (older app bug)**

After a pop-up dialog is opened and closed, Android Back on a faculty detail screen leaves the app. Reproduced
on the section screen (Remove from section, Cancel, Back) without using the import. Adding
`android:enableOnBackInvokedCallback="false"` to `<application>` fixed that case in a temporary build. It
changes Back handling app-wide, so it was not committed.
