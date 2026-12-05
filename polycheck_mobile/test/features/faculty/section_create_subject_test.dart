import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/polycheck_core.dart';
import 'package:polycheck_mobile/src/features/faculty/presentation/section_create_screen.dart';
import 'package:polycheck_mobile/src/features/faculty/presentation/widgets/subject_catalog_sheet.dart';

import '../../helpers/auth_harness.dart';

class _CatalogSubjectsApi extends SubjectsApi {
  _CatalogSubjectsApi() : super(Dio());

  @override
  Future<List<Subject>> getSubjectCatalog({String? q}) async => const [
    Subject(id: 'subj-1', name: 'Software Engineering', code: 'COMP 20043'),
    Subject(id: 'subj-2', name: 'Discrete Mathematics', code: 'MATH 20013'),
  ];

  @override
  Future<Subject> getSubject(String id) async => const Subject(
    id: 'subj-1',
    name: 'Software Engineering',
    code: 'COMP 20043',
  );
}

class _LongCatalogApi extends SubjectsApi {
  _LongCatalogApi() : super(Dio());

  int loads = 0;

  @override
  Future<List<Subject>> getSubjectCatalog({String? q}) async {
    loads += 1;
    return <Subject>[
      for (var number = 22; number >= 1; number -= 1)
        Subject(
          id: 'subj-$number',
          name: 'Sample Subject $number',
          code: 'SUBJ $number',
        ),
      const Subject(
        id: 'subj-own',
        name: 'Financial Management',
        code: 'ACCO 305',
        mine: true,
        awaitingApproval: true,
      ),
    ];
  }
}

class _RecordingSectionsApi extends SectionsApi {
  _RecordingSectionsApi() : super(Dio());

  final List<CreateSectionInput> created = <CreateSectionInput>[];

  @override
  Future<Section> createSection(CreateSectionInput input) async {
    created.add(input);
    return Section(
      id: 'sec-new',
      subjectId: input.subjectId,
      section: input.section,
      course: input.course,
      room: input.room,
      semester: input.semester,
      teacherId: 'teacher-1',
    );
  }
}

