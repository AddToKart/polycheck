# UX refinement (requested 2026-12-01)

Branch `feat/ux-refinement`. Website **and** app. No push until the developer asks. The demo video and the new
APK wait until the developer says when.

## Requests

1. **Class section page:** too many buttons in one panel. "Create session" must be easy to see when the page
   opens. Exports must be organized and say what each one is. Apply the same to every page with button piles.
2. **Admin home:** minimal is fine but it needs more life. The empty space on both sides is wasted on every page.
3. **Attendance Reports:** this is where the whole institution is monitored. Much more detail, more filters,
   easier to understand.
4. **Class Schedules (admin):** a professor's classes are one long list with no pages and loose spacing. Add a
   month calendar view per professor.
5. **Audit Log:** precise, descriptive, no technical text; not everything needs to show. Highlight rule
   breaking and sensitive changes by professors (for example starting a class outside the classroom area).
6. **Remove the registrar role.**
7. **Institution Settings:** too much space; the page is needlessly long.
8. **Profile:** does not follow the design (must be sharp and refined).
9. Improve any other screen that clearly needs it. Same work in the app.

## Direction

Same identity: maroon `#7B1113`, gold `#FFDF00`, Lora headings, DM Sans text, square corners, 1px borders.
Sharper and fuller: wide pages that use the screen, a masthead on each page, gold hairline rules, figure tiles
with weight, charts where a number has a trend, and one clear main action per page.

## Order

1. Shared layout and parts (wide page, masthead, panels, figure tiles, tabs, document cards).
2. Section page and every other button pile.
3. Admin and professor homes.
4. Attendance Reports.
5. Class Schedules (calendar).
6. Audit Log.
7. Settings, profile, remaining sharp-corner and spacing sweep.
8. Registrar removal.
9. App parity.
10. Checks: tests, local stack screenshots at 1920, 1366 and phone width, light and dark.

## Notes

- Never copy names from the developer's screenshots (live data) into tests or fixtures.
- Registrar: keep the database column (no destructive migration); remove every use of it.
