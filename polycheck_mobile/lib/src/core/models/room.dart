import 'package:freezed_annotation/freezed_annotation.dart';

import 'support/wire_enum.dart';

part 'room.freezed.dart';
part 'room.g.dart';

/// Mirrors `shared/src/types/room.ts` — institution room catalog.
@freezed
abstract class PolyRoom with _$PolyRoom {
  @JsonSerializable(fieldRename: FieldRename.none, explicitToJson: true)
  const factory PolyRoom({
    required String id,
    required String code,
    String? name,
    String? building,
    int? capacity,
    @Default(true) bool isActive,
    @Default(0) int sectionCount,
    @Default('') String createdAt,
    @Default('') String updatedAt,
  }) = _PolyRoom;

  factory PolyRoom.fromJson(Map<String, dynamic> json) =>
      _$PolyRoomFromJson(json);
}

/// The class occupying a room for a candidate window (staff-facing).
@freezed
abstract class RoomOccupant with _$RoomOccupant {
  @JsonSerializable(fieldRename: FieldRename.none, explicitToJson: true)
  const factory RoomOccupant({
    required String startTime,
    required String endTime,
    @Default('') String subjectName,
    @Default('') String sectionLabel,
    @Default('') String teacherName,
    @Default(false) bool live,
    @Default('') String sectionId,

    /// Rooms are no longer reserved; always false.
    @Default(false) bool reserved,

    /// Another class is already listed here, so the professor is asked to confirm.
    @Default(false) bool blocking,
  }) = _RoomOccupant;

  factory RoomOccupant.fromJson(Map<String, dynamic> json) =>
      _$RoomOccupantFromJson(json);
}

enum RoomAvailabilityStatus {
  available('available'),
  occupied('occupied');

  const RoomAvailabilityStatus(this.wire);

  final String wire;

  static final Map<String, RoomAvailabilityStatus> byWire = wireLookup(
    values,
    (v) => v.wire,
  );

  static RoomAvailabilityStatus fromWire(String value) =>
      decodeWireEnum('RoomAvailabilityStatus', value, byWire);
}

class RoomAvailabilityStatusConverter
    extends JsonConverter<RoomAvailabilityStatus, String> {
  const RoomAvailabilityStatusConverter();

  @override
  RoomAvailabilityStatus fromJson(String json) =>
      RoomAvailabilityStatus.fromWire(json);

  @override
  String toJson(RoomAvailabilityStatus object) => object.wire;
}

@freezed
abstract class RoomAvailabilityResult with _$RoomAvailabilityResult {
  @JsonSerializable(
    fieldRename: FieldRename.none,
    explicitToJson: true,
    converters: [RoomAvailabilityStatusConverter()],
  )
  const factory RoomAvailabilityResult({
    required String roomId,
    required String code,
    String? name,
    required RoomAvailabilityStatus status,

    /// Another class is listed in part of this time, so the professor is asked to confirm.
    @Default(false) bool blocked,
    @Default(<RoomOccupant>[]) List<RoomOccupant> occupants,
  }) = _RoomAvailabilityResult;

  factory RoomAvailabilityResult.fromJson(Map<String, dynamic> json) =>
      _$RoomAvailabilityResultFromJson(json);
}

@freezed
abstract class RoomAvailabilityWindowResult
    with _$RoomAvailabilityWindowResult {
  @JsonSerializable(fieldRename: FieldRename.none, explicitToJson: true)
  const factory RoomAvailabilityWindowResult({
    required String date,
    required String startTime,
    required String endTime,
    @Default(<RoomAvailabilityResult>[]) List<RoomAvailabilityResult> rooms,
  }) = _RoomAvailabilityWindowResult;

  factory RoomAvailabilityWindowResult.fromJson(Map<String, dynamic> json) =>
      _$RoomAvailabilityWindowResultFromJson(json);
}

/// Bulk preflight input window (`shared/src/types/room.ts`).
@freezed
abstract class RoomAvailabilityWindow with _$RoomAvailabilityWindow {
  @JsonSerializable(fieldRename: FieldRename.none, explicitToJson: true)
  const factory RoomAvailabilityWindow({
    required String date,
    required String startTime,
    required String endTime,
  }) = _RoomAvailabilityWindow;

  factory RoomAvailabilityWindow.fromJson(Map<String, dynamic> json) =>
      _$RoomAvailabilityWindowFromJson(json);
}

@freezed
abstract class CreateRoomInput with _$CreateRoomInput {
  @JsonSerializable(fieldRename: FieldRename.none, explicitToJson: true)
  const factory CreateRoomInput({
    required String code,
    String? name,
    String? building,
    int? capacity,
  }) = _CreateRoomInput;

  factory CreateRoomInput.fromJson(Map<String, dynamic> json) =>
      _$CreateRoomInputFromJson(json);
}

@freezed
abstract class UpdateRoomInput with _$UpdateRoomInput {
  @JsonSerializable(fieldRename: FieldRename.none, explicitToJson: true)
  const factory UpdateRoomInput({
    String? code,
    String? name,
    String? building,
    int? capacity,
    bool? isActive,
  }) = _UpdateRoomInput;

  factory UpdateRoomInput.fromJson(Map<String, dynamic> json) =>
      _$UpdateRoomInputFromJson(json);
}

/// What a room is doing right now.
enum RoomLiveStatus {
  available('available', 'Available'),
  occupied('occupied', 'Occupied'),
  reserved('reserved', 'Scheduled'),
  inactive('inactive', 'Inactive');

  const RoomLiveStatus(this.wire, this.label);

  final String wire;
  final String label;

