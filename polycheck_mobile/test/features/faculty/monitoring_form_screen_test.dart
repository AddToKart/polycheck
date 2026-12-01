import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/polycheck_core.dart';
import 'package:polycheck_mobile/src/features/faculty/presentation/monitoring_form_screen.dart';

import '../../helpers/auth_harness.dart';

Map<String, dynamic> _preview({bool canEdit = true, bool empty = false}) =>
    <String, dynamic>{
      'sectionId': 'sec-1',
      'courseSection': 'BSIT 3-1',
      'subjectCode': 'SUBJ 101',
      'subjectName': 'Sample Subject',
      'semester': 'First Semester, AY 2026-2027',
      'month': '2026-10',
      'months': <String>['2026-11', '2026-10'],
      'facultyName': 'Juan Dela Cruz',
      'printedName': null,
      'academicHeadName': 'Dr. Head',
      'campusDirectorName': null,
      'onlinePlatform': null,
      'meetingLink': null,
      'canEdit': canEdit,
      'notHeld': empty ? 0 : 1,
      'classes': <dynamic>[
        if (!empty)
          <String, dynamic>{
            'sessionId': 'ses-1',
            'date': '2026-10-03',
            'startTime': '17:30',
            'endTime': '19:30',
            'mode': 'online',
            'room': null,
            'platform': null,
            'meetingLink': null,
            'details': <String, dynamic>{},
            'attendance': <String, dynamic>{
              'students': 28,
              'present': 25,
              'late': 2,
              'absent': 1,
            },
            'photoCount': 0,
            'warnings': <String>['Online class without a platform'],
          },
      ],
    };

class _Api extends MonitoringFormApi {
  _Api({
    this.canEdit = true,
    this.empty = false,
    this.mode = 'online',
    this.canMarkHeldOnline = false,
    this.savedMeeting,
    this.rows,
  }) : super(Dio());

  /// Replaces the single sample class.
  final List<Map<String, dynamic>>? rows;

  final String mode;
  final bool canMarkHeldOnline;
  final String? savedMeeting;

  final bool canEdit;
  final bool empty;
  final List<String?> asked = <String?>[];
  final List<String> settings = <String>[];
  int removedMeetings = 0;
  final List<Map<String, Object?>> details = <Map<String, Object?>>[];

  @override
  Future<MonitoringFormPreview> preview(
    String sectionId, {
    String? month,
  }) async {
    asked.add(month);
    return MonitoringFormPreview.fromJson(<String, dynamic>{
      ..._preview(canEdit: canEdit, empty: empty),
      if (rows != null) 'classes': rows,
      'meetingLink': removedMeetings > 0 ? null : savedMeeting,
    });
  }

  @override
  Future<void> saveSettings(
    String sectionId, {
    required String printedName,
  }) async => settings.add(printedName);

  @override
  Future<void> removeSectionMeeting(String sectionId) async =>
      removedMeetings += 1;

  @override
  Future<ClassDetailsView> classDetails(String sessionId) async =>
      ClassDetailsView.fromJson(<String, dynamic>{
        'sessionId': sessionId,
        'sectionId': 'sec-1',
        'mode': mode,
        'details': <String, dynamic>{},
        'sectionDefaults': <String, dynamic>{},
        'held': true,
        'canMarkHeldOnline': canMarkHeldOnline,
        'canEdit': true,
      });

  @override
  Future<void> saveClassDetails(
    String sessionId, {
    String? onlinePlatform,
    String? meetingLink,
    bool? heldOnline,
    String? activities,
    String? teachingStrategy,
  }) async => details.add(<String, Object?>{
    'sessionId': sessionId,
    'onlinePlatform': onlinePlatform,
    'meetingLink': meetingLink,
    'heldOnline': heldOnline,
    'activities': activities,
  });
}

