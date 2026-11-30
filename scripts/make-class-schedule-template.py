"""Builds the one-professor class schedule workbooks: one row per class, up to two weekly meetings.

    python scripts/make-class-schedule-template.py        (needs openpyxl)

Writes the blank template the Class Schedules page offers for download, plus a copy and a made-up
sample in documentation/templates. The upload reads fixed cells; if the layout changes here, change
`shared/src/utils/schedule-file.ts` and its test with it.
"""
import os
from datetime import time


from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'documentation', 'templates')
PUBLIC = os.path.join(ROOT, 'frontend', 'public', 'templates')
# The names the app already uses for terms: "1st Semester AY 2026-2027".
SEMESTERS = ['1st Semester', '2nd Semester', 'Summer']
SCHOOL_YEARS = [f'{year}-{year + 1}' for year in range(2026, 2032)]
DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
CODES = ['M', 'T', 'W', 'TH', 'F', 'S', 'SUN']
GROUP_ROW, HEADER_ROW, FIRST_ROW = 8, 9, 10
LAST_ROW = FIRST_ROW + 17
COLUMNS = [
    ('A', 'Subject code', 15), ('B', 'Subject title', 28), ('C', 'Course and section', 20),
    ('D', 'Day', 12), ('E', 'Start time', 11), ('F', 'End time', 11), ('G', 'Room (optional)', 15),
    ('H', 'Day', 12), ('I', 'Start time', 11), ('J', 'End time', 11), ('K', 'Room (optional)', 15),
    ('L', 'Schedule (filled automatically)', 40),
]

FONT = 'Arial'
MAROON = '7B1113'
thin = Side(style='thin', color='BFBFBF')
BOX = Border(left=thin, right=thin, top=thin, bottom=thin)
FILL_IN = PatternFill('solid', fgColor='FFF9CC')
AUTO = PatternFill('solid', fgColor='EDEDED')
HEAD = PatternFill('solid', fgColor=MAROON)

# One professor. Everything is made up; the first row copies only the day and time pattern PUPSIS uses.
SAMPLE = [
    ('ITE 401', 'Sample Elective', 'BSIT-SM 4-1', 'Tuesday', time(18), time(20), 'Lab 1', 'Saturday', time(14), time(17), 'Lab 1'),
    ('ITE 401', 'Sample Elective', 'BSIT-SM 4-2', 'Monday', time(13), time(15), '201', 'Thursday', time(13), time(16), 'Lab 1'),
    ('IT 101', 'Sample Subject A', 'BSIT-SM 1-1', 'Wednesday', time(9), time(11), '202', 'Friday', time(9), time(10), '202'),
    ('IT 205', 'Sample Subject B', 'BSIT-SM 2-1', 'Tuesday', time(9), time(12), '201', None, None, None, None),
    ('CPE 110', 'Sample Subject C', 'BSCpE-SM 1-1', 'Saturday', time(8), time(11), '203', None, None, None, None),
]


def minutes(value):
    return value.hour * 60 + value.minute


def meetings(row):
    return [row[i:i + 3] for i in (3, 7) if row[i]]


def check(rows):
    """Real class lengths, no clash for the professor, and one row per subject and section."""
    every = [m for row in rows for m in meetings(row)]
    for day, start, end in every:
        assert day in DAYS and 15 <= minutes(end) - minutes(start) <= 720, (day, start, end)
    for i, a in enumerate(every):
        for b in every[i + 1:]:
            assert not (a[0] == b[0] and a[1] < b[2] and b[1] < a[2]), (a, b)
    assert len({(row[0], row[2]) for row in rows}) == len(rows)


def day_code(ref):
    names = ','.join(f'"{d}"' for d in DAYS)
    codes = ','.join(f'"{c}"' for c in CODES)
    return f'CHOOSE(MATCH({ref},{{{names}}},0),{codes})'


