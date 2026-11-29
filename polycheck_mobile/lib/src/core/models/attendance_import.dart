/// Attendance import wire models, mirroring
/// `shared/src/types/attendance-import.ts`. Plain classes: the layout is edited
/// in place and sent back to the server, which does all the reading, matching
/// and saving.
library;

/// A cell the reader could not make out.
const String attendanceImportUnclear = '?';

abstract final class AttendanceImportLimits {
  static const int fileBytes = 8 * 1024 * 1024;
  static const int aiPages = 10;
  static const int imageBytes = 2 * 1024 * 1024;
  static const int imageLongSide = 2200;
  static const int cellChars = 80;
}

/// Wire value to label, in the order menus show them.
const Map<String, String> attendanceImportMarkLabels = <String, String>{
  'present': 'Present',
  'late': 'Late',
  'absent': 'Absent',
  'excused': 'Excused',
  'incomplete': 'Incomplete',
  'skip': 'Skip (record nothing)',
};

String attendanceImportStatusLabel(String? status) =>
    status == null ? 'nothing' : attendanceImportMarkLabels[status] ?? status;

String attendanceImportRowKey(String tableId, int rowIndex) =>
    '$tableId:$rowIndex';

List<Map<String, dynamic>> _maps(Object? value) => value is List
    ? value.map((e) => (e as Map).cast<String, dynamic>()).toList()
    : <Map<String, dynamic>>[];

List<String> _strings(Object? value) =>
    value is List ? value.map((e) => '$e').toList() : <String>[];

int _int(Object? value) => value is num ? value.toInt() : 0;

Map<String, dynamic> _map(Object? value) =>
    value is Map ? value.cast<String, dynamic>() : <String, dynamic>{};

List<List<String>> _rows(Object? value) =>
    value is List ? value.map(_strings).toList() : <List<String>>[];

class ImportSlot {
  const ImportSlot({
    required this.date,
    required this.startTime,
    required this.endTime,
    this.sessionId,
  });

  factory ImportSlot.fromJson(Map<String, dynamic> json) => ImportSlot(
    date: '${json['date'] ?? ''}',
    startTime: '${json['startTime'] ?? ''}',
    endTime: '${json['endTime'] ?? ''}',
    sessionId: json['sessionId'] as String?,
  );

  final String date;
  final String startTime;
  final String endTime;
  final String? sessionId;

  ImportSlot copyWith({String? date, String? startTime, String? endTime}) =>
      ImportSlot(
        date: date ?? this.date,
        startTime: startTime ?? this.startTime,
        endTime: endTime ?? this.endTime,
        // A new date no longer refers to the class chosen for the old one.
        sessionId: date == null || date == this.date ? sessionId : null,
      );

  Map<String, dynamic> toJson() => <String, dynamic>{
    'date': date,
    'startTime': startTime,
    'endTime': endTime,
    if (sessionId != null) 'sessionId': sessionId,
  };
}

class ImportMeetingColumn {
  const ImportMeetingColumn({required this.column, required this.slots});

  factory ImportMeetingColumn.fromJson(Map<String, dynamic> json) =>
      ImportMeetingColumn(
        column: _int(json['column']),
        slots: _maps(json['slots']).map(ImportSlot.fromJson).toList(),
      );

  final int column;
  final List<ImportSlot> slots;

  Map<String, dynamic> toJson() => <String, dynamic>{
    'column': column,
    'slots': slots.map((slot) => slot.toJson()).toList(),
  };
}

class ImportTotalColumn {
  const ImportTotalColumn({required this.column, required this.mark});

  factory ImportTotalColumn.fromJson(Map<String, dynamic> json) =>
      ImportTotalColumn(column: _int(json['column']), mark: '${json['mark']}');

  final int column;
  final String mark;

  Map<String, dynamic> toJson() => <String, dynamic>{
    'column': column,
    'mark': mark,
  };
}

class ImportLayout {
  const ImportLayout({
    this.headerRow = -1,
    this.studentNumberColumn,
    this.nameColumns = const <int>[],
    this.emailColumn,
    this.meetingColumns = const <ImportMeetingColumn>[],
    this.totalColumns = const <ImportTotalColumn>[],
  });