void main() {
  Future<void> pump(WidgetTester tester, _Api api) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final container = ProviderContainer(
      overrides: <Override>[
        sessionProvider.overrideWith(() => FakeSessionController(testFaculty)),
        monitoringFormApiProvider.overrideWithValue(api),
      ],
    );
    addTearDown(container.dispose);
    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          theme: BrandTheme.light,
          home: const MonitoringFormScreen(sectionId: 'sec-1'),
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

  CampusButton button(WidgetTester tester, String key) =>
      tester.widget<CampusButton>(find.byKey(ValueKey<String>(key)));

  testWidgets('lists the classes held with counts and what to check', (
    tester,
  ) async {
    await pump(tester, _Api());

    expect(find.text('25 present · 2 late · 1 absent of 28'), findsOne);
    expect(find.text('Online class without a platform'), findsOne);
    expect(find.textContaining('1 scheduled class was not held'), findsOne);
    expect(find.textContaining('Approved by: blank line'), findsOne);
    expect(button(tester, 'monitoring-download').onPressed, isNotNull);
    expect(button(tester, 'monitoring-save').onPressed, isNull);
  });

  Finder field(String key) => find.descendant(
    of: find.byKey(ValueKey<String>(key)),
    matching: find.byType(TextField),
  );

  const save = ValueKey<String>('class-details-save');
  Future<void> openDetails(WidgetTester tester) => tapOn(
    tester,
    find.byKey(const ValueKey<String>('monitoring-details-ses-1')),
  );

  testWidgets('saves only the printed name; no section meeting is typed', (
    tester,
  ) async {
    final api = _Api();
    await pump(tester, api);
    expect(find.textContaining('Usual'), findsNothing);
    expect(
      find.byKey(const ValueKey<String>('monitoring-remove-meeting')),
      findsNothing,
    );

    await tester.enterText(field('monitoring-name'), 'Prof. Juan Dela Cruz');
    await tester.pumpAndSettle();
    expect(find.textContaining('Save your name'), findsOne);
    await tapOn(tester, find.byKey(const ValueKey<String>('monitoring-save')));

    expect(api.settings, <String>['Prof. Juan Dela Cruz']);
    // The CampusToast timer must finish before the test ends.
    await tester.pump(const Duration(seconds: 6));
  });

  testWidgets('removes a section meeting saved by an older version', (
    tester,
  ) async {
    final api = _Api(savedMeeting: 'https://zoom.us/j/9');
    await pump(tester, api);
    expect(find.textContaining('saved one: https://zoom.us/j/9'), findsOne);

    await tapOn(
      tester,
      find.byKey(const ValueKey<String>('monitoring-remove-meeting')),
    );

    expect(api.removedMeetings, 1);
    expect(find.textContaining('saved one:'), findsNothing);
    await tester.pump(const Duration(seconds: 6));
  });

  testWidgets('an online class names the platform from its link', (
    tester,
  ) async {
    final api = _Api();
    await pump(tester, api);
    await openDetails(tester);

    await tester.enterText(field('meeting-link'), 'javascript:alert(1)');
    await tester.pumpAndSettle();
    expect(find.textContaining('Paste the whole meeting link'), findsOne);
    expect(button(tester, 'class-details-save').onPressed, isNull);

    await tester.enterText(
      field('meeting-link'),
      'https://meet.google.com/abc-defg-hij',
    );
    await tester.enterText(
      field('class-details-activities'),
      'Group reporting',
    );
    await tester.pumpAndSettle();
    await tapOn(tester, find.byKey(save));

    expect(api.details.single, <String, Object?>{
      'sessionId': 'ses-1',
      'onlinePlatform': 'Google Meet',
      'meetingLink': 'https://meet.google.com/abc-defg-hij',
      'heldOnline': null,
      'activities': 'Group reporting',
    });
    await tester.pump(const Duration(seconds: 6));
  });

  testWidgets('a scanned face-to-face class sends no meeting', (tester) async {
    final api = _Api(mode: 'in_person');
    await pump(tester, api);
    await openDetails(tester);

    expect(find.byKey(const ValueKey<String>('meeting-link')), findsNothing);
    expect(find.text('Held online'), findsNothing);
    await tapOn(tester, find.byKey(save));

    expect(api.details.single['meetingLink'], isNull);
    expect(api.details.single['heldOnline'], isNull);
    await tester.pump(const Duration(seconds: 6));
  });

  testWidgets('an unscanned class can be marked as held online', (
    tester,
  ) async {
    final api = _Api(mode: 'in_person', canMarkHeldOnline: true);
    await pump(tester, api);
    await openDetails(tester);

    await tapOn(tester, find.text('Held online'));
    await tester.enterText(field('meeting-link'), 'https://zoom.us/j/7');
    await tester.pumpAndSettle();
    await tapOn(tester, find.byKey(save));

    expect(api.details.single['heldOnline'], true);
    expect(api.details.single['onlinePlatform'], 'Zoom');
    await tester.pump(const Duration(seconds: 6));
  });

  List<Map<String, dynamic>> month() {
    final first = Map<String, dynamic>.from(
      (_preview()['classes'] as List<dynamic>).first as Map,
    )..['warnings'] = <String>[];
    return <Map<String, dynamic>>[
      first,
      <String, dynamic>{...first, 'sessionId': 'ses-2', 'date': '2026-10-10'},
      <String, dynamic>{
        ...first,
        'sessionId': 'ses-3',
        'date': '2026-10-17',
        'mode': 'in_person',
        'online': false,
        'room': 'Room 204',
        'canMarkHeldOnline': true,
      },
    ];
  }

  String figure(WidgetTester tester, String label) => tester
      .widget<Text>(find.byKey(ValueKey<String>('monitoring-figure-$label')))
      .data!;

  const saveMeetings = ValueKey<String>('monitoring-save-meetings');

  testWidgets('takes a month of links on the list and saves them together', (
    tester,
  ) async {
    final api = _Api(rows: month());
    await pump(tester, api);
    expect(figure(tester, 'Online'), '2');
    expect(figure(tester, 'Online without a link'), '2');
    expect(find.byKey(saveMeetings), findsNothing);

    await tester.ensureVisible(field('meeting-ses-1-link'));
    await tester.enterText(
      field('meeting-ses-1-link'),
      'https://meet.google.com/abc-defg-hij',
    );
    await tester.pumpAndSettle();
    expect(find.text('1 class with unsaved changes'), findsOne);

    await tapOn(
      tester,
      find.byKey(const ValueKey<String>('monitoring-copy-ses-1')),
    );
    expect(find.text('2 classes with unsaved changes'), findsOne);
    await tester.tap(find.byKey(saveMeetings));
    await tester.pumpAndSettle();

    expect(api.details, <Map<String, Object?>>[
      for (final id in <String>['ses-1', 'ses-2'])
        <String, Object?>{
          'sessionId': id,
          'onlinePlatform': 'Google Meet',
          'meetingLink': 'https://meet.google.com/abc-defg-hij',
          'heldOnline': null,
          'activities': null,
        },
    ]);
    expect(find.byKey(saveMeetings), findsNothing);
    await tester.pump(const Duration(seconds: 6));
  });

  testWidgets('marks a class held online from the list; a bad link waits', (
    tester,
  ) async {
    final api = _Api(rows: month());
    await pump(tester, api);

    await tapOn(
      tester,
      find.byKey(const ValueKey<String>('monitoring-online-ses-3')),
    );
    await tester.ensureVisible(field('meeting-ses-3-link'));
    await tester.enterText(field('meeting-ses-3-link'), 'javascript:alert(1)');
    await tester.pumpAndSettle();
    expect(button(tester, 'monitoring-save-meetings').onPressed, isNull);

    await tester.enterText(field('meeting-ses-3-link'), 'https://zoom.us/j/7');
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(saveMeetings));
    await tester.pumpAndSettle();

    expect(api.details.single['sessionId'], 'ses-3');
    expect(api.details.single['heldOnline'], true);
    expect(api.details.single['onlinePlatform'], 'Zoom');
    await tester.pump(const Duration(seconds: 6));
  });

  testWidgets('discards typed meetings without saving them', (tester) async {
    final api = _Api(rows: month());
    await pump(tester, api);
    await tester.ensureVisible(field('meeting-ses-1-link'));
    await tester.enterText(field('meeting-ses-1-link'), 'https://zoom.us/j/1');
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const ValueKey<String>('monitoring-discard')));
    await tester.pumpAndSettle();

    expect(find.byKey(saveMeetings), findsNothing);
    expect(
      tester.widget<TextField>(field('meeting-ses-1-link')).controller!.text,
      isEmpty,
    );
    expect(api.details, isEmpty);
  });

  testWidgets('an administrator can download but not change', (tester) async {
    await pump(tester, _Api(canEdit: false));

    expect(find.byKey(const ValueKey<String>('monitoring-name')), findsNothing);
    expect(
      find.byKey(const ValueKey<String>('monitoring-details-ses-1')),
      findsNothing,
    );
    expect(button(tester, 'monitoring-download').onPressed, isNotNull);
  });

  testWidgets('a month without classes cannot be downloaded', (tester) async {
    await pump(tester, _Api(empty: true));

    expect(find.text('No classes were held this month.'), findsOne);
    expect(button(tester, 'monitoring-download').onPressed, isNull);
  });

  test('labels months and accepts only web links', () {
    expect(monitoringMonthLabel('2026-10'), 'October 2026');
    expect(isWebLink('https://meet.google.com/abc'), isTrue);
    for (final bad in <String>[
      'javascript:alert(1)',
      'file:///etc/passwd',
      'meet.google.com/abc',
      'https://a b.com',
    ]) {
      expect(isWebLink(bad), isFalse, reason: bad);
    }
  });
}
