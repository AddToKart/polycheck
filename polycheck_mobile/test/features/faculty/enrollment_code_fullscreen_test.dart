import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/features/faculty/presentation/section_detail_screen.dart';

void main() {
  testWidgets('shows the enrollment code big with copy and share', (
    tester,
  ) async {
    var copied = 0;
    var shared = 0;
    await tester.pumpWidget(
      MaterialApp(
        home: EnrollmentCodeFullscreen(
          code: 'ABC123',
          subjectName: 'Ethics',
          sectionLabel: 'Section 4-1 · BSIT',
          onCopy: () => copied += 1,
          onShare: () => shared += 1,
        ),
      ),
    );
    expect(find.text('ABC123'), findsOneWidget);
    expect(find.text('Ethics'), findsOneWidget);
    expect(
      find.text('Open PolyCheck, tap Enroll, and type this code.'),
      findsOneWidget,
    );
    await tester.tap(find.text('Copy'));
    await tester.tap(find.text('Share'));
    expect(copied, 1);
    expect(shared, 1);
  });
}
