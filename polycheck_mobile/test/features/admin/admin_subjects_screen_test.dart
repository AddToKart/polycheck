import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/polycheck_core.dart';
import 'package:polycheck_mobile/src/features/admin/presentation/admin_subjects_screen.dart';

import '../../helpers/auth_harness.dart';

class _FakeSubjectsApi extends SubjectsApi {
  _FakeSubjectsApi({this.archiveError}) : super(Dio());

  final Object? archiveError;
  final List<String> archived = <String>[];
  final List<String> approved = <String>[];

  @override
  Future<Subject> approveSubject(String id) async {
    approved.add(id);
    return Subject(id: id, name: 'X', code: 'X');
  }

  final List<String> restored = <String>[];
  final List<({String id, String? name, String? code})> updated =
      <({String id, String? name, String? code})>[];

  @override
  Future<List<Subject>> getSubjects() async => const [
    Subject(
      id: 'subj-catalog',
      name: 'Software Engineering',
      code: 'COMP 20043',
      description: 'Catalog subject',
    ),
    Subject(
      id: 'subj-teacher',
      name: 'Discrete Mathematics',
      code: 'MATH 20013',
      createdBy: SubjectCreatedBy(id: 'teacher-1', fullName: 'Prof. Cruz'),
      awaitingApproval: true,
    ),
  ];

  @override
  Future<List<Subject>> getArchivedSubjects() async => const [
    Subject(
      id: 'subj-old',
      name: 'Old Subject',
      code: 'OLD 10001',
      archivedAt: '2026-11-01T00:00:00Z',
    ),
  ];

  @override
  Future<SubjectLifecycle> archive(String id) async {
    final error = archiveError;
    if (error != null) throw error;
    archived.add(id);
    return SubjectLifecycle(
      subjectId: id,
      name: 'X',
      code: 'X',
      counts: const SubjectArchiveCounts(
        sections: 2,
        sessions: 12,
        attendanceRecords: 30,
      ),
    );
  }

  @override
  Future<SubjectLifecycle> restore(String id) async {
    restored.add(id);
    return SubjectLifecycle(subjectId: id, name: 'X', code: 'X');
  }

  @override
  Future<Subject> updateSubject(
    String id, {
    String? name,
    String? code,
    String? description,
  }) async {
    updated.add((id: id, name: name, code: code));
    return Subject(id: id, name: name ?? '', code: code ?? '');
  }
}

