import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/features/faculty/presentation/widgets/attendance_report_sheet.dart';

void main() {
  Future<void> openReportSheet(
    WidgetTester tester,
    void Function(AttendanceReportChoice? choice) onPicked,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Center(
            child: Builder(
              builder: (context) => ElevatedButton(
                onPressed: () async {
                  onPicked(await showAttendanceReportSheet(context));
                },
                child: const Text('open'),
              ),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
  }

  testWidgets('the report sheet picks a range and a format', (tester) async {
    AttendanceReportChoice? picked;
    await openReportSheet(tester, (value) => picked = value);

    expect(find.text('Whole semester'), findsOneWidget);

    await tester.tap(find.text('Last 30 days'));
    await tester.pump();
    await tester.tap(
      find.byKey(const ValueKey<String>('attendance-export-csv')),
    );
    await tester.pumpAndSettle();

    expect(picked?.format, 'csv');
    expect(picked?.range, '30');
  });

  testWidgets('the report sheet can export the whole semester as PDF', (
    tester,
  ) async {
    AttendanceReportChoice? picked;
    await openReportSheet(tester, (value) => picked = value);

    await tester.tap(find.text('Whole semester'));
    await tester.pump();
    await tester.tap(
      find.byKey(const ValueKey<String>('attendance-export-pdf')),
    );
    await tester.pumpAndSettle();

    expect(picked?.format, 'pdf');
    expect(picked?.range, 'all');
  });

  testWidgets('the session export sheet returns csv or pdf only', (
    tester,
  ) async {
    String? format;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Center(
            child: Builder(
              builder: (context) => ElevatedButton(
                onPressed: () async {
                  format = await showSessionExportSheet(context);
                },
                child: const Text('open'),
              ),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();

    // No range selector: one class meeting needs only a format.
    expect(find.text('Whole semester'), findsNothing);
    await tester.tap(find.byKey(const ValueKey<String>('session-export-pdf')));
    await tester.pumpAndSettle();

    expect(format, 'pdf');
  });
}