  factory ImportLayout.fromJson(Map<String, dynamic> json) => ImportLayout(
    headerRow: _int(json['headerRow']),
    studentNumberColumn: (json['studentNumberColumn'] as num?)?.toInt(),
    nameColumns: <int>[
      for (final value in (json['nameColumns'] as List? ?? <dynamic>[]))
        _int(value),
    ],
    emailColumn: (json['emailColumn'] as num?)?.toInt(),
    meetingColumns: _maps(
      json['meetingColumns'],
    ).map(ImportMeetingColumn.fromJson).toList(),
    totalColumns: _maps(
      json['totalColumns'],
    ).map(ImportTotalColumn.fromJson).toList(),
  );

  final int headerRow;
  final int? studentNumberColumn;
  final List<int> nameColumns;
  final int? emailColumn;
  final List<ImportMeetingColumn> meetingColumns;
  final List<ImportTotalColumn> totalColumns;

  ImportLayout withHeaderRow(int row) => ImportLayout(
    headerRow: row,
    studentNumberColumn: studentNumberColumn,
    nameColumns: nameColumns,
    emailColumn: emailColumn,
    meetingColumns: meetingColumns,
    totalColumns: totalColumns,
  );

  ImportLayout withMeetings(List<ImportMeetingColumn> meetings) => ImportLayout(
    headerRow: headerRow,
    studentNumberColumn: studentNumberColumn,
    nameColumns: nameColumns,
    emailColumn: emailColumn,
    meetingColumns: meetings,
    totalColumns: totalColumns,
  );

  Map<String, dynamic> toJson() => <String, dynamic>{
    'headerRow': headerRow,
    if (studentNumberColumn != null) 'studentNumberColumn': studentNumberColumn,
    'nameColumns': nameColumns,
    if (emailColumn != null) 'emailColumn': emailColumn,
    'meetingColumns': meetingColumns.map((c) => c.toJson()).toList(),
    'totalColumns': totalColumns.map((c) => c.toJson()).toList(),
  };
}

class ImportRawTable {
  const ImportRawTable({
    required this.id,
    required this.label,
    required this.rows,
  });

  factory ImportRawTable.fromJson(Map<String, dynamic> json) => ImportRawTable(
    id: '${json['id']}',
    label: '${json['label']}',
    rows: _rows(json['rows']),
  );

  final String id;
  final String label;
  final List<List<String>> rows;

  Map<String, dynamic> toJson() => <String, dynamic>{
    'id': id,
    'label': label,
    'rows': rows,
  };
}

class ImportPageImage {
  const ImportPageImage({required this.page, required this.dataUrl});

  factory ImportPageImage.fromJson(Map<String, dynamic> json) =>
      ImportPageImage(page: _int(json['page']), dataUrl: '${json['dataUrl']}');

  final int page;
  final String dataUrl;
}

class ImportFileResult {
  const ImportFileResult({
    required this.source,
    required this.fileName,
    required this.fileSha256,
    required this.tables,
    required this.pages,
    required this.warnings,
  });

  factory ImportFileResult.fromJson(Map<String, dynamic> json) =>
      ImportFileResult(
        source: '${json['source']}',
        fileName: '${json['fileName']}',
        fileSha256: json['fileSha256'] as String?,
        tables: _maps(json['tables']).map(ImportRawTable.fromJson).toList(),
        pages: _maps(json['pages']).map(ImportPageImage.fromJson).toList(),
        warnings: _strings(json['warnings']),
      );

  final String source;
  final String fileName;
  final String? fileSha256;
  final List<ImportRawTable> tables;
  final List<ImportPageImage> pages;
  final List<String> warnings;
}

class ImportAiReading {
  const ImportAiReading({
    required this.enabled,
    this.reason,
    this.provider,
    this.model,
    this.pagesPerDay = 0,
    this.pagesUsedToday = 0,
  });

  factory ImportAiReading.fromJson(Map<String, dynamic> json) =>
      ImportAiReading(
        enabled: json['enabled'] == true,
        reason: json['reason'] as String?,
        provider: json['provider'] as String?,
        model: json['model'] as String?,
        pagesPerDay: _int(json['pagesPerDay']),
        pagesUsedToday: _int(json['pagesUsedToday']),
      );

