import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/api/api_providers.dart';
import 'package:polycheck_mobile/src/core/api/docs_api.dart';
import 'package:polycheck_mobile/src/core/models/attendance_export.dart';
import 'package:polycheck_mobile/src/core/models/user.dart';
import 'package:polycheck_mobile/src/core/providers/session_provider.dart';
import 'package:polycheck_mobile/src/features/faculty/presentation/widgets/attendance_report_sheet.dart';

class _ReportSession extends SessionController {
  @override
  SessionState build() => const SessionState(
    status: SessionStatus.signedIn,
    user: User(id: 'teacher', fullName: 'Prof. Torres', role: UserRole.teacher),
  );
}

void main() {
  testWidgets(
    'weekly preset renders the preview and persists a per-account default',
    (tester) async {
      FlutterSecureStorage.setMockInitialValues(<String, String>{});
      final requests = <RequestOptions>[];
      final dio = Dio();
      dio.interceptors.add(
        InterceptorsWrapper(
          onRequest: (request, handler) {
            requests.add(request);
            if (!request.path.endsWith('/preview')) {
              handler.resolve(
                Response<dynamic>(
                  requestOptions: request,
                  data: <int>[37, 80, 68, 70],
                ),
              );
              return;
            }
            handler.resolve(
              Response<dynamic>(
                requestOptions: request,
                data: {
                  'title': 'Section attendance report',
                  'context': ['COMP 20043'],
                  'columns': ['Student number', 'Student', 'W1'],
                  'rows': [
                    ['2024-00001-MN-0', 'Santos, Maria', 'P'],
                  ],
                  'studentCount': 1,
                  'meetingCount': 1,
                  'shownMeetings': 1,
                  'legend': ['P · Present'],
                  'notes': [],
                  'signatureLines': [],
                },
              ),
            );
          },
        ),
      );
      final docs = DocsApi(dio);
      AttendanceReportChoice? picked;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            docsApiProvider.overrideWithValue(docs),
            sessionProvider.overrideWith(_ReportSession.new),
          ],
          child: MaterialApp(
            home: Scaffold(
              body: Builder(
                builder: (context) => TextButton(
                  onPressed: () async {
                    picked = await showAttendanceReportSheet(
                      context,
                      sectionId: 'sec-1',
                    );
                  },
                  child: const Text('Open report'),
                ),
              ),
            ),
          ),
        ),
      );

      await tester.tap(find.text('Open report'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Last 30 days'));
      await tester.tap(find.text('Customize attendance export'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Weekly Register'));
      await tester.pumpAndSettle();
      final percentage = find.text('Attendance percentage');
      await tester.ensureVisible(percentage);
      await tester.tap(percentage);
      await tester.pump(const Duration(milliseconds: 200));
      await tester.pumpAndSettle();

      expect(find.text('W1'), findsOneWidget);
      expect(requests.last.path, '/docs/section-attendance/sec-1/preview');
      expect(requests.last.queryParameters, {
        'range': '30',
        'layout': 'week',
        'details': 'totals,legend,signatures',
      });
      final save = find.text('Save as my default');
      await tester.ensureVisible(save);
      await tester.tap(save);
      await tester.pumpAndSettle();
      expect(
        find.text('Saved as your default on this device.'),
        findsOneWidget,
      );

      final pdf = find.byKey(const ValueKey('attendance-export-pdf'));
      await tester.ensureVisible(pdf);
      await tester.tap(pdf);
      await tester.pumpAndSettle();
      expect(picked?.range, '30');
      expect(picked?.options?.layout, AttendanceExportLayout.week);
      expect(
        picked?.options?.details,
        isNot(contains(AttendanceExportDetail.rate)),
      );
      await tester.runAsync(
        () => docs.sectionAttendance(
          'sec-1',
          format: picked!.format,
          range: picked!.range,
          options: picked!.options,
        ),
      );
      expect(requests.last.path, '/docs/section-attendance/sec-1');
      expect(requests.last.queryParameters, {
        'format': 'pdf',
        'range': '30',
        'layout': 'week',
        'details': 'totals,legend,signatures',
      });

      await tester.tap(find.text('Open report'));
      await tester.pumpAndSettle();
      await tester.tap(pdf);
      await tester.pumpAndSettle();
      expect(picked?.options?.layout, AttendanceExportLayout.week);
    },
  );
}
