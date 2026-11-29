import '../../../core/models/attendance_import.dart';

/// What the professor is working on before anything is saved. It lives only in
/// memory. Mirrors `frontend/src/lib/attendance-import/draft.ts`; reading,
/// matching and conflicts are decided by the server.

class ImportDraftTable {
  ImportDraftTable({
    required this.id,
    required this.label,
    required this.rows,
    this.layout = const ImportLayout(),
    this.include = true,
    this.imageDataUrl,
    this.unclearCells = const <ImportUnclearCell>[],
    this.warnings = const <String>[],
  });

  factory ImportDraftTable.from(
    ImportRawTable table, {
    String? imageDataUrl,
    List<ImportUnclearCell> unclearCells = const <ImportUnclearCell>[],
    List<String> warnings = const <String>[],
    ImportLayout layout = const ImportLayout(),
  }) => ImportDraftTable(
    id: table.id,
    label: table.label,
    rows: <List<String>>[for (final row in table.rows) List<String>.of(row)],
    layout: layout,
    imageDataUrl: imageDataUrl,
    unclearCells: unclearCells,
    warnings: warnings,
  );

  final String id;
  final String label;
  final List<List<String>> rows;
  ImportLayout layout;

  /// Left out sheets and pages are not sent at all.
  bool include;

  /// The picture this table came from: what was sent for AI reading, or the
  /// PDF page.
  final String? imageDataUrl;
  final List<ImportUnclearCell> unclearCells;
  final List<String> warnings;

  ImportRawTable get raw => ImportRawTable(id: id, label: label, rows: rows);

  int get columnCount =>
      rows.fold(0, (width, row) => row.length > width ? row.length : width);

  String cell(int row, int column) =>
      column < rows[row].length ? rows[row][column] : '';

  void setCell(int row, int column, String value) {
    final cells = rows[row];
    while (cells.length <= column) {
      cells.add('');
    }
    cells[column] = value.length > AttendanceImportLimits.cellChars
        ? value.substring(0, AttendanceImportLimits.cellChars)
        : value;
  }

  /// Who a row is about, so a mark can still be matched to its student after
  /// scrolling sideways.
  String rowLabel(int row) {
    final name = layout.nameColumns
        .map((column) => cell(row, column).trim())
        .where((value) => value.isNotEmpty)
        .join(', ');
    final number = layout.studentNumberColumn;
    return name.isNotEmpty || number == null ? name : cell(row, number).trim();
  }

  String headingOf(int column) {
    final header = layout.headerRow;
    final text = header >= 0 && header < rows.length
        ? cell(header, column).trim()
        : '';
    return text.isEmpty ? 'Column ${column + 1}' : text;
  }

  ImportUnclearCell? unclearAt(int row, int column) {
    for (final entry in unclearCells) {
      if (entry.row == row && entry.column == column) return entry;
    }
    return null;
  }

  int get unclearLeft => rows.fold(
    0,
    (total, row) =>
        total + row.where((v) => v.contains(attendanceImportUnclear)).length,
  );

  /// Student rows: everything under the headings.
  Iterable<int> get bodyRows sync* {
    for (var row = layout.headerRow + 1; row < rows.length; row++) {
      yield row;
    }
  }
}

class ImportDraft {
  ImportDraft({required this.fileName, required this.source, this.fileSha256});

  factory ImportDraft.fromFile(ImportFileResult result) {
    final draft = ImportDraft(
      fileName: _clipName(result.fileName),
      source: result.source,
      fileSha256: result.fileSha256,
    );
    for (final table in result.tables) {
      String? image;
      for (final page in result.pages) {
        if (table.id == 'page-${page.page}') image = page.dataUrl;
      }
      draft.tables.add(ImportDraftTable.from(table, imageDataUrl: image));
    }
    return draft;
  }

  static String _clipName(String name) => name.isEmpty
      ? 'sheet'
      : (name.length > 200 ? name.substring(name.length - 200) : name);

  final String fileName;
  final String? fileSha256;
  String source;
  final List<ImportDraftTable> tables = <ImportDraftTable>[];
  final Map<String, String> symbols = <String, String>{};
  List<ImportSymbolCount> seenSymbols = const <ImportSymbolCount>[];
  List<ImportScheduleSlot> schedule = const <ImportScheduleSlot>[];
  bool needsWeekOne = false;
  final Map<String, String> studentChoices = <String, String>{};
  final Map<String, String> conflictChoices = <String, String>{};
  bool useFileForNoCheckIn = false;
  final Set<String> reviewedTableIds = <String>{};

