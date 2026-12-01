import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:file_selector/file_selector.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/api/api_providers.dart';
import 'package:polycheck_mobile/src/core/api/users_api.dart';
import 'package:polycheck_mobile/src/features/admin/presentation/widgets/bulk_import_sheet.dart';

void main() {
  for (final isPdf in [false, true]) {
    final fileName = isPdf ? 'students.pdf' : 'students.xlsx';
    testWidgets('$fileName reaches student column mapping and review', (
      tester,
    ) async {
      final dio = Dio();
      final requests = <RequestOptions>[];
      dio.interceptors.add(
        InterceptorsWrapper(
          onRequest: (request, handler) {
            requests.add(request);
            final data = switch (request.path) {
              '/users/students/import/file' => {
                'source': isPdf ? 'pdf_text' : 'excel',
                'fileName': fileName,
                'tables': [
                  if (!isPdf)
                    {
                      'id': 'cover',
                      'label': 'Cover',
                      'rows': [
                        ['Registrar roster'],
                      ],
                    },
                  {
                    'id': 'roster',
                    'label': 'BSIT 1-A',
                    'rows': [
                      if (isPdf) ...[
                        ['Student No', 'Name', 'Email'],
                        [
                          '2024-00001-MN-0',
                          'Santos, Maria',
                          'maria@example.edu.ph',
                        ],
                      ] else ...[
                        ['Registrar roster'],
                        ['Student No', 'Last Name', 'First Name', 'Email'],
                        [
                          '2024-00001-MN-0',
                          'Santos',
                          'Maria',
                          'maria@example.edu.ph',
                        ],
                      ],
                    ],
                  },
                ],
              },
              '/users/students/import' => {
                'mode': 'validate',
                'conflictMode': 'skip_existing',
                'rowChecksum': 'validated',
                'summary': {'total': 1, 'valid': 1, 'new': 1},
              },
              _ => throw StateError('Unexpected path: ${request.path}'),
            };
            handler.resolve(
              Response<dynamic>(requestOptions: request, data: data),
            );
          },
        ),
      );
      final picked = XFile.fromData(
        Uint8List.fromList(utf8.encode('test file bytes')),
        path: fileName,
      );
      var imported = false;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            usersApiProvider.overrideWithValue(UsersApi(dio)),
            studentImportFilePickerProvider.overrideWithValue(
              () async => picked,
            ),
          ],
          child: MaterialApp(
            home: Scaffold(
              body: SingleChildScrollView(
                child: BulkImportSheet(onImported: () => imported = true),
              ),
            ),
          ),
        ),
      );

      await tester.tap(find.text('Choose file'));
      await tester.pumpAndSettle();
      expect(find.text(fileName), findsOneWidget);
      final form = requests.single.data as FormData;
      expect(form.files.single.key, 'file');
      expect(form.files.single.value.filename, fileName);
      if (isPdf) {
        expect(
          find.text(
            'Compare the mapped columns with the original PDF before importing.',
          ),
          findsOneWidget,
        );
      } else {
        await tester.tap(find.text('Cover'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('BSIT 1-A').last);
        await tester.pumpAndSettle();
        expect(find.text('Full Name'), findsOneWidget);
      }

      final validate = find.text('Validate rows');
      await tester.ensureVisible(validate);
      await tester.tap(validate);
      await tester.pumpAndSettle();

      expect(requests.last.path, '/users/students/import');
      final body = requests.last.data as Map<String, dynamic>;
      expect(body['mode'], 'validate');
      expect(
        (body['rows'] as List).single,
        containsPair('studentId', '2024-00001-MN-0'),
      );
      expect(
        (body['rows'] as List).single,
        containsPair('fullName', 'Santos, Maria'),
      );
      expect(
        (body['rows'] as List).single,
        containsPair('rowNumber', isPdf ? 2 : 3),
      );
      expect(imported, isFalse);
    });
  }
}
