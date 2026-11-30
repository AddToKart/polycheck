import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/models/room.dart';
import 'package:polycheck_mobile/src/core/utils/session_slots.dart';
import 'package:polycheck_mobile/src/features/faculty/data/session_wizard.dart';

void main() {
  group('bulkAvailabilityWindows', () {
    test('sweeps each selected row with its own times', () {
      final windows = bulkAvailabilityWindows(
        const [
          BulkSlotRow(day: 'Mon', startTime: '08:00', endTime: '10:30'),
          BulkSlotRow(day: 'Wed', startTime: '13:00', endTime: '15:00'),
        ],
        '2026-12-01', // Tuesday
        '2026-12-13',
      );

      // Mon occurrences: 12-07, 12-14 (out of range) → 12-07 only.
      // Wed occurrences: 12-02, 12-09.
      expect(windows, hasLength(3));
      expect(windows[0].date, '2026-12-02');
      expect(windows[0].startTime, '13:00');
      expect(windows[1].date, '2026-12-07');
      expect(windows[1].startTime, '08:00');
      expect(windows[2].date, '2026-12-09');
      expect(windows[2].startTime, '13:00');
    });

    test('unselected rows contribute nothing', () {
      final windows = bulkAvailabilityWindows(
        const [
          BulkSlotRow(day: 'Mon', startTime: '08:00', endTime: '10:30'),
          BulkSlotRow(
            day: 'Wed',
            startTime: '13:00',
            endTime: '15:00',
            selected: false,
          ),
        ],
        '2026-12-01',
        '2026-12-13',
      );
      expect(windows, hasLength(1));
      expect(windows.single.date, '2026-12-07');
    });

    test('identical date+time windows dedupe', () {
      final windows = bulkAvailabilityWindows(
        const [
          BulkSlotRow(day: 'Mon', startTime: '09:00', endTime: '10:30'),
          BulkSlotRow(day: 'Mon', startTime: '09:00', endTime: '10:30'),
        ],
        '2026-12-01',
        '2026-12-13',
      );
      expect(windows, hasLength(1));
    });

    test('caps at the backend 40-window limit', () {
      final rows = <BulkSlotRow>[
        for (final day in const ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'])
          BulkSlotRow(day: day, startTime: '08:00', endTime: '09:00'),
      ];
      final windows = bulkAvailabilityWindows(rows, '2026-12-01', '2027-06-30');
      expect(windows.length, 40);
    });

    test('an invalid range yields no windows', () {
      expect(
        bulkAvailabilityWindows(
          const [BulkSlotRow(day: 'Mon', startTime: '08:00', endTime: '09:00')],
          'not-a-date',
          '2026-12-13',
        ),
        isEmpty,
      );
      expect(
        bulkAvailabilityWindows(
          const [BulkSlotRow(day: 'Mon', startTime: '08:00', endTime: '09:00')],
          '2026-12-13',
          '2026-12-01',
        ),
        isEmpty,
      );
    });
  });

  group('conflictsFromWindowResults', () {
    const room = RoomAvailabilityResult(
      roomId: 'rm-1',
      code: 'CCIS Lab 3',
      status: RoomAvailabilityStatus.occupied,
      blocked: true,
      occupants: [
        RoomOccupant(
          startTime: '09:00',
          endTime: '10:30',
          subjectName: 'Software Engineering',
          sectionLabel: 'BSIT 3-B',
          teacherName: 'Prof. Cruz',
          live: true,
          sectionId: 'sec-other',
          reserved: true,
          blocking: true,
        ),
        // Listed in the room without reserving it: never in the way.
        RoomOccupant(
          startTime: '09:00',
          endTime: '10:30',
          subjectName: 'Unreserved class',
          sectionId: 'sec-open',
        ),
      ],
    );

    test('flattens only the checked room and only reservations', () {
      final conflicts = conflictsFromWindowResults(
        [
          RoomAvailabilityWindowResult(
            date: '2026-12-07',
            startTime: '08:00',
            endTime: '10:30',
            rooms: [
              room,
              const RoomAvailabilityResult(
                roomId: 'rm-2',
                code: 'AVR',
                status: RoomAvailabilityStatus.occupied,
                occupants: [
                  RoomOccupant(
                    startTime: '08:00',
                    endTime: '09:00',
                    subjectName: 'Other room class',
                    sectionLabel: 'BSIT 1-A',
                    teacherName: 'Prof. Reyes',
                    live: false,
                    sectionId: 'sec-x',
                  ),
                ],
              ),
            ],
          ),
          const RoomAvailabilityWindowResult(
            date: '2026-12-14',
            startTime: '08:00',
            endTime: '10:30',
            rooms: [
              RoomAvailabilityResult(
                roomId: 'rm-1',
                code: 'CCIS Lab 3',
                status: RoomAvailabilityStatus.available,
              ),
            ],
          ),
        ],
        roomId: 'rm-1',
        roomCode: 'CCIS Lab 3',
      );

      expect(conflicts, hasLength(1));
      expect(conflicts.single.date, '2026-12-07');
      // The reservation's hours (09:00), not the window asked for (08:00).
      expect(conflicts.single.startTime, '09:00');
      expect(conflicts.single.roomCode, 'CCIS Lab 3');
      expect(conflicts.single.subjectName, 'Software Engineering');
      expect(conflicts.single.live, isTrue);
      expect(conflicts.single.sectionId, 'sec-other');
    });

    test('an all-clear preflight yields no conflicts', () {
      final conflicts = conflictsFromWindowResults(
        const [
          RoomAvailabilityWindowResult(
            date: '2026-12-07',
            startTime: '08:00',
            endTime: '10:30',
            rooms: [
              RoomAvailabilityResult(
                roomId: 'rm-1',
                code: 'CCIS Lab 3',
                status: RoomAvailabilityStatus.available,
              ),
            ],
          ),
        ],
        roomId: 'rm-1',
        roomCode: 'CCIS Lab 3',
      );
      expect(conflicts, isEmpty);
    });
  });

  group('occupantConflicts', () {
    test('maps the D-C occupant details onto the 409 shape', () {
      final conflicts = occupantConflicts(
        occupants: const [
          RoomOccupant(
            startTime: '09:00',
            endTime: '10:30',
            subjectName: 'Software Engineering',
            sectionLabel: 'BSIT 3-B',
            teacherName: 'Prof. Cruz',
            live: false,
            sectionId: 'sec-other',
            blocking: true,
          ),
        ],
        roomId: 'rm-1',
        roomCode: 'CCIS Lab 3',
        date: '2026-12-01',
      );
      expect(conflicts, hasLength(1));
      expect(conflicts.single.startTime, '09:00');
      expect(conflicts.single.endTime, '10:30');
      expect(conflicts.single.roomId, 'rm-1');
      expect(conflicts.single.sectionLabel, 'BSIT 3-B');
      expect(conflicts.single.teacherName, 'Prof. Cruz');
    });
  });
}
