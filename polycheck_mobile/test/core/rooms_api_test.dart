import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/api/rooms_api.dart';
import 'package:polycheck_mobile/src/core/models/room.dart';
import 'package:polycheck_mobile/src/core/network/api_error.dart';

class _StubAdapter implements HttpClientAdapter {
  _StubAdapter(this.responseBody, {this.statusCode = 200});

  final Object responseBody;
  final int statusCode;
  final List<RequestOptions> requests = <RequestOptions>[];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    requests.add(options);
    return ResponseBody.fromString(
      jsonEncode(responseBody),
      statusCode,
      headers: <String, List<String>>{
        Headers.contentTypeHeader: <String>[Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

Dio _dioFor(_StubAdapter adapter) =>
    Dio(BaseOptions(baseUrl: 'https://example.test/api'))
      ..httpClientAdapter = adapter;

const roomJson = <String, dynamic>{
  'id': 'rm-1',
  'code': 'CCIS Lab 3',
  'name': 'Computer Laboratory 3',
  'isActive': true,
  'sectionCount': 2,
  'createdAt': '2026-11-29T00:00:00Z',
  'updatedAt': '2026-11-29T00:00:00Z',
};

/// Availability rows always carry `roomId` (rooms.service.ts
/// availabilityForWindows emits `roomId: room.id`).
const availabilityJson = <String, dynamic>{
  'roomId': 'rm-1',
  'code': 'CCIS Lab 3',
  'name': 'Computer Laboratory 3',
  'status': 'available',
};

void main() {
  test('getRooms lists active rooms and passes includeInactive', () async {
    final adapter = _StubAdapter([roomJson]);
    final rooms = await RoomsApi(_dioFor(adapter)).getRooms();

    expect(rooms.single.code, 'CCIS Lab 3');
    expect(adapter.requests.single.queryParameters, isEmpty);

    await RoomsApi(_dioFor(adapter)).getRooms(includeInactive: true);
    expect(adapter.requests.last.queryParameters['includeInactive'], '1');
  });

  test('getRoomAvailability sends the candidate window', () async {
    final adapter = _StubAdapter([availabilityJson]);
    await RoomsApi(_dioFor(adapter)).getRoomAvailability(
      date: '2026-12-01',
      startTime: '09:00',
      endTime: '10:30',
    );

    final query = adapter.requests.single.queryParameters;
    expect(query['date'], '2026-12-01');
    expect(query['startTime'], '09:00');
    expect(query['endTime'], '10:30');
    expect(query.containsKey('roomId'), isFalse);
    expect(query.containsKey('excludeSectionId'), isFalse);
  });

  test(
    'getRoomAvailability narrows to one room and excludes a section',
    () async {
      final adapter = _StubAdapter([availabilityJson]);
      await RoomsApi(_dioFor(adapter)).getRoomAvailability(
        date: '2026-12-01',
        startTime: '09:00',
        endTime: '10:30',
        roomId: 'rm-1',
        excludeSectionId: 'sec-own',
      );

      final query = adapter.requests.single.queryParameters;
      expect(query['roomId'], 'rm-1');
      expect(query['excludeSectionId'], 'sec-own');
    },
  );

  test('checkAvailability posts the deduped windows', () async {
    final adapter = _StubAdapter([
      {
        'date': '2026-12-01',
        'startTime': '09:00',
        'endTime': '10:30',
        'rooms': [availabilityJson],
      },
    ]);
    final results = await RoomsApi(_dioFor(adapter)).checkAvailability(
      const [
        RoomAvailabilityWindow(
          date: '2026-12-01',
          startTime: '09:00',
          endTime: '10:30',
        ),
        RoomAvailabilityWindow(
          date: '2026-12-08',
          startTime: '09:00',
          endTime: '10:30',
        ),
      ],
      roomId: 'rm-1',
      excludeSectionId: 'sec-own',
    );

    expect(results.single.rooms.single.code, 'CCIS Lab 3');
    final body = adapter.requests.single.data as Map<String, dynamic>;
    expect(body['roomId'], 'rm-1');
    expect(body['excludeSectionId'], 'sec-own');
    expect(body['windows'], hasLength(2));
    expect(body['windows'].first, {
      'date': '2026-12-01',
      'startTime': '09:00',
      'endTime': '10:30',
    });
  });

  test('createRoom posts the input and parses the row', () async {
    final adapter = _StubAdapter(roomJson);
    final room = await RoomsApi(
      _dioFor(adapter),
    ).createRoom(const CreateRoomInput(code: 'Room 205', capacity: 30));

    expect(room.code, 'CCIS Lab 3');
    expect(adapter.requests.single.method, 'POST');
    expect(adapter.requests.single.uri.path, endsWith('/rooms'));
    expect(adapter.requests.single.data, {'code': 'Room 205', 'capacity': 30});
  });

  test('updateRoom patches only the changed columns', () async {
    final adapter = _StubAdapter(roomJson);
    await RoomsApi(
      _dioFor(adapter),
    ).updateRoom('rm-1', const UpdateRoomInput(isActive: false));

    final request = adapter.requests.single;
    expect(request.method, 'PATCH');
    expect(request.uri.path, endsWith('/rooms/rm-1'));
    expect(request.data, {'isActive': false});
  });

  test('updateRoom can erase a name and a capacity', () async {
    final adapter = _StubAdapter(roomJson);
    await RoomsApi(_dioFor(adapter)).updateRoom(
      'rm-1',
      const UpdateRoomInput(name: '', building: ''),
      clearCapacity: true,
    );

    expect(adapter.requests.single.data, {
      'name': '',
      'building': '',
      'capacity': null,
    });
  });

  test('deleteRoom issues DELETE /rooms/:id', () async {
    final adapter = _StubAdapter(<String, dynamic>{});
    await RoomsApi(_dioFor(adapter)).deleteRoom('rm-1');

    expect(adapter.requests.single.method, 'DELETE');
    expect(adapter.requests.single.uri.path, endsWith('/rooms/rm-1'));
  });

  test('a 409 room_conflict surfaces the parsed conflicts', () async {
    final adapter = _StubAdapter(<String, dynamic>{
      'code': 'room_conflict',
      'message': 'Room already booked',
      'conflicts': [
        {
          'roomId': 'rm-1',
          'roomCode': 'CCIS Lab 3',
          'date': '2026-12-01',
          'startTime': '09:00',
          'endTime': '10:30',
          'subjectName': 'Software Engineering',
          'sectionLabel': 'BSIT 3-B',
          'teacherName': 'Prof. Cruz',
          'live': true,
          'sectionId': 'sec-1',
        },
      ],
    }, statusCode: 409);

    await expectLater(
      RoomsApi(_dioFor(adapter)).createRoom(const CreateRoomInput(code: 'X')),
      throwsA(
        isA<ApiRequestError>()
            .having((error) => error.status, 'status', 409)
            .having((error) => error.code, 'code', 'room_conflict')
            .having((error) => error.isRoomConflict, 'isRoomConflict', isTrue)
            .having((error) => error.conflicts, 'conflicts', hasLength(1))
            .having(
              (error) => error.conflicts!.single.subjectName,
              'conflicts.subjectName',
              'Software Engineering',
            ),
      ),
    );
  });

  test('a 403 from a non-admin carries the server message', () async {
    final adapter = _StubAdapter(<String, dynamic>{
      'message': 'Only the institution super admin can manage the room catalog',
    }, statusCode: 403);

    await expectLater(
      RoomsApi(_dioFor(adapter)).createRoom(const CreateRoomInput(code: 'X')),
      throwsA(
        isA<ApiRequestError>().having(
          (error) => error.message,
          'message',
          'Only the institution super admin can manage the room catalog',
        ),
      ),
    );
  });
}
