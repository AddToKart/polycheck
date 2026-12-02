import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/polycheck_core.dart';

class _StubAdapter implements HttpClientAdapter {
  _StubAdapter(this.responseBody);

  final Map<String, dynamic> responseBody;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async => ResponseBody.fromString(
    jsonEncode(responseBody),
    201,
    headers: <String, List<String>>{
      Headers.contentTypeHeader: <String>[Headers.jsonContentType],
    },
  );

  @override
  void close({bool force = false}) {}
}

void main() {
  test('a refused scan keeps the server reason instead of breaking', () async {
    final api = AttendanceApi(
      Dio(BaseOptions(baseUrl: 'https://example.test/api'))
        ..httpClientAdapter = _StubAdapter(<String, dynamic>{
          'error': 'You are outside the session geofence',
        }),
    );

    await expectLater(
      api.submitScan(
        sessionId: 'sess-1',
        studentId: 'student-1',
        studentName: 'Test Student',
        lat: 14.8,
        lon: 120.9,
        deviceId: 'mobile-test',
        qrToken: 'token',
      ),
      throwsA(
        isA<ApiRequestError>()
            .having(
              (error) => error.message,
              'message',
              'You are outside the session geofence',
            )
            .having((error) => error.isNetworkFailure, 'offline', isFalse),
      ),
    );
  });
}
