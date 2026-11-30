# Monitoring Forms and Catalog Fixes

Date: 2026-11-30. Web and Flutter. Requested with the campus's own monthly form as the template. That PDF holds
real student names and signatures, so it is not stored in this repository.

## What the campus hands in

* **Faculty Attendance Monitoring Form**, monthly, 13 x 8.5 in landscape: Session Date, Time, Course Year and
  Section, Course Code and Subject Description, Platform Used, Conference Meeting Link, Attachment. It ends with
  Prepared by (instructor), Reviewed by (Head of Academic Programs) and Approved by (Campus Director).
* The attachment on each row is that class's **Class Monitoring Form**: a class list with signatures, plus
  activities, teaching strategy and screenshots for online classes.

## Owner decisions

* The attachment is the class form itself, made by PolyCheck, with each student's check-in time where the
  signature would be. It is not an uploaded photo.
* Plain text headers only: no logos, seals, badges or footer artwork.
* Attaching the full class forms is a switch, on by default.

## The time rule

A signature means "I was here", so a time appears only when the student's own check-in produced it: a scan on the
control plane or the gateway, either online checkpoint, or the president starting the class on site.

| Record | Printed |
|---|---|
| own check-in | `5:32 PM`; other statuses in brackets |
| online | `In 10:31 AM, Out 1:29 PM` |
| own check-in, status changed by the professor | time and "set by instructor" |
| typed or imported, no check-in | "Present (marked by instructor)" or "(imported by instructor)" |
| absent | `Absent`, never a time |
| no record | `No record` |

Rows created when a class starts, typed marks and imports all carry a `timestamp` that is not a check-in. Online
rows with only a check-out must not print that timestamp as "In".

## Which classes and students

* A class counts when it was started, ended or has marks, and its date has come.
* A class list has everyone with a record, plus classmates who had joined by that date.

## Data and access

* Migration `20261130120000_monitoring_forms` adds optional columns only.
* Professor: own sections, read and write. Super admin in scope: read and download. Students: none.
* Writes are refused for archived subjects. Meeting links must be `http(s)` web addresses.
* Class photos on a form are the ones already taken during class, up to 4.

## Catalog fixes found while testing

1. "Use anyway" for a busy room returned a server error every time.
2. Subject codes could repeat with different capitals.
3. Editing a subject had no length or character limits.
4. A teacher could rename a subject that other professors taught.
5. Renaming a room or subject left the old name on classes not yet held.
6. A room's name, building and capacity could not be erased from either client.

## Also changed

* Android: predictive Back turned off, fixing Back leaving the app after any pop-up.
* Flutter `CampusButton` labels wrap instead of overflowing narrow screens.

## Verification

* Shared 279, web 799, Flutter 1,060, server 1,749 passed and 1 skipped (full run before a final unused-import
  and formatting change to two test files, which were rerun).
* Live run against rebuilt Linux containers in real Chromium, 39/39: a class really scanned by one student,
  one typed mark and one absence; both PDFs downloaded through the buttons and read back; access rules; the
  catalog fixes including "Use anyway"; tamper check still verified.
* Android emulator, debug build beside the released app: class card, saving details, monthly screen, saving the
  printed name, PDF reaching the share sheet, and Back after pop-ups including the original reproduction.

## Not verified

* A physical phone, and printing on real 13 x 8.5 paper.
* The full Chromium E2E suite and the responsive gate.
* Names with characters outside the PDF's built-in Western fonts (`ñ` is covered).
