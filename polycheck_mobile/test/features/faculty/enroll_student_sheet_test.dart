import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/polycheck_core.dart';
import 'package:polycheck_mobile/src/features/faculty/presentation/section_detail_screen.dart';

void main() {
  Future<List<String>> pumpSheet(
    WidgetTester tester, {
    EnrollCandidatePage page = const EnrollCandidatePage(
      students: <EnrollCandidate>[],
      more: false,
    ),
  }) async {
    final asked = <String>[];
    await tester.pumpWidget(
      MaterialApp(
        theme: BrandTheme.light,
        home: Scaffold(
          body: EnrollStudentSheet(
            search: (query) async {
              asked.add(query);
              return page;
            },
          ),
        ),
      ),
    );
    return asked;
  }

  testWidgets('asks the server once typing pauses, never for one letter', (
    tester,
  ) async {
    final asked = await pumpSheet(
      tester,
      page: const EnrollCandidatePage(
        students: <EnrollCandidate>[
          EnrollCandidate(
            id: 'user-1',
            studentId: '2023-00001-SM-0',
            fullName: 'Ben Cruz',
            program: 'BSIT',
            yearLevel: 3,
          ),
        ],
        more: true,
      ),
    );
    final field = find.byType(TextField);
    await tester.enterText(field, 'B');
    await tester.pump(const Duration(milliseconds: 400));
    expect(asked, isEmpty);
    expect(find.textContaining('Type at least 2 letters'), findsOneWidget);

    await tester.enterText(field, 'Be');
    await tester.pump(const Duration(milliseconds: 100));
    await tester.enterText(field, 'Ben');
    await tester.pump(const Duration(milliseconds: 400));
    await tester.pump();
    expect(asked, <String>['Ben']);
    expect(find.text('Ben Cruz'), findsOneWidget);
    expect(find.text('2023-00001-SM-0 · BSIT · Year 3'), findsOneWidget);
    expect(find.textContaining('More students match'), findsOneWidget);
  });

  testWidgets('says so when nobody matches', (tester) async {
    await pumpSheet(tester);
    await tester.enterText(find.byType(TextField), 'zz');
    await tester.pump(const Duration(milliseconds: 400));
    await tester.pump();
    expect(find.textContaining('No matching students'), findsOneWidget);
  });

  test('reads the server page', () {
    final page = EnrollCandidatePage.fromJson(<String, dynamic>{
      'students': <Map<String, dynamic>>[
        <String, dynamic>{
          'id': 'u1',
          'studentId': '2023-1',
          'fullName': 'Ana',
          'yearLevel': 2,
        },
      ],
      'more': false,
    });
    expect(page.students.single.id, 'u1');
    expect(page.students.single.yearLevel, 2);
    expect(page.more, isFalse);
  });
}