  final bool enabled;
  final String? reason;
  final String? provider;
  final String? model;
  final int pagesPerDay;
  final int pagesUsedToday;

  ImportAiReading withUsed(int used) => ImportAiReading(
    enabled: enabled,
    reason: reason,
    provider: provider,
    model: model,
    pagesPerDay: pagesPerDay,
    pagesUsedToday: used,
  );
}

class ImportCapabilities {
  const ImportCapabilities({
    required this.aiReading,
    required this.noticeVersion,
  });

  factory ImportCapabilities.fromJson(Map<String, dynamic> json) =>
      ImportCapabilities(
        aiReading: ImportAiReading.fromJson(_map(json['aiReading'])),
        noticeVersion: '${json['noticeVersion']}',
      );

  final ImportAiReading aiReading;
  final String noticeVersion;
}

class ImportUnclearCell {
  const ImportUnclearCell({
    required this.row,
    required this.column,
    required this.readings,
  });

  factory ImportUnclearCell.fromJson(Map<String, dynamic> json) =>
      ImportUnclearCell(
        row: _int(json['row']),
        column: _int(json['column']),
        readings: _strings(json['readings']),
      );

  final int row;
  final int column;
  final List<String> readings;
}

class ImportPageReading {
  const ImportPageReading({
    required this.table,
    required this.unclearCells,
    required this.warnings,
    required this.pagesUsedToday,
  });

  factory ImportPageReading.fromJson(Map<String, dynamic> json) =>
      ImportPageReading(
        table: ImportRawTable.fromJson(_map(json['table'])),
        unclearCells: _maps(
          json['unclearCells'],
        ).map(ImportUnclearCell.fromJson).toList(),
        warnings: _strings(json['warnings']),
        pagesUsedToday: _int(json['pagesUsedToday']),
      );

  final ImportRawTable table;
  final List<ImportUnclearCell> unclearCells;
  final List<String> warnings;
  final int pagesUsedToday;
}

class ImportSymbolCount {
  const ImportSymbolCount({
    required this.symbol,
    required this.count,
    this.mark,
  });

  factory ImportSymbolCount.fromJson(Map<String, dynamic> json) =>
      ImportSymbolCount(
        symbol: '${json['symbol']}',
        count: _int(json['count']),
        mark: json['mark'] as String?,
      );

  final String symbol;
  final int count;
  final String? mark;
}

class ImportScheduleSlot {
  const ImportScheduleSlot({
    required this.day,
    required this.startTime,
    required this.endTime,
  });

  factory ImportScheduleSlot.fromJson(Map<String, dynamic> json) =>
      ImportScheduleSlot(
        day: '${json['day']}',
        startTime: '${json['startTime']}',
        endTime: '${json['endTime']}',
      );

  final String day;
  final String startTime;
  final String endTime;
}

class ImportAnalysis {
  const ImportAnalysis({
    required this.layouts,
    required this.symbols,
    required this.needsWeekOne,
    required this.schedule,
  });

  factory ImportAnalysis.fromJson(Map<String, dynamic> json) => ImportAnalysis(
    layouts: <String, ImportLayout>{
      for (final entry in _map(json['layouts']).entries)
        entry.key: ImportLayout.fromJson(_map(entry.value)),
    },
    symbols: _maps(json['symbols']).map(ImportSymbolCount.fromJson).toList(),
    needsWeekOne: json['needsWeekOne'] == true,
    schedule: _maps(json['schedule']).map(ImportScheduleSlot.fromJson).toList(),
  );

  final Map<String, ImportLayout> layouts;
  final List<ImportSymbolCount> symbols;
  final bool needsWeekOne;
  final List<ImportScheduleSlot> schedule;
}

class ImportStudentRef {
  const ImportStudentRef({
    required this.studentId,
    required this.fullName,
    this.studentNumber,
  });

  factory ImportStudentRef.fromJson(Map<String, dynamic> json) =>
      ImportStudentRef(
        studentId: '${json['studentId']}',
        fullName: '${json['fullName']}',
        studentNumber: json['studentNumber'] as String?,
      );

  final String studentId;
  final String fullName;
  final String? studentNumber;

  String get label => '$fullName (${studentNumber ?? 'no number'})';
}