Future<void> _pumpCreate(
  WidgetTester tester, {
  required _RecordingSectionsApi sectionsApi,
  String? subjectId,
}) async {
  tester.view.physicalSize = const Size(1080, 3000);
  tester.view.devicePixelRatio = 1.0;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);

  await tester.pumpWidget(
    ProviderScope(
      overrides: <Override>[
        sessionProvider.overrideWith(() => FakeSessionController(testFaculty)),
        subjectsApiProvider.overrideWithValue(_CatalogSubjectsApi()),
        sectionsApiProvider.overrideWithValue(sectionsApi),
      ],
      child: MaterialApp(
        theme: BrandTheme.light,
        home: SectionCreateScreen(subjectId: subjectId),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('without a deep link the form opens with the subject picker', (
    tester,
  ) async {
    await _pumpCreate(tester, sectionsApi: _RecordingSectionsApi());

    expect(
      find.byKey(const ValueKey('section-subject-picker')),
      findsOneWidget,
    );
    expect(find.text('Pick a subject from the catalog…'), findsOneWidget);
    // The course picker still renders below.
    expect(find.text('Select a course…'), findsOneWidget);
  });

  testWidgets('submitting without a subject is blocked with a field error', (
    tester,
  ) async {
    final sectionsApi = _RecordingSectionsApi();
    await _pumpCreate(tester, sectionsApi: sectionsApi);

    await tester.ensureVisible(
      find.byKey(const ValueKey<String>('section-name-switch')),
    );
    await tester.tap(find.byKey(const ValueKey<String>('section-name-switch')));
    await tester.pumpAndSettle();
    await tester.enterText(
      find.widgetWithText(CampusTextField, 'Section'),
      'A',
    );
    await tester.tap(find.text('Create section'));
    await tester.pumpAndSettle();

    expect(find.text('Choose a subject.'), findsOneWidget);
    expect(sectionsApi.created, isEmpty);
  });

  testWidgets('picking a catalog subject sets the chip and unblocks submit', (
    tester,
  ) async {
    final sectionsApi = _RecordingSectionsApi();
    await _pumpCreate(tester, sectionsApi: sectionsApi);

    await tester.tap(find.byKey(const ValueKey('section-subject-picker')));
    await tester.pumpAndSettle();

    // The catalog sheet lists the browse list (no sections leak).
    expect(find.text('Software Engineering'), findsOneWidget);
    expect(find.text('COMP 20043'), findsOneWidget);
    expect(find.text('Discrete Mathematics'), findsOneWidget);
    expect(
      find.text('Not in the catalog? Create a new subject'),
      findsOneWidget,
    );
    expect(find.textContaining('once an administrator approves it'), findsOne);

    await tester.tap(find.text('Software Engineering'));
    await tester.pumpAndSettle();

    // The sheet closed and the header subtitle carries the picked subject.
    expect(find.text('Software Engineering · COMP 20043'), findsOneWidget);
    expect(find.byKey(const ValueKey('section-subject-picker')), findsNothing);

    await tester.ensureVisible(
      find.byKey(const ValueKey<String>('section-name-switch')),
    );
    await tester.tap(find.byKey(const ValueKey<String>('section-name-switch')));
    await tester.pumpAndSettle();
    await tester.enterText(
      find.widgetWithText(CampusTextField, 'Section'),
      'A',
    );
    await tester.tap(find.text('Create section'));
    await tester.pumpAndSettle();

    // Still blocked: course and default room are required.
    expect(find.text('Choose the section course.'), findsOneWidget);
    expect(sectionsApi.created, isEmpty);
  });

  testWidgets('the catalog escape hatch explains the review flow', (
    tester,
  ) async {
    await _pumpCreate(tester, sectionsApi: _RecordingSectionsApi());

    await tester.tap(find.byKey(const ValueKey('section-subject-picker')));
    await tester.pumpAndSettle();

    expect(
      find.text('Not in the catalog? Create a new subject'),
      findsOneWidget,
    );
    expect(find.textContaining('once an administrator approves it'), findsOne);
  });

  testWidgets('the prefilled deep-link path still loads its subject', (
    tester,
  ) async {
    await _pumpCreate(
      tester,
      sectionsApi: _RecordingSectionsApi(),
      subjectId: 'subj-1',
    );

    // No picker: the subject arrived through the deep link.
    expect(find.byKey(const ValueKey('section-subject-picker')), findsNothing);
    expect(find.text('Software Engineering · COMP 20043'), findsOneWidget);
  });

  testWidgets('the picker shows ten a page, in code order, and finds at once', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1080, 3200);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final api = _LongCatalogApi();
    await tester.pumpWidget(
      ProviderScope(
        overrides: <Override>[subjectsApiProvider.overrideWithValue(api)],
        child: MaterialApp(
          theme: BrandTheme.light,
          home: const Scaffold(
            body: SingleChildScrollView(child: SubjectCatalogSheet()),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Page 1 of 3'), findsOne);
    // "SUBJ 2" comes before "SUBJ 10".
    expect(find.text('SUBJ 2'), findsOne);
    expect(find.text('SUBJ 11'), findsNothing);
    await tester.tap(find.byKey(const ValueKey('pager-next')));
    await tester.pumpAndSettle();
    expect(find.text('SUBJ 11'), findsOne);

    await tester.tap(find.text('My subjects (1)'));
    await tester.pumpAndSettle();
    expect(find.text('ACCO 305'), findsOne);
    expect(find.text('YOURS · WAITING FOR APPROVAL'), findsOne);
    expect(find.text('SUBJ 2'), findsNothing);

    await tester.tap(find.text('All (23)'));
    await tester.enterText(find.byType(TextField), 'subject 22');
    await tester.pumpAndSettle();
    expect(find.text('SUBJ 22'), findsOne);
    expect(api.loads, 1);
  });

  test('only a server that says so marks a subject as waiting', () {
    Subject read(Map<String, dynamic> extra) => Subject.fromJson(
      <String, dynamic>{'id': 's', 'name': 'N', 'code': 'C', ...extra},
    );
    expect(read({'approvedAt': null}).awaitingApproval, isTrue);
    expect(
      read({'approvedAt': '2026-11-30T00:00:00Z'}).awaitingApproval,
      isFalse,
    );
    // An older server sends no approval at all.
    expect(read({}).awaitingApproval, isFalse);
  });
}