  static RoomLiveStatus? tryParse(Object? value) {
    for (final status in values) {
      if (status.wire == value) return status;
    }
    return null;
  }
}

/// One class's use of a room on one day.
class RoomBooking {
  const RoomBooking({
    required this.sessionId,
    required this.date,
    required this.startTime,
    required this.endTime,
    required this.subjectName,
    required this.sectionLabel,
    required this.teacherName,
    required this.reserved,
    required this.started,
    required this.live,
    required this.released,
  });

  factory RoomBooking.fromJson(Map<String, dynamic> json) => RoomBooking(
    sessionId: json['sessionId'] as String,
    date: json['date'] as String,
    startTime: json['startTime'] as String,
    endTime: json['endTime'] as String,
    subjectName: json['subjectName'] as String? ?? '',
    sectionLabel: json['sectionLabel'] as String? ?? '',
    teacherName: json['teacherName'] as String? ?? '',
    reserved: json['reserved'] == true,
    started: json['started'] == true,
    live: json['live'] == true,
    released: json['released'] == true,
  );

  final String sessionId;
  final String date;
  final String startTime;
  final String endTime;
  final String subjectName;
  final String sectionLabel;
  final String teacherName;
  final bool reserved;
  final bool started;
  final bool live;
  final bool released;

  String get who => '$teacherName · $subjectName · $sectionLabel';
}

class RoomStatusEntry {
  const RoomStatusEntry({
    required this.roomId,
    required this.status,
    this.current,
    this.next,
  });

  /// Null for a status this build does not know.
  static RoomStatusEntry? tryParse(Map<String, dynamic> json) {
    final status = RoomLiveStatus.tryParse(json['status']);
    final roomId = json['roomId'];
    if (status == null || roomId is! String) return null;
    RoomBooking? booking(Object? value) => value is Map
        ? RoomBooking.fromJson(Map<String, dynamic>.from(value))
        : null;
    return RoomStatusEntry(
      roomId: roomId,
      status: status,
      current: booking(json['current']),
      next: booking(json['next']),
    );
  }

  final String roomId;
  final RoomLiveStatus status;
  final RoomBooking? current;
  final RoomBooking? next;
}

/// One occupied occurrence inside a `409 room_conflict` body
/// (`backend/src/sessions/sessions.service.ts` conflict payload, mirrored by
/// `frontend/src/lib/api-client.ts` `RoomOverlapConflict`).
@freezed
abstract class RoomOverlapConflict with _$RoomOverlapConflict {
  @JsonSerializable(fieldRename: FieldRename.none, explicitToJson: true)
  const factory RoomOverlapConflict({
    required String roomId,
    @Default('') String roomCode,
    required String date,
    required String startTime,
    required String endTime,
    @Default('') String subjectName,
    @Default('') String sectionLabel,
    @Default('') String teacherName,
    @Default(false) bool live,
    @Default('') String sectionId,
  }) = _RoomOverlapConflict;

  factory RoomOverlapConflict.fromJson(Map<String, dynamic> json) =>
      _$RoomOverlapConflictFromJson(json);
}

/// One side of a room swap: a face-to-face class, the room it is in, and who
/// teaches it.
class RoomSwapSide {
  const RoomSwapSide({
    required this.sessionId,
    required this.subjectName,
    required this.sectionLabel,
    required this.teacherName,
    required this.date,
    required this.startTime,
    required this.endTime,
    required this.roomId,
    required this.room,
  });

  factory RoomSwapSide.fromJson(Map<String, dynamic> json) => RoomSwapSide(
    sessionId: json['sessionId'] as String,
    subjectName: json['subjectName'] as String? ?? '',
    sectionLabel: json['sectionLabel'] as String? ?? '',
    teacherName: json['teacherName'] as String? ?? '',
    date: json['date'] as String,
    startTime: json['startTime'] as String,
    endTime: json['endTime'] as String,
    roomId: json['roomId'] as String? ?? '',
    room: json['room'] as String? ?? '',
  );

  final String sessionId;
  final String subjectName;
  final String sectionLabel;
  final String teacherName;
  final String date;
  final String startTime;
  final String endTime;
  final String roomId;
  final String room;

  /// Subject, section and room on one line.
  String get summary => '$subjectName · $sectionLabel · $room';
}

enum RoomSwapStatus {
  pending,
  accepted,
  declined,
  cancelled,
  expired;

  static RoomSwapStatus parse(Object? value) => RoomSwapStatus.values
      .firstWhere((item) => item.name == value, orElse: () => pending);
}

/// A professor's request to exchange the rooms of two classes. Nothing changes
/// until the other professor accepts.
class RoomSwapRequest {
  const RoomSwapRequest({
    required this.id,
    required this.status,
    required this.incoming,
    required this.mine,
    required this.theirs,
    required this.expiresAt,
  });

  factory RoomSwapRequest.fromJson(Map<String, dynamic> json) =>
      RoomSwapRequest(
        id: json['id'] as String,
        status: RoomSwapStatus.parse(json['status']),
        incoming: json['direction'] == 'incoming',
        mine: RoomSwapSide.fromJson(
          Map<String, dynamic>.from(json['mine'] as Map),
        ),
        theirs: RoomSwapSide.fromJson(
          Map<String, dynamic>.from(json['theirs'] as Map),
        ),
        expiresAt: json['expiresAt'] as String? ?? '',
      );

  final String id;
  final RoomSwapStatus status;

  /// True when someone asked me; false when I asked.
  final bool incoming;

  /// My own class (the one that would change room).
  final RoomSwapSide mine;

  /// The other professor's class.
  final RoomSwapSide theirs;
  final String expiresAt;
}