class ImportRowResult {
  const ImportRowResult({
    required this.key,
    required this.tableId,
    required this.rowIndex,
    required this.fileStudentNumber,
    required this.fileName,
    required this.fileEmail,
    required this.status,
    this.matchedBy,
    this.student,
    this.candidates = const <ImportStudentRef>[],
  });

  factory ImportRowResult.fromJson(Map<String, dynamic> json) =>
      ImportRowResult(
        key: '${json['key']}',
        tableId: '${json['tableId']}',
        rowIndex: _int(json['rowIndex']),
        fileStudentNumber: '${json['fileStudentNumber'] ?? ''}',
        fileName: '${json['fileName'] ?? ''}',
        fileEmail: '${json['fileEmail'] ?? ''}',
        status: '${json['status']}',
        matchedBy: json['matchedBy'] as String?,
        student: json['student'] == null
            ? null
            : ImportStudentRef.fromJson(_map(json['student'])),
        candidates: _maps(
          json['candidates'],
        ).map(ImportStudentRef.fromJson).toList(),
      );

  final String key;
  final String tableId;
  final int rowIndex;
  final String fileStudentNumber;
  final String fileName;
  final String fileEmail;
  final String status;
  final String? matchedBy;
  final ImportStudentRef? student;
  final List<ImportStudentRef> candidates;
}

class ImportSessionChoice {
  const ImportSessionChoice({
    required this.sessionId,
    required this.startTime,
    required this.endTime,
  });

  factory ImportSessionChoice.fromJson(Map<String, dynamic> json) =>
      ImportSessionChoice(
        sessionId: '${json['sessionId']}',
        startTime: '${json['startTime']}',
        endTime: '${json['endTime']}',
      );

  final String sessionId;
  final String startTime;
  final String endTime;
}

class ImportMeetingResult {
  const ImportMeetingResult({
    required this.key,
    required this.date,
    required this.action,
    this.choices = const <ImportSessionChoice>[],
  });

  factory ImportMeetingResult.fromJson(Map<String, dynamic> json) =>
      ImportMeetingResult(
        key: '${json['key']}',
        date: '${json['date']}',
        action: '${json['action']}',
        choices: _maps(
          json['choices'],
        ).map(ImportSessionChoice.fromJson).toList(),
      );

  final String key;
  final String date;
  final String action;
  final List<ImportSessionChoice> choices;
}

class ImportCellResult {
  const ImportCellResult({
    required this.key,
    required this.studentId,
    required this.meetingKey,
    required this.mark,
    required this.action,
    this.currentStatus,
    this.noCheckIn = false,
    this.reason,
  });

  factory ImportCellResult.fromJson(Map<String, dynamic> json) =>
      ImportCellResult(
        key: '${json['key']}',
        studentId: '${json['studentId']}',
        meetingKey: '${json['meetingKey']}',
        mark: '${json['mark']}',
        action: '${json['action']}',
        currentStatus: json['currentStatus'] as String?,
        noCheckIn: json['noCheckIn'] == true,
        reason: json['reason'] as String?,
      );

  final String key;
  final String studentId;
  final String meetingKey;
  final String mark;
  final String action;
  final String? currentStatus;
  final bool noCheckIn;
  final String? reason;

  /// A mark that differs from the system's, whichever way it is decided.
  bool get isConflict =>
      action == 'conflict' || (action == 'update' && currentStatus != null);
}

class ImportProblem {
  const ImportProblem({
    required this.code,
    required this.message,
    this.tableId,
    this.rowIndex,
    this.column,
  });

  factory ImportProblem.fromJson(Map<String, dynamic> json) => ImportProblem(
    code: '${json['code']}',
    message: '${json['message']}',
    tableId: json['tableId'] as String?,
    rowIndex: (json['rowIndex'] as num?)?.toInt(),
    column: (json['column'] as num?)?.toInt(),
  );

  final String code;
  final String message;
  final String? tableId;
  final int? rowIndex;
  final int? column;
}

class ImportSummary {
  const ImportSummary({
    this.newClasses = 0,
    this.create = 0,
    this.fill = 0,
    this.update = 0,
    this.same = 0,
    this.noCheckInConflicts = 0,
  });

