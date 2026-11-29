import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/models/attendance_import.dart';
import 'package:polycheck_mobile/src/core/polycheck_core.dart';
import 'package:polycheck_mobile/src/features/faculty/data/attendance_import_pickers.dart';
import 'package:polycheck_mobile/src/features/faculty/presentation/attendance_import_screen.dart';

import '../../helpers/auth_harness.dart';

const List<List<String>> _rows = <List<String>>[
  <String>['Student No.', 'Name', '8/3'],
  <String>['2024-00001-MN-0', 'Reyes, Ana', '/'],
];

const Map<String, dynamic> _layout = <String, dynamic>{
  'headerRow': 0,
  'studentNumberColumn': 0,
  'nameColumns': <int>[1],
  'meetingColumns': <dynamic>[
    <String, dynamic>{
      'column': 2,
      'slots': <dynamic>[
        <String, dynamic>{
          'date': '2026-08-03',
          'startTime': '09:00',
          'endTime': '10:30',
        },
      ],
    },
  ],
  'totalColumns': <dynamic>[],
};

class _Pickers extends AttendanceImportPickers {
  const _Pickers();

  @override
  Future<PickedImportFile?> pickSheetFile() async =>
      PickedImportFile(name: 'record.xlsx', bytes: Uint8List(4));
}

/// Stands in for the server: saving is allowed only once "/" has a meaning.
class _Api extends AttendanceImportApi {
  _Api({this.aiEnabled = false}) : super(Dio());

  final bool aiEnabled;
  final List<Map<String, dynamic>> saved = <Map<String, dynamic>>[];
  final List<String> undone = <String>[];
  bool failNextSave = false;

  @override
  Future<ImportCapabilities> capabilities(String sectionId) async =>
      ImportCapabilities(
        noticeVersion: 'server-version',
        aiReading: aiEnabled
            ? const ImportAiReading(
                enabled: true,
                provider: 'ai.example',
                model: 'vision-1',
                pagesPerDay: 30,
              )
            : const ImportAiReading(
                enabled: false,
                reason: 'Your administrator has not turned on AI reading.',
              ),
      );

  @override
  Future<List<ImportHistoryEntry>> history(String sectionId) async =>
      <ImportHistoryEntry>[
        if (saved.isNotEmpty)
          ImportHistoryEntry(
            id: 'imp-1',
            fileName: 'record.xlsx',
            createdAt: '2026-11-28T01:00:00.000Z',
            createdByName: 'Sample Professor',
            createdRecords: 1,
            undoneAt: undone.isEmpty ? null : '2026-11-28T02:00:00.000Z',
          ),
      ];

  @override
  Future<ImportFileResult> readFile(
    String sectionId,
    Uint8List bytes,
    String fileName,
  ) async => ImportFileResult(
    source: 'excel',
    fileName: fileName,
    fileSha256: null,
    tables: <ImportRawTable>[
      ImportRawTable(id: 'sheet-1', label: 'Record', rows: _rows),
    ],
    pages: const <ImportPageImage>[],
    warnings: const <String>[],
  );

  @override
  Future<ImportAnalysis> analyze(
    String sectionId,
    Map<String, dynamic> input,
  ) async => ImportAnalysis.fromJson(<String, dynamic>{
    'layouts': <String, dynamic>{'sheet-1': _layout},
    'symbols': <dynamic>[
      <String, dynamic>{'symbol': '/', 'count': 1},
    ],
    'needsWeekOne': false,
    'schedule': <dynamic>[],
  });

  @override
  Future<ImportPreview> preview(
    String sectionId,
    Map<String, dynamic> plan,
  ) async {
    final decided = (plan['symbols'] as Map<String, dynamic>).containsKey('/');
    return ImportPreview.fromJson(<String, dynamic>{
      'rows': <dynamic>[],
      'meetings': <dynamic>[],
      'cells': <dynamic>[],
      'problems': <dynamic>[
        if (!decided)
          <String, dynamic>{
            'code': 'unmapped_symbol',
            'message': 'Choose what "/" means.',
            'tableId': 'sheet-1',
          },
      ],
      'warnings': <dynamic>[],
      'summary': <String, dynamic>{'create': decided ? 1 : 0},
      'roster': <dynamic>[],
      'notInFile': <dynamic>[],
      'canSave': decided,
      'checksum': 'checksum-1',
    });
  }

  @override
  Future<ImportSaveResult> save(
    String sectionId,
    Map<String, dynamic> plan,
    String checksum,
  ) async {
    if (failNextSave) {
      failNextSave = false;
      throw const ApiRequestError(
        message: 'Attendance changed after your preview. Nothing was saved.',
        status: 409,
      );
    }
    saved.add(<String, dynamic>{'plan': plan, 'checksum': checksum});
    return const ImportSaveResult(
      importId: 'imp-1',
      createdRecords: 1,
      updatedRecords: 0,
      createdSessions: 1,
    );
  }

  @override
  Future<ImportUndoResult> undo(String sectionId, String importId) async {
    undone.add(importId);
    return const ImportUndoResult(
      removedRecords: 1,
      restoredRecords: 0,
      removedSessions: 1,
      keptRecords: 0,
    );
  }
}