def schedule_formula(r):
    clock = lambda column: f'TEXT({column}{r},"hh:mmAM/PM")'
    line = (f'{day_code(f"D{r}")}&IF(H{r}<>"","/"&{day_code(f"H{r}")},"")&" "&{clock("E")}&"-"&{clock("F")}'
            f'&IF(H{r}<>"","/"&{clock("I")}&"-"&{clock("J")},"")')
    return (f'=IF(COUNTA(A{r}:K{r})=0,"",IF(COUNTA(D{r}:F{r})<3,"Check the first meeting",'
            f'IF(AND(COUNTA(H{r}:K{r})>0,COUNTA(H{r}:J{r})<3),"Check the second meeting",{line})))')


def put(ws, ref, value, bold=False, size=10, color='000000', fill=None, border=False, italic=False):
    cell = ws[ref]
    cell.value = value
    cell.font = Font(name=FONT, bold=bold, size=size, color=color, italic=italic)
    if fill:
        cell.fill = fill
    if border:
        cell.border = BOX
    return cell


def build(path, details, rows, title, note):
    wb = Workbook()
    ws = wb.active
    ws.title = 'Class schedule'
    for column, _, width in COLUMNS:
        ws.column_dimensions[column].width = width
    put(ws, 'A1', title, bold=True, size=14, color=MAROON)
    put(ws, 'A2', note, italic=True, color='595959')

    labels = ['Professor (LAST, FIRST)', 'School email (optional)', 'School year', 'Semester']
    for offset, (label, value) in enumerate(zip(labels, details)):
        r = 3 + offset
        ws.merge_cells(f'A{r}:B{r}')
        ws.merge_cells(f'C{r}:E{r}')
        put(ws, f'A{r}', label, bold=True)
        for column in 'CDE':
            ws[f'{column}{r}'].border = BOX
        put(ws, f'C{r}', value, fill=FILL_IN, border=True)

    for first, last, text in (('A', 'C', 'Class'), ('D', 'G', 'First meeting'),
                              ('H', 'K', 'Second meeting (leave blank if the class meets once)'),
                              ('L', 'L', 'As PUPSIS writes it')):
        for code in range(ord(first), ord(last) + 1):
            put(ws, f'{chr(code)}{GROUP_ROW}', None, fill=HEAD, border=True)
        put(ws, f'{first}{GROUP_ROW}', text, bold=True, color='FFFFFF', fill=HEAD, border=True).alignment = Alignment(horizontal='center')
        if first != last:
            ws.merge_cells(f'{first}{GROUP_ROW}:{last}{GROUP_ROW}')
    for column, header, _ in COLUMNS:
        put(ws, f'{column}{HEADER_ROW}', header, bold=True, color='FFFFFF', fill=HEAD, border=True)

    for r in range(FIRST_ROW, LAST_ROW + 1):
        values = rows[r - FIRST_ROW] if r - FIRST_ROW < len(rows) else (None,) * 11
        for (column, _, _), value in zip(COLUMNS[:11], values):
            cell = put(ws, f'{column}{r}', value, fill=FILL_IN, border=True)
            if column in 'EFIJ':
                cell.number_format = 'h:mm AM/PM'
                cell.alignment = Alignment(horizontal='left')
            else:
                # Text stays text, so a room or section such as 4-1 is not turned into a date.
                cell.number_format = '@'
        put(ws, f'L{r}', schedule_formula(r), fill=AUTO, border=True)

    day_rule = DataValidation(type='list', formula1='"' + ','.join(DAYS) + '"', allow_blank=True)
    day_rule.error, day_rule.errorTitle, day_rule.showErrorMessage = 'Pick a day from the list.', 'Check this cell', True
    clock = DataValidation(type='time', operator='between', formula1='0', formula2='0.999988426', allow_blank=True)
    clock.error, clock.errorTitle, clock.showErrorMessage = 'Type a time such as 9:00 AM.', 'Check this cell', True
    for rule, columns in ((day_rule, 'DH'), (clock, 'EFIJ')):
        ws.add_data_validation(rule)
        for column in columns:
            rule.add(f'{column}{FIRST_ROW}:{column}{LAST_ROW}')

    for ref, choices, hint in (('C5', SCHOOL_YEARS, 'Pick the school year from the list.'),
                               ('C6', SEMESTERS, 'Pick the semester from the list.')):
        rule = DataValidation(type='list', formula1='"' + ','.join(choices) + '"', allow_blank=True)
        rule.error, rule.errorTitle, rule.showErrorMessage = hint, 'Check this cell', True
        ws.add_data_validation(rule)
        rule.add(ref)

    ws.freeze_panes = f'D{FIRST_ROW}'
    ws.page_setup.orientation = 'landscape'
    ws.page_setup.paperSize = ws.PAPERSIZE_LEGAL
    ws.page_setup.fitToWidth, ws.page_setup.fitToHeight = 1, 1
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_margins.left = ws.page_margins.right = 0.3

    guide = wb.create_sheet('How to fill in')
    guide.column_dimensions['A'].width = 26
    guide.column_dimensions['B'].width = 90
    lines = [
        ('One file', 'One professor and one semester per file.'),
        ('Uploading', 'In PolyCheck, open Class Schedules, choose the professor, upload this file, check the preview and save.'),
        ('One row', 'One class: one subject for one course and section. Do not repeat the class on a second row.'),
        ('Two meetings', 'Fill in First meeting and Second meeting on the same row. The two can have different days, times, lengths and rooms.'),
        ('One meeting', 'Leave all the Second meeting cells blank.'),
        ('Yellow cells', 'Fill in only the yellow cells. The grey column fills itself; do not type in it.'),
        ('Copying from PUPSIS', 'T/S 06:00PM-08:00PM/02:00PM-05:00PM is read in order: the first day (T) goes with the first time, the second day (S) with the second time. So: Tuesday 6:00 PM to 8:00 PM, then Saturday 2:00 PM to 5:00 PM.'),
        ('Day codes', 'M Monday, T Tuesday, W Wednesday, TH Thursday, F Friday, S Saturday, SUN Sunday. Only T and S come from a PUPSIS example; please confirm the others. Pick the full day name from the list in the Day cells.'),
        ('Course and section', 'Type it as PUPSIS shows it, for example BSIT-SM 4-1.'),
        ('Room', 'Optional. The PUPSIS line used for this layout shows no room.'),
        ('One professor per class', 'A subject and section belong to one professor. Another professor may teach the same subject to a different section.'),
        ('More than two meetings', 'This layout holds two. Tell the PolyCheck team if a class meets three or more times.'),
        ('Students', 'Student class lists are not part of this file.'),
        ('About this layout', 'A proposed PolyCheck layout based on one line of the PUPSIS student view. It is not an official PUP form and has not been checked against the campus administrator\'s file.'),
    ]
    put(guide, 'A1', 'How to fill in the class schedule', bold=True, size=14, color=MAROON)
    for offset, (label, text) in enumerate(lines):
        r = 3 + offset
        put(guide, f'A{r}', label, bold=True, border=True).alignment = Alignment(vertical='top')
        put(guide, f'B{r}', text, border=True).alignment = Alignment(wrap_text=True, vertical='top')

    wb.save(path)


check(SAMPLE)
os.makedirs(OUT, exist_ok=True)
os.makedirs(PUBLIC, exist_ok=True)
for blank in (os.path.join(PUBLIC, 'class-schedule-template.xlsx'),
              os.path.join(OUT, 'professor-schedule-template-v2.xlsx')):
    build(blank, [None] * 4, [], 'Professor Class Schedule',
          'One professor per file. One row per class, even when it meets twice a week.')
build(os.path.join(OUT, 'professor-schedule-sample-v2.xlsx'),
      ['SAMPLE, PROFESSOR', 'prof.sample@example.edu.ph', '2026-2027', '1st Semester'], SAMPLE,
      'Professor Class Schedule (SAMPLE)', 'SAMPLE DATA. The professor, subjects, sections, times and rooms are made up.')
print('built')
