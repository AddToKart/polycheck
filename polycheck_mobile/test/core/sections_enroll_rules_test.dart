import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/polycheck_core.dart';

class _RecordingAdapter implements HttpClientAdapter {
  _RecordingAdapter({this.status = 201, this.body = const <String, dynamic>{}});

  final int status;
  final Map<String, dynamic> body;
  Object? lastBody;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    lastBody = options.data;
    return ResponseBody.fromString(
      jsonEncode(body),
      status,
      headers: <String, List<String>>{
        Headers.contentTypeHeader: <String>[Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

SectionsApi _api(_RecordingAdapter adapter) => SectionsApi(
  Dio(BaseOptions(baseUrl: 'https://example.test/api'))
    ..httpClientAdapter = adapter,
);

const _input = EnrollStudentInput(
  sectionId: 'sec-1',
  studentId: '2026-01234',
  studentName: 'Ben Cruz',
);

void main() {
  group('adding a student by hand', () {
    test('sends no confirmation unless the professor gave one', () async {
      final adapter = _RecordingAdapter();

      await _api(adapter).enrollStudent(_input);

      expect(adapter.lastBody, <String, dynamic>{
        'studentId': '2026-01234',
        'studentName': 'Ben Cruz',
      });
    });

    test('sends the confirmation to add another program', () async {
      final adapter = _RecordingAdapter();

      await _api(adapter).enrollStudent(_input, allowDifferentProgram: true);

      expect((adapter.lastBody as Map)['allowDifferentProgram'], true);
    });

    test('keeps the server code so the app can ask before adding', () async {
      final adapter = _RecordingAdapter(
        status: 409,
        body: <String, dynamic>{
          'message':
              'This student is in BSEDEN, but this section is for BSIT students.',
          'code': 'student_program_mismatch',
        },
      );

      await expectLater(
        _api(adapter).enrollStudent(_input),
        throwsA(
          isA<ApiRequestError>()
              .having((error) => error.code, 'code', 'student_program_mismatch')
              .having((error) => error.message, 'message', contains('BSIT')),
        ),
      );
    });
  });

  group('roster marks', () {
    Map<String, dynamic> row({bool? retake, bool? other}) => <String, dynamic>{
      'id': 'student-1',
      'fullName': 'Ana Reyes',
      'role': 'student',
      'studentId': '2026-01234',
      'attendance': <String, dynamic>{
        'present': 1,
        'late': 0,
        'absent': 0,
        'disputed': 0,
      },
      'isRetake': ?retake,
      'differentProgram': ?other,
    };

    test('reads a retake and another program', () {
      final student = SectionStudent.fromJson(row(retake: true, other: true));

      expect(student.isRetake, isTrue);
      expect(student.differentProgram, isTrue);
    });

    test('an older server sends no marks, so nobody is marked', () {
      final student = SectionStudent.fromJson(row());

      expect(student.isRetake, isFalse);
      expect(student.differentProgram, isFalse);
    });
  });
}