  bool get isScan => source == 'scan';

  List<ImportDraftTable> get included =>
      tables.where((table) => table.include).toList();

  ImportDraftTable? table(String? id) {
    for (final entry in tables) {
      if (entry.id == id) return entry;
    }
    return null;
  }

  /// Puts an AI reading in, replacing any earlier one of the same page. Once a
  /// page is read by AI the whole import counts as scanned, so every included
  /// table must be compared before saving.
  void addReading(ImportPageReading reading, String sentImage) {
    final table = ImportDraftTable.from(
      reading.table,
      imageDataUrl: sentImage,
      unclearCells: reading.unclearCells,
      warnings: reading.warnings,
      // The AI returns the headings as the first row.
      layout: const ImportLayout(headerRow: 0),
    );
    int order(String id) =>
        int.tryParse(RegExp(r'\d+$').stringMatch(id) ?? '') ?? 0;
    tables
      ..removeWhere((entry) => entry.id == table.id)
      ..add(table)
      ..sort((a, b) => order(a.id).compareTo(order(b.id)));
    studentChoices.removeWhere((key, _) => key.startsWith('${table.id}:'));
    reviewedTableIds.remove(table.id);
    source = 'scan';
  }

  void removeTable(String id) {
    tables.removeWhere((entry) => entry.id == id);
    studentChoices.removeWhere((key, _) => key.startsWith('$id:'));
    reviewedTableIds.remove(id);
  }

  Map<String, dynamic> analyzeInput({
    required bool keepLayouts,
    String? weekOneDate,
  }) => <String, dynamic>{
    'tables': included.map((table) => table.raw.toJson()).toList(),
    if (weekOneDate != null && weekOneDate.isNotEmpty)
      'weekOneDate': weekOneDate,
    if (keepLayouts)
      'layouts': <String, dynamic>{
        for (final table in included) table.id: table.layout.toJson(),
      },
  };

  /// Takes the server's guesses. A meaning the professor already chose for a
  /// symbol is never overwritten.
  void applyAnalysis(ImportAnalysis analysis) {
    for (final table in tables) {
      final layout = analysis.layouts[table.id];
      if (layout != null) table.layout = layout;
    }
    for (final entry in analysis.symbols) {
      final mark = entry.mark;
      if (mark != null) symbols.putIfAbsent(entry.symbol, () => mark);
    }
    seenSymbols = analysis.symbols;
    schedule = analysis.schedule;
    needsWeekOne = analysis.needsWeekOne;
  }

  Map<String, dynamic> buildPlan() {
    final chosen = included;
    final ids = chosen.map((table) => table.id).toSet();
    return <String, dynamic>{
      'fileName': fileName,
      if (fileSha256 != null) 'fileSha256': fileSha256,
      'source': source,
      'tables': <Map<String, dynamic>>[
        for (final table in chosen)
          <String, dynamic>{
            ...table.raw.toJson(),
            'layout': table.layout.toJson(),
          },
      ],
      'symbols': Map<String, String>.of(symbols),
      'studentChoices': <String, String>{
        for (final entry in studentChoices.entries)
          if (ids.contains(entry.key.substring(0, entry.key.lastIndexOf(':'))))
            entry.key: entry.value,
      },
      'conflictChoices': Map<String, String>.of(conflictChoices),
      'useFileForNoCheckIn': useFileForNoCheckIn,
      'reviewedTableIds': reviewedTableIds.where(ids.contains).toList(),
    };
  }

  /// Picks one of two classes on a date, wherever the sheet uses that date.
  void chooseSession(String date, ImportSessionChoice choice) {
    for (final table in tables) {
      table.layout = table.layout.withMeetings(<ImportMeetingColumn>[
        for (final meeting in table.layout.meetingColumns)
          ImportMeetingColumn(
            column: meeting.column,
            slots: <ImportSlot>[
              for (final slot in meeting.slots)
                slot.date == date
                    ? ImportSlot(
                        date: date,
                        startTime: choice.startTime,
                        endTime: choice.endTime,
                        sessionId: choice.sessionId,
                      )
                    : slot,
            ],
          ),
      ]);
    }
  }

