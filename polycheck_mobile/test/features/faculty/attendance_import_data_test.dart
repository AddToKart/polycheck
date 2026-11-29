import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:image/image.dart' as img;
import 'package:polycheck_mobile/src/core/api/attendance_import_api.dart';
import 'package:polycheck_mobile/src/core/models/attendance.dart';
import 'package:polycheck_mobile/src/core/models/attendance_import.dart';
import 'package:polycheck_mobile/src/features/faculty/data/attendance_import_draft.dart';
import 'package:polycheck_mobile/src/features/faculty/data/import_page_image.dart';

const ImportScheduleSlot _monday = ImportScheduleSlot(
  day: 'Mon',
  startTime: '09:00',
  endTime: '10:30',
);

ImportDraft _draft() {
  final draft = ImportDraft.fromFile(
    ImportFileResult.fromJson(<String, dynamic>{
      'source': 'pdf_text',
      'fileName': 'record.pdf',
      'fileSha256': 'a' * 64,
      'tables': <dynamic>[
        <String, dynamic>{
          'id': 'page-1',
          'label': 'Page 1',
          'rows': <dynamic>[
            <String>['Student No.', 'Name', '8/3'],
            <String>['2024-00001-MN-0', 'Reyes, Ana', 'P'],
          ],
        },
      ],
      'pages': <dynamic>[
        <String, dynamic>{'page': 1, 'dataUrl': 'data:image/jpeg;base64,AAAA'},
      ],
      'warnings': <dynamic>[],
    }),
  );
  draft.applyAnalysis(
    ImportAnalysis.fromJson(<String, dynamic>{
      'layouts': <String, dynamic>{
        'page-1': <String, dynamic>{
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
        },
      },
      'symbols': <dynamic>[
        <String, dynamic>{'symbol': 'P', 'count': 1, 'mark': 'present'},
        <String, dynamic>{'symbol': '/', 'count': 1},
      ],
      'needsWeekOne': false,
      'schedule': <dynamic>[
        <String, dynamic>{
          'day': 'Mon',
          'startTime': '09:00',
          'endTime': '10:30',
        },
      ],
    }),
  );
  return draft;
}

ImportPageReading _reading(String id) =>
    ImportPageReading.fromJson(<String, dynamic>{
      'table': <String, dynamic>{
        'id': id,
        'label': 'Page',
        'rows': <dynamic>[
          <String>['Name', '?'],
          <String>['Reyes, Ana', '?'],
        ],
      },
      'unclearCells': <dynamic>[
        <String, dynamic>{
          'row': 1,
          'column': 1,
          'readings': <String>['P', 'A'],
        },
      ],
      'warnings': <dynamic>[],
      'pagesUsedToday': 1,
    });