Future<void> _pumpSubjects(WidgetTester tester, _FakeSubjectsApi api) async {
  tester.view.physicalSize = const Size(1080, 3000);
  tester.view.devicePixelRatio = 1.0;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);

  await tester.pumpWidget(
    ProviderScope(
      overrides: <Override>[
        sessionProvider.overrideWith(() => FakeSessionController(testAdmin)),
        subjectsApiProvider.overrideWithValue(api),
      ],
      child: MaterialApp(
        theme: BrandTheme.light,
        home: const AdminSubjectsScreen(),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('lists the catalog with code chips and descriptions', (
    tester,
  ) async {
    await _pumpSubjects(tester, _FakeSubjectsApi());

    expect(find.text('Software Engineering'), findsOneWidget);
    expect(find.text('COMP 20043'), findsOneWidget);
    expect(find.text('Catalog subject'), findsOneWidget);
    expect(find.text('Discrete Mathematics'), findsOneWidget);
  });

  testWidgets('a professor’s waiting subject can be approved', (tester) async {
    final api = _FakeSubjectsApi();
    await _pumpSubjects(tester, api);

    expect(find.text('Added by Prof. Cruz'), findsOneWidget);
    await tester.tap(find.text('Waiting for approval (1)'));
    await tester.pumpAndSettle();
    expect(find.text('Software Engineering'), findsNothing);

    await tester.tap(
      find.byKey(const ValueKey('admin-subject-approve-subj-teacher')),
    );
    await tester.pumpAndSettle();
    expect(api.approved, isEmpty);
    await tester.tap(find.text('Approve').last);
    await tester.pumpAndSettle();

    expect(api.approved, <String>['subj-teacher']);
    // The CampusToast timer must finish before the test ends.
    await tester.pump(const Duration(seconds: 6));
  });

  testWidgets('search filters by name and code', (tester) async {
    await _pumpSubjects(tester, _FakeSubjectsApi());

    await tester.enterText(
      find.byKey(const ValueKey('admin-subject-search')),
      'discrete',
    );
    await tester.pumpAndSettle();

    expect(find.text('Discrete Mathematics'), findsOneWidget);
    expect(find.text('Software Engineering'), findsNothing);
  });

  testWidgets('the archived tab offers Restore', (tester) async {
    final api = _FakeSubjectsApi();
    await _pumpSubjects(tester, api);

    await tester.tap(find.text('Archived (1)'));
    await tester.pumpAndSettle();

    expect(find.text('Old Subject'), findsOneWidget);
    expect(
      find.byKey(const ValueKey('admin-subject-restore-subj-old')),
      findsOneWidget,
    );

    await tester.tap(
      find.byKey(const ValueKey('admin-subject-restore-subj-old')),
    );
    await tester.pumpAndSettle();

    expect(api.restored, ['subj-old']);
  });

  testWidgets('archive confirms, calls the API, and reports the counts', (
    tester,
  ) async {
    final api = _FakeSubjectsApi();
    await _pumpSubjects(tester, api);

    await tester.tap(
      find.byKey(const ValueKey('admin-subject-archive-subj-catalog')),
    );
    await tester.pumpAndSettle();

    expect(find.text('Archive COMP 20043?'), findsOneWidget);
    await tester.tap(find.text('Archive').last);
    await tester.pumpAndSettle();

    expect(api.archived, ['subj-catalog']);
    expect(find.textContaining('archived · 2 section(s)'), findsOneWidget);
  });

  testWidgets('an archive failure surfaces the server message', (tester) async {
    final api = _FakeSubjectsApi(
      archiveError: const ApiRequestError(
        message: 'A class is still running in this subject',
        status: 409,
      ),
    );
    await _pumpSubjects(tester, api);

    await tester.tap(
      find.byKey(const ValueKey('admin-subject-archive-subj-catalog')),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Archive').last);
    await tester.pumpAndSettle();

    expect(api.archived, isEmpty);
    expect(
      find.text('A class is still running in this subject'),
      findsOneWidget,
    );
  });

  testWidgets('the edit sheet saves through updateSubject', (tester) async {
    final api = _FakeSubjectsApi();
    await _pumpSubjects(tester, api);

    await tester.tap(
      find.byKey(const ValueKey('admin-subject-edit-subj-catalog')),
    );
    await tester.pumpAndSettle();

    await tester.enterText(
      find.byKey(const ValueKey('admin-subject-edit-name')),
      'Software Engineering II',
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('admin-subject-edit-save')));
    await tester.pumpAndSettle();

    expect(api.updated, hasLength(1));
    expect(api.updated.single.id, 'subj-catalog');
    expect(api.updated.single.name, 'Software Engineering II');
  });

  testWidgets('a duplicate code 409 shows inline in the edit sheet', (
    tester,
  ) async {
    final api = _DuplicateCodeSubjectsApi();
    await _pumpSubjects(tester, api);

    await tester.tap(
      find.byKey(const ValueKey('admin-subject-edit-subj-catalog')),
    );
    await tester.pumpAndSettle();

    await tester.enterText(
      find.byKey(const ValueKey('admin-subject-edit-code')),
      'MATH 20013',
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('admin-subject-edit-save')));
    await tester.pumpAndSettle();

    expect(
      find.text('A subject with this code already exists'),
      findsOneWidget,
    );
  });
}

class _DuplicateCodeSubjectsApi extends _FakeSubjectsApi {
  @override
  Future<Subject> updateSubject(
    String id, {
    String? name,
    String? code,
    String? description,
  }) async {
    throw const ApiRequestError(
      message: 'A subject with this code already exists',
      status: 409,
    );
  }
}
