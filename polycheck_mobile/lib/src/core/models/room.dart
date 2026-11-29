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