class _Recorder implements HttpClientAdapter {
  RequestOptions? last;
  String body = '';

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    last = options;
    final bytes = <int>[];
    await for (final chunk
        in requestStream ?? const Stream<Uint8List>.empty()) {
      bytes.addAll(chunk);
    }
    body = latin1.decode(bytes);
    return ResponseBody.fromString(
      jsonEncode(<String, dynamic>{
        'source': 'excel',
        'fileName': 'record.xlsx',
        'tables': <dynamic>[],
        'pages': <dynamic>[],
        'warnings': <dynamic>[],
      }),
      201,
      headers: <String, List<String>>{
        Headers.contentTypeHeader: <String>[Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  group('draft', () {
    test('builds a plan without pictures, nulls or unchosen meanings', () {
      final draft = _draft();
      final plan = draft.buildPlan();
      final encoded = jsonEncode(plan);

      expect(encoded, isNot(contains('base64')));
      expect(encoded, isNot(contains('null')));
      expect(plan['symbols'], <String, String>{'P': 'present'});
      expect(plan['source'], 'pdf_text');
      final layout =
          (plan['tables'] as List<dynamic>).first as Map<String, dynamic>;
      expect((layout['layout'] as Map<String, dynamic>)['headerRow'], 0);
    });

    test('never overwrites a meaning the professor chose', () {
      final draft = _draft()..symbols['P'] = 'late';
      draft.applyAnalysis(
        const ImportAnalysis(
          layouts: <String, ImportLayout>{},
          symbols: <ImportSymbolCount>[
            ImportSymbolCount(symbol: 'P', count: 1, mark: 'present'),
          ],
          needsWeekOne: false,
          schedule: <ImportScheduleSlot>[_monday],
        ),
      );
      expect(draft.symbols['P'], 'late');
    });

    test('an AI reading makes it a scan and clears the old tick and picks', () {
      final draft = _draft()..addReading(_reading('page-1'), 'sent-1');
      expect(draft.source, 'scan');
      expect(draft.tables.single.imageDataUrl, 'sent-1');
      expect(draft.tables.single.unclearLeft, 2);

      draft.reviewedTableIds.add('page-1');
      draft.studentChoices.addAll(<String, String>{
        'page-1:1': 'ana',
        'page-2:1': 'ben',
      });
      draft.addReading(_reading('page-1'), 'sent-2');
      expect(draft.reviewedTableIds, isEmpty);
      expect(draft.studentChoices, <String, String>{'page-2:1': 'ben'});

      draft
        ..addReading(_reading('page-10'), 'x')
        ..addReading(_reading('page-2'), 'y');
      expect(draft.tables.map((t) => t.id), <String>[
        'page-1',
        'page-2',
        'page-10',
      ]);
    });

    test('left-out tables take their picks and ticks with them', () {
      final draft = _draft();
      draft.studentChoices['page-1:1'] = 'skip';
      draft.reviewedTableIds.add('page-1');
      draft.tables.single.include = false;

      final plan = draft.buildPlan();
      expect(plan['tables'], isEmpty);
      expect(plan['studentChoices'], isEmpty);
      expect(plan['reviewedTableIds'], isEmpty);
    });

    test('gives a column one job and moves single jobs', () {
      final draft = _draft();
      final layout = draft.tables.single.layout;
      final moved = setImportColumnRole(
        layout,
        2,
        'studentNumber',
        draft.blankSlot(),
      );
      expect(importColumnRole(moved, 2), 'studentNumber');
      expect(importColumnRole(moved, 0), 'ignore');
      expect(moved.meetingColumns, isEmpty);

      final total = setImportColumnRole(
        layout,
        2,
        'total_absent',
        draft.blankSlot(),
      );
      expect(importColumnRole(total, 2), 'total_absent');
      expect(
        setImportColumnRole(layout, 0, 'ignore', draft.blankSlot()).toJson(),
        isNot(contains('studentNumberColumn')),
      );
    });

    test(
      'a new date takes that weekday\'s time and drops the picked class',
      () {
        final draft = _draft();
        const old = ImportSlot(
          date: '',
          startTime: '13:00',
          endTime: '14:00',
          sessionId: 's1',
        );
        final next = draft.slotWithDate(old, DateTime(2026, 8, 10));
        expect(next.toJson(), <String, dynamic>{
          'date': '2026-08-10',
          'startTime': '09:00',
          'endTime': '10:30',
        });
      },
    );

    test('applies a picked class wherever the sheet uses that date', () {
      final draft = _draft()
        ..chooseSession(
          '2026-08-03',
          const ImportSessionChoice(
            sessionId: 's2',
            startTime: '15:00',
            endTime: '16:00',
          ),
        );
      expect(
        draft.tables.single.layout.meetingColumns.single.slots.single.sessionId,
        's2',
      );
    });
  });

  group('page preparation', () {
    Uint8List sheet() {
      final picture = img.Image(width: 600, height: 400);
      img.fill(picture, color: img.ColorRgb8(255, 255, 255));
      // A red band across the bottom stands in for signatures.
      img.fillRect(
        picture,
        x1: 0,
        y1: 300,
        x2: 599,
        y2: 399,
        color: img.ColorRgb8(200, 0, 0),
      );
      picture.exif.imageIfd['Make'] = 'SampleCamera';
      return Uint8List.fromList(img.encodeJpg(picture, quality: 95));
    }

    ({int r, int g, int b}) at(img.Image image, double x, double y) {
      final pixel = image.getPixel(
        (x * (image.width - 1)).round(),
        (y * (image.height - 1)).round(),
      );
      return (r: pixel.r.toInt(), g: pixel.g.toInt(), b: pixel.b.toInt());
    }

    test('covered areas are gone from the pixels that would be sent', () {
      final source = prepareImportSourceSync(sheet());
      final sent = img.decodeJpg(
        renderImportPageSync(
          source,
          const ImportPageEdits(
            covers: <ImportBox>[ImportBox(0, 0.72, 1, 0.28)],
          ),
        ),
      )!;

      for (final x in <double>[0.02, 0.5, 0.98]) {
        final pixel = at(sent, x, 0.9);
        expect(pixel.r, lessThan(30));
        expect(pixel.g, lessThan(30));
      }
      expect(at(sent, 0.5, 0.4).r, greaterThan(220));
      // The camera's hidden data does not travel.
      expect(sent.exif.imageIfd.isEmpty, isTrue);
    });

    test('crop cuts off the rest and covers follow a turn', () {
      final source = prepareImportSourceSync(sheet());
      final cropped = img.decodeJpg(
        renderImportPageSync(
          source,
          const ImportPageEdits(crop: ImportBox(0, 0, 1, 0.5)),
        ),
      )!;
      expect((cropped.width, cropped.height), (600, 200));

      const covered = ImportPageEdits(
        covers: <ImportBox>[ImportBox(0, 0.75, 1, 0.25)],
      );
      final turned = img.decodeJpg(
        renderImportPageSync(source, covered.turned()),
      )!;
      expect((turned.width, turned.height), (400, 600));
      // Turned clockwise, the bottom band is now on the left.
      expect(at(turned, 0.1, 0.5).r, lessThan(30));
      expect(at(turned, 0.9, 0.5).r, greaterThan(220));
    });

    test('four turns return, and a tap is not a box', () {
      var edits = const ImportPageEdits(
        covers: <ImportBox>[ImportBox(0.1, 0.2, 0.3, 0.1)],
      );
      for (var i = 0; i < 4; i++) {
        edits = edits.turned();
      }
      expect(edits.quarterTurns, 0);
      expect(edits.covers.single.x, closeTo(0.1, 1e-9));
      expect(edits.covers.single.height, closeTo(0.1, 1e-9));
      expect(importBoxFromDrag((x: 0.5, y: 0.5), (x: 0.501, y: 0.5)), isNull);
      expect(
        importBoxFromDrag((x: 0.8, y: 1.4), (x: 0.2, y: 0.6))!.height,
        closeTo(0.4, 1e-9),
      );
    });

    test('a drag stopping just short of an edge leaves no strip showing', () {
      final box = importBoxFromDrag((x: 0.001, y: 0.75), (x: 0.985, y: 0.996))!;
      expect((box.x, box.y, box.width, box.height), (0, 0.75, 1, 0.25));
      expect(
        importBoxFromDrag((x: 0.001, y: 0.5), (x: 0.015, y: 0.505)),
        isNull,
      );

      final sent = img.decodeJpg(
        renderImportPageSync(
          prepareImportSourceSync(sheet()),
          ImportPageEdits(covers: <ImportBox>[box]),
        ),
      )!;
      // Not one column of the signature band survives, edges included.
      for (final x in <int>[0, 1, sent.width - 2, sent.width - 1]) {
        expect(sent.getPixel(x, sent.height - 1).r, lessThan(30));
      }
    });

    test('refuses something that is not a picture', () {
      expect(
        () => prepareImportSourceSync(Uint8List.fromList(<int>[1, 2, 3])),
        throwsA(isA<ImportPageException>()),
      );
    });
  });

  group('wire format', () {
    test('uploads a file as multipart despite the JSON default', () async {
      final recorder = _Recorder();
      final dio = Dio(
        BaseOptions(
          baseUrl: 'https://example.test/api',
          contentType: Headers.jsonContentType,
        ),
      )..httpClientAdapter = recorder;

      await AttendanceImportApi(dio).readFile(
        'sec 1',
        Uint8List.fromList(<int>[80, 75, 3, 4]),
        'record.xlsx',
      );

      expect(recorder.last!.uri.path, '/api/attendance-import/sec%201/file');
      expect(
        recorder.last!.headers[Headers.contentTypeHeader].toString(),
        startsWith('multipart/form-data; boundary='),
      );
      expect(recorder.body, contains('name="file"'));
      expect(recorder.body, contains('filename="record.xlsx"'));
      expect(recorder.last!.receiveTimeout, const Duration(seconds: 90));
    });

    test(
      'a record carries the import marker, and older replies still read',
      () {
        Map<String, dynamic> record([String? importId]) => <String, dynamic>{
          'id': 'r1',
          'sessionId': 's1',
          'sectionId': 'sec-1',
          'studentId': 'u1',
          'studentName': 'Sample Student',
          'status': 'present',
          'importId': ?importId,
        };
        expect(AttendanceRecord.fromJson(record('imp-1')).importId, 'imp-1');
        expect(AttendanceRecord.fromJson(record()).importId, isNull);
      },
    );
  });
}