void main() {
  Future<void> pump(WidgetTester tester, _Api api) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final container = ProviderContainer(
      overrides: <Override>[
        sessionProvider.overrideWith(() => FakeSessionController(testFaculty)),
        attendanceImportApiProvider.overrideWithValue(api),
        attendanceImportPickersProvider.overrideWithValue(const _Pickers()),
      ],
    );
    addTearDown(container.dispose);
    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          theme: BrandTheme.light,
          home: const AttendanceImportScreen(sectionId: 'sec-1'),
        ),
      ),
    );
    await tester.pumpAndSettle();
  }

  Future<void> tapOn(WidgetTester tester, Finder finder) async {
    await tester.ensureVisible(finder);
    await tester.pumpAndSettle();
    await tester.tap(finder);
    await tester.pumpAndSettle();
  }

  /// Lets the debounced preview arrive.
  Future<void> settlePreview(WidgetTester tester) async {
    await tester.pump(const Duration(milliseconds: 500));
    await tester.pumpAndSettle();
  }

  CampusButton saveButton(WidgetTester tester) => tester.widget<CampusButton>(
    find.byKey(const ValueKey<String>('import-save')),
  );

  Future<void> reachReview(WidgetTester tester) async {
    await tapOn(
      tester,
      find.byKey(const ValueKey<String>('import-choose-file')),
    );
    expect(find.text('Check the date of every attendance column'), findsOne);
    await tapOn(tester, find.byKey(const ValueKey<String>('import-to-review')));
    await settlePreview(tester);
  }

  Future<void> chooseMeaning(WidgetTester tester) async {
    await tapOn(tester, find.text('Choose…'));
    await tester.tap(find.text('Present').last);
    await tester.pump();
    await settlePreview(tester);
  }

  testWidgets('photos are unavailable, with the reason, while AI is off', (
    tester,
  ) async {
    await pump(tester, _Api());

    expect(
      find.text('Your administrator has not turned on AI reading.'),
      findsOne,
    );
    expect(find.text('Take a photo'), findsNothing);
    expect(find.text('Choose file'), findsOne);
  });

  testWidgets('photos are offered when AI reading is on', (tester) async {
    await pump(tester, _Api(aiEnabled: true));
    expect(find.text('Take a photo'), findsOne);
  });

  testWidgets('saves only after every problem is settled, then can undo', (
    tester,
  ) async {
    final api = _Api();
    await pump(tester, api);
    await reachReview(tester);

    expect(find.text('Choose what "/" means.'), findsOne);
    expect(saveButton(tester).onPressed, isNull);

    await chooseMeaning(tester);
    expect(saveButton(tester).onPressed, isNotNull);

    await tapOn(tester, find.byKey(const ValueKey<String>('import-save')));
    expect(find.text('Attendance saved'), findsOne);
    expect(api.saved.single['checksum'], 'checksum-1');
    expect(
      (api.saved.single['plan'] as Map<String, dynamic>)['symbols'],
      <String, String>{'/': 'present'},
    );

    await tapOn(tester, find.text('Undo this import'));
    expect(find.text('Undo this import?'), findsOne);
    await tester.tap(find.text('Undo import'));
    await tester.pumpAndSettle();
    expect(api.undone, <String>['imp-1']);
    // Let the result toast finish.
    await tester.pump(const Duration(seconds: 7));
    await tester.pumpAndSettle();
  });

  testWidgets('a refused save explains itself and checks again', (
    tester,
  ) async {
    final api = _Api()..failNextSave = true;
    await pump(tester, api);
    await reachReview(tester);
    await chooseMeaning(tester);

    await tapOn(tester, find.byKey(const ValueKey<String>('import-save')));
    await settlePreview(tester);

    expect(
      find.textContaining('Attendance changed after your preview'),
      findsOne,
    );
    expect(find.text('Attendance saved'), findsNothing);
    expect(api.saved, isEmpty);
    expect(saveButton(tester).onPressed, isNotNull);
  });

  testWidgets('a cell can be corrected by tapping it', (tester) async {
    await pump(tester, _Api());
    await tapOn(
      tester,
      find.byKey(const ValueKey<String>('import-choose-file')),
    );

    await tapOn(tester, find.byKey(const ValueKey<String>('import-cell-1-2')));
    await tester.enterText(
      find.byKey(const ValueKey<String>('import-cell-input')),
      'A',
    );
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();

    expect(
      find.descendant(
        of: find.byKey(const ValueKey<String>('import-cell-1-2')),
        matching: find.text('A'),
      ),
      findsOne,
    );
  });

  testWidgets('the student name stays visible while the marks scroll', (
    tester,
  ) async {
    await pump(tester, _Api());
    await tapOn(
      tester,
      find.byKey(const ValueKey<String>('import-choose-file')),
    );
    final label = find.byKey(const ValueKey<String>('import-label-1'));
    await tester.ensureVisible(label);
    await tester.pumpAndSettle();
    final before = tester.getTopLeft(label);

    // Scroll the marks sideways.
    await tester.drag(
      find.byKey(const ValueKey<String>('import-cell-1-1')),
      const Offset(-200, 0),
    );
    await tester.pumpAndSettle();

    expect(tester.getTopLeft(label), before);
    expect(
      find.descendant(of: label, matching: find.textContaining('Reyes, Ana')),
      findsOne,
    );
    // Both halves of a row line up.
    expect(
      tester.getTopLeft(label).dy,
      closeTo(
        tester
            .getTopLeft(find.byKey(const ValueKey<String>('import-cell-1-2')))
            .dy,
        1.5,
      ),
    );
  });

  testWidgets('leaving with unsaved work asks first', (tester) async {
    await pump(tester, _Api());
    await tapOn(
      tester,
      find.byKey(const ValueKey<String>('import-choose-file')),
    );

    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.text('Leave the import?'), findsOne);

    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();
    expect(find.text('Check the date of every attendance column'), findsOne);
  });
}