  factory ImportSummary.fromJson(Map<String, dynamic> json) => ImportSummary(
    newClasses: _int(json['newClasses']),
    create: _int(json['create']),
    fill: _int(json['fill']),
    update: _int(json['update']),
    same: _int(json['same']),
    noCheckInConflicts: _int(json['noCheckInConflicts']),
  );

  final int newClasses;
  final int create;
  final int fill;
  final int update;
  final int same;
  final int noCheckInConflicts;

  int get writes => create + fill + update;
}

class ImportPreview {
  const ImportPreview({
    required this.rows,
    required this.meetings,
    required this.cells,
    required this.problems,
    required this.warnings,
    required this.summary,
    required this.roster,
    required this.notInFile,
    required this.canSave,
    required this.checksum,
  });

  factory ImportPreview.fromJson(Map<String, dynamic> json) => ImportPreview(
    rows: _maps(json['rows']).map(ImportRowResult.fromJson).toList(),
    meetings: _maps(
      json['meetings'],
    ).map(ImportMeetingResult.fromJson).toList(),
    cells: _maps(json['cells']).map(ImportCellResult.fromJson).toList(),
    problems: _maps(json['problems']).map(ImportProblem.fromJson).toList(),
    warnings: _strings(json['warnings']),
    summary: ImportSummary.fromJson(_map(json['summary'])),
    roster: _maps(json['roster']).map(ImportStudentRef.fromJson).toList(),
    notInFile: _maps(json['notInFile']).map(ImportStudentRef.fromJson).toList(),
    canSave: json['canSave'] == true,
    checksum: '${json['checksum']}',
  );

  final List<ImportRowResult> rows;
  final List<ImportMeetingResult> meetings;
  final List<ImportCellResult> cells;
  final List<ImportProblem> problems;
  final List<String> warnings;
  final ImportSummary summary;
  final List<ImportStudentRef> roster;
  final List<ImportStudentRef> notInFile;
  final bool canSave;
  final String checksum;
}

class ImportHistoryEntry {
  const ImportHistoryEntry({
    required this.id,
    required this.fileName,
    required this.createdAt,
    required this.createdByName,
    this.aiModel,
    this.createdRecords = 0,
    this.updatedRecords = 0,
    this.createdSessions = 0,
    this.undoneAt,
  });

  factory ImportHistoryEntry.fromJson(Map<String, dynamic> json) =>
      ImportHistoryEntry(
        id: '${json['id']}',
        fileName: '${json['fileName']}',
        createdAt: '${json['createdAt']}',
        createdByName: '${json['createdByName'] ?? ''}',
        aiModel: json['aiModel'] as String?,
        createdRecords: _int(json['createdRecords']),
        updatedRecords: _int(json['updatedRecords']),
        createdSessions: _int(json['createdSessions']),
        undoneAt: json['undoneAt'] as String?,
      );

  final String id;
  final String fileName;
  final String createdAt;
  final String createdByName;
  final String? aiModel;
  final int createdRecords;
  final int updatedRecords;
  final int createdSessions;
  final String? undoneAt;
}

class ImportSaveResult {
  const ImportSaveResult({
    required this.importId,
    required this.createdRecords,
    required this.updatedRecords,
    required this.createdSessions,
  });

  factory ImportSaveResult.fromJson(Map<String, dynamic> json) =>
      ImportSaveResult(
        importId: '${json['importId']}',
        createdRecords: _int(json['createdRecords']),
        updatedRecords: _int(json['updatedRecords']),
        createdSessions: _int(json['createdSessions']),
      );

  final String importId;
  final int createdRecords;
  final int updatedRecords;
  final int createdSessions;
}

class ImportUndoResult {
  const ImportUndoResult({
    required this.removedRecords,
    required this.restoredRecords,
    required this.removedSessions,
    required this.keptRecords,
  });

  factory ImportUndoResult.fromJson(Map<String, dynamic> json) =>
      ImportUndoResult(
        removedRecords: _int(json['removedRecords']),
        restoredRecords: _int(json['restoredRecords']),
        removedSessions: _int(json['removedSessions']),
        keptRecords: _int(json['keptRecords']),
      );

  final int removedRecords;
  final int restoredRecords;
  final int removedSessions;
  final int keptRecords;
}