  ImportSlot blankSlot() => ImportSlot(
    date: '',
    startTime: schedule.isEmpty ? '' : schedule.first.startTime,
    endTime: schedule.isEmpty ? '' : schedule.first.endTime,
  );

  static const List<String> _days = <String>[
    'Mon',
    'Tue',
    'Wed',
    'Thu',
    'Fri',
    'Sat',
    'Sun',
  ];

  /// Changing a date takes that weekday's class time from the section schedule.
  ImportSlot slotWithDate(ImportSlot slot, DateTime date) {
    final iso =
        '${date.year.toString().padLeft(4, '0')}-'
        '${date.month.toString().padLeft(2, '0')}-'
        '${date.day.toString().padLeft(2, '0')}';
    final day = _days[date.weekday - 1];
    for (final entry in schedule) {
      if (entry.day == day) {
        return slot.copyWith(
          date: iso,
          startTime: entry.startTime,
          endTime: entry.endTime,
        );
      }
    }
    return slot.copyWith(date: iso);
  }
}

/// What a column can be. `total_<mark>` columns only check the reading.
const Map<String, String> importColumnRoleLabels = <String, String>{
  'ignore': 'Leave out',
  'meeting': 'Attendance',
  'studentNumber': 'Student number',
  'name': 'Name (or part of it)',
  'email': 'School email',
  'total_present': 'Total present (check only)',
  'total_late': 'Total late (check only)',
  'total_absent': 'Total absent (check only)',
  'total_excused': 'Total excused (check only)',
  'total_incomplete': 'Total incomplete (check only)',
};

String importColumnRole(ImportLayout layout, int column) {
  if (layout.studentNumberColumn == column) return 'studentNumber';
  if (layout.emailColumn == column) return 'email';
  if (layout.nameColumns.contains(column)) return 'name';
  if (layout.meetingColumns.any((entry) => entry.column == column)) {
    return 'meeting';
  }
  for (final total in layout.totalColumns) {
    if (total.column == column) return 'total_${total.mark}';
  }
  return 'ignore';
}

List<T> _lastN<T>(List<T> values, int count) =>
    values.length > count ? values.sublist(values.length - count) : values;

/// One column has one job; a job only one column can hold moves with it.
ImportLayout setImportColumnRole(
  ImportLayout layout,
  int column,
  String role,
  ImportSlot blank,
) {
  var studentNumber = layout.studentNumberColumn == column
      ? null
      : layout.studentNumberColumn;
  var email = layout.emailColumn == column ? null : layout.emailColumn;
  var names = layout.nameColumns.where((c) => c != column).toList();
  var meetings = layout.meetingColumns
      .where((entry) => entry.column != column)
      .toList();
  var totals = layout.totalColumns
      .where((entry) => entry.column != column)
      .toList();
  if (role == 'studentNumber') {
    studentNumber = column;
  } else if (role == 'email') {
    email = column;
  } else if (role == 'name') {
    names = _lastN(<int>[...names, column], 4);
  } else if (role == 'meeting') {
    final previous = layout.meetingColumns
        .where((entry) => entry.column == column)
        .toList();
    meetings = <ImportMeetingColumn>[
      ...meetings,
      previous.isEmpty
          ? ImportMeetingColumn(column: column, slots: <ImportSlot>[blank])
          : previous.first,
    ]..sort((a, b) => a.column.compareTo(b.column));
  } else if (role.startsWith('total_')) {
    totals = _lastN(<ImportTotalColumn>[
      ...totals,
      ImportTotalColumn(column: column, mark: role.substring(6)),
    ], 10);
  }
  return ImportLayout(
    headerRow: layout.headerRow,
    studentNumberColumn: studentNumber,
    nameColumns: names,
    emailColumn: email,
    meetingColumns: meetings,
    totalColumns: totals,
  );
}

ImportLayout setImportSlots(
  ImportLayout layout,
  int column,
  List<ImportSlot> slots,
) => layout.withMeetings(<ImportMeetingColumn>[
  for (final entry in layout.meetingColumns)
    entry.column == column
        ? ImportMeetingColumn(column: column, slots: slots)
        : entry,
]);
