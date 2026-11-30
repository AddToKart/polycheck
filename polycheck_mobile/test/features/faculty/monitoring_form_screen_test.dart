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
  _Api({this.canEdit = true, this.empty = false}) : super(Dio());

  final bool canEdit;
  final bool empty;
  final List<String?> asked = <String?>[];
  final List<Map<String, String>> settings = <Map<String, String>>[];
  final List<Map<String, String>> details = <Map<String, String>>[];

  @override
  Future<MonitoringFormPreview> preview(
    String sectionId, {
    String? month,
  }) async {
    asked.add(month);
    return MonitoringFormPreview.fromJson(
      _preview(canEdit: canEdit, empty: empty),
    );
  }

  @override
  Future<void> saveSettings(
    String sectionId, {
    required String printedName,
    required String onlinePlatform,
    required String meetingLink,
  }) async => settings.add(<String, String>{
    'printedName': printedName,
    'onlinePlatform': onlinePlatform,
    'meetingLink': meetingLink,
  });

  @override
  Future<ClassDetailsView> classDetails(String sessionId) async =>
      ClassDetailsView.fromJson(<String, dynamic>{
        'sessionId': sessionId,
        'sectionId': 'sec-1',
        'mode': 'online',
        'details': <String, dynamic>{},
        'sectionDefaults': <String, dynamic>{'onlinePlatform': 'Zoom'},
        'held': true,
        'canEdit': true,
      });

  @override
  Future<void> saveClassDetails(
    String sessionId, {
    required String onlinePlatform,
    required String meetingLink,
    required String activities,
    required String teachingStrategy,
  }) async => details.add(<String, String>{
    'sessionId': sessionId,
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

  testWidgets('saves names and the meeting, refusing a script link', (
    tester,
  ) async {
    final api = _Api();
    await pump(tester, api);
    Finder field(String key) => find.descendant(
      of: find.byKey(ValueKey<String>(key)),
      matching: find.byType(TextField),
    );

    await tester.enterText(field('monitoring-name'), 'Prof. Juan Dela Cruz');
    await tester.enterText(field('monitoring-link'), 'javascript:alert(1)');
    await tester.pumpAndSettle();
    expect(find.text('Paste the whole link, starting with https://'), findsOne);
    expect(button(tester, 'monitoring-save').onPressed, isNull);

    await tester.enterText(
      field('monitoring-link'),
      'https://teams.microsoft.com/l/x',
    );
    await tester.pumpAndSettle();
    expect(find.textContaining('Save your names'), findsOne);
    await tapOn(tester, find.byKey(const ValueKey<String>('monitoring-save')));

    expect(api.settings.single, <String, String>{
      'printedName': 'Prof. Juan Dela Cruz',
      'onlinePlatform': '',
      'meetingLink': 'https://teams.microsoft.com/l/x',
    });
    // The CampusToast timer must finish before the test ends.
    await tester.pump(const Duration(seconds: 6));
  });

  testWidgets('saves one class’s details from its sheet', (tester) async {
    final api = _Api();
    await pump(tester, api);

    await tapOn(
      tester,
      find.byKey(const ValueKey<String>('monitoring-details-ses-1')),
    );
    await tester.enterText(
      find.descendant(
        of: find.byKey(const ValueKey<String>('class-details-activities')),
        matching: find.byType(TextField),
      ),
      'Group reporting',
    );
    await tapOn(
      tester,
      find.byKey(const ValueKey<String>('class-details-save')),
    );

    expect(api.details.single, <String, String>{
      'sessionId': 'ses-1',
      'activities': 'Group reporting',
    });
    await tester.pump(const Duration(seconds: 6));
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
