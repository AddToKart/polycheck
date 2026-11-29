/// Recorded-payload contract tests for the room catalog + availability models
/// (W6) and the super-admin subject `createdBy` payload.
///
/// Snapshots are shaped exactly like the backend serializers that emit them
/// (`backend/src/rooms/rooms.service.ts`, `subjects.service.ts`). The
/// regression this file pins: an unknown availability `status` must fail loud
/// (typed `UnknownApiValue`) instead of silently rendering a wrong chip.
library;

import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/api/api_base.dart'
    show dropNullValues;
import 'package:polycheck_mobile/src/core/models/models.dart';
import 'package:polycheck_mobile/src/core/models/support/unknown_api_value.dart';
import 'package:polycheck_mobile/src/core/network/api_error.dart';

void main() {
  group('PolyRoom — GET /rooms', () {
    // backend/src/rooms/rooms.service.ts presentRoom().
    const roomJson = <String, dynamic>{
      'id': 'rm-1',
      'code': 'CCIS Lab 3',
      'name': 'Computer Laboratory 3',
      'building': 'Main Building',
      'capacity': 40,
      'isActive': true,
      'sectionCount': 2,
      'createdAt': '2026-11-29T00:00:00Z',
      'updatedAt': '2026-11-29T00:00:00Z',
    };

    test('parses every column and round-trips', () {
      final room = PolyRoom.fromJson(roomJson);
      expect(room.id, 'rm-1');
      expect(room.code, 'CCIS Lab 3');
      expect(room.name, 'Computer Laboratory 3');
      expect(room.building, 'Main Building');
      expect(room.capacity, 40);
      expect(room.isActive, isTrue);
      expect(room.sectionCount, 2);
      expect(PolyRoom.fromJson(room.toJson()), room);
    });

    test('parses with every nullable column explicitly null', () {
      final room = PolyRoom.fromJson(<String, dynamic>{
        ...roomJson,
        'name': null,
        'building': null,
        'capacity': null,
      });
      expect(room.name, isNull);
      expect(room.building, isNull);
      expect(room.capacity, isNull);
      expect(PolyRoom.fromJson(room.toJson()), room);
    });

    test('defaults hold when optional keys are absent', () {
      final room = PolyRoom.fromJson(<String, dynamic>{
        'id': 'rm-2',
        'code': 'AVR',
      });
      expect(room.isActive, isTrue);
      expect(room.sectionCount, 0);
      expect(room.createdAt, '');
    });
  });

  group('RoomAvailabilityResult — GET /rooms/availability', () {
    // backend/src/rooms/rooms.service.ts availabilityForWindows() row shape.
    const occupiedJson = <String, dynamic>{
      'roomId': 'rm-1',
      'code': 'CCIS Lab 3',
      'name': 'Computer Laboratory 3',
      'status': 'occupied',
      'occupants': [
        {
          'startTime': '09:00',
          'endTime': '10:30',
          'subjectName': 'Software Engineering',
          'sectionLabel': 'BSIT 3-B',
          'teacherName': 'Prof. Cruz',
          'live': true,
          'sectionId': 'sec-1',
        },
        {
          'startTime': '13:00',
          'endTime': '15:00',
          'subjectName': 'Discrete Mathematics',
          'sectionLabel': 'BSIT 1-A',
          'teacherName': 'Prof. Reyes',
          'live': false,
          'sectionId': 'sec-2',
        },
      ],
    };

    test('parses occupied with occupants and round-trips', () {
      final result = RoomAvailabilityResult.fromJson(occupiedJson);
      expect(result.roomId, 'rm-1');
      expect(result.code, 'CCIS Lab 3');
      expect(result.status, RoomAvailabilityStatus.occupied);
      expect(result.occupants, hasLength(2));
      expect(result.occupants.first.live, isTrue);
      expect(result.occupants.first.sectionId, 'sec-1');
      expect(RoomAvailabilityResult.fromJson(result.toJson()), result);
    });

    test('parses available without occupants', () {
      final result = RoomAvailabilityResult.fromJson(<String, dynamic>{
        'roomId': 'rm-2',
        'code': 'AVR',
        'status': 'available',
      });
      expect(result.status, RoomAvailabilityStatus.available);
      expect(result.occupants, isEmpty);
      expect(RoomAvailabilityResult.fromJson(result.toJson()), result);
    });

    test('an unknown status fails loud (no silent wrong chip)', () {
      expect(
        () => RoomAvailabilityResult.fromJson(<String, dynamic>{
          'roomId': 'rm-1',
          'code': 'CCIS Lab 3',
          'status': 'reserved',
        }),
        throwsA(
          isA<UnknownApiValue>().having(
            (error) => error.source,
            'source',
            'RoomAvailabilityStatus',
          ),
        ),
      );
    });

    test('window result carries its rooms list', () {
      final window = RoomAvailabilityWindowResult.fromJson(<String, dynamic>{
        'date': '2026-12-01',
        'startTime': '09:00',
        'endTime': '10:30',
        'rooms': [occupiedJson],
      });
      expect(window.date, '2026-12-01');
      expect(window.rooms.single.status, RoomAvailabilityStatus.occupied);
      expect(RoomAvailabilityWindowResult.fromJson(window.toJson()), window);
    });

    test('bulk preflight window round-trips', () {
      final window = RoomAvailabilityWindow.fromJson(<String, dynamic>{
        'date': '2026-12-01',
        'startTime': '09:00',
        'endTime': '10:30',
      });
      expect(window.date, '2026-12-01');
      expect(RoomAvailabilityWindow.fromJson(window.toJson()), window);
    });
  });

  group('RoomOverlapConflict — 409 room_conflict body', () {
    test('parses the conflict payload the confirm dialog renders', () {
      final conflict = RoomOverlapConflict.fromJson(<String, dynamic>{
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
      });
      expect(conflict.roomCode, 'CCIS Lab 3');
      expect(conflict.subjectName, 'Software Engineering');
      expect(conflict.live, isTrue);
      expect(RoomOverlapConflict.fromJson(conflict.toJson()), conflict);
    });

    test('defaults hold when descriptive keys are absent', () {
      final conflict = RoomOverlapConflict.fromJson(<String, dynamic>{
        'roomId': 'rm-1',
        'date': '2026-12-01',
        'startTime': '09:00',
        'endTime': '10:30',
      });
      expect(conflict.roomCode, '');
      expect(conflict.subjectName, '');
      expect(conflict.live, isFalse);
    });
  });

  group('ApiRequestError room-conflict surface', () {
    test('a 409 room_conflict carries the parsed conflicts', () {
      final error = ApiRequestError(
        message: 'Room already booked',
        status: 409,
        code: 'room_conflict',
        conflicts: [
          RoomOverlapConflict(
            roomId: 'rm-1',
            roomCode: 'CCIS Lab 3',
            date: '2026-12-01',
            startTime: '09:00',
            endTime: '10:30',
          ),
        ],
      );
      expect(error.isRoomConflict, isTrue);
      expect(error.conflicts, hasLength(1));
      expect(error.conflicts!.single.roomCode, 'CCIS Lab 3');
    });

    test('other 409s are not room conflicts', () {
      final error = ApiRequestError(
        message: 'Conflict',
        status: 409,
        code: 'session_exists',
      );
      expect(error.isRoomConflict, isFalse);
      expect(error.conflicts, isNull);
    });
  });

  group('Subject.createdBy — super-admin catalog rows', () {
    test('parses the teacher-created flag payload', () {
      final subject = Subject.fromJson(<String, dynamic>{
        'id': 'subj-1',
        'name': 'Software Engineering',
        'code': 'COMP 20043',
        'description': null,
        'createdAt': '2026-11-29T00:00:00Z',
        'updatedAt': '2026-11-29T00:00:00Z',
        'createdBy': {'id': 'teacher-1', 'fullName': 'Prof. Juan Dela Cruz'},
      });
      expect(subject.createdBy?.id, 'teacher-1');
      expect(subject.createdBy?.fullName, 'Prof. Juan Dela Cruz');
      expect(Subject.fromJson(subject.toJson()), subject);
    });

    test('teacher and student rows never carry the key', () {
      final subject = Subject.fromJson(<String, dynamic>{
        'id': 'subj-1',
        'name': 'Software Engineering',
        'code': 'COMP 20043',
      });
      expect(subject.createdBy, isNull);
      expect(Subject.fromJson(subject.toJson()), subject);
    });

    test('an explicit null createdBy stays null', () {
      final subject = Subject.fromJson(<String, dynamic>{
        'id': 'subj-1',
        'name': 'Software Engineering',
        'code': 'COMP 20043',
        'createdBy': null,
      });
      expect(subject.createdBy, isNull);
    });
  });

  group('room CRUD inputs', () {
    test('CreateRoomInput drops unset optionals on the wire', () {
      final input = CreateRoomInput(code: 'Room 205');
      // json_serializable keeps null keys; the API layer's dropNullValues
      // removes them before the request, matching JSON.stringify.
      expect(dropNullValues(input.toJson()), <String, dynamic>{
        'code': 'Room 205',
      });
    });

    test('UpdateRoomInput sends only the changed columns', () {
      final input = UpdateRoomInput(isActive: false);
      expect(dropNullValues(input.toJson()), <String, dynamic>{
        'isActive': false,
      });
    });
  });
}
