import '../models/room.dart';
import 'api_base.dart';

/// Institution room catalog + availability
/// (`backend/src/rooms/rooms.controller.ts`).
class RoomsApi extends ApiBase {
  RoomsApi(super.dio);

  /// Active rooms for pickers; admins pass [includeInactive].
  Future<List<PolyRoom>> getRooms({bool includeInactive = false}) async {
    final data = await getJson(
      '/rooms',
      query: {'includeInactive': includeInactive ? '1' : null},
    );
    return asList(data)
        .whereType<Map>()
        .map((item) => PolyRoom.fromJson(asMap(item)))
        .toList(growable: false);
  }

  /// Status of every active room (or one room) for a candidate window.
  Future<List<RoomAvailabilityResult>> getRoomAvailability({
    required String date,
    required String startTime,
    required String endTime,
    String? roomId,
    String? excludeSectionId,
  }) async {
    final data = await getJson(
      '/rooms/availability',
      query: {
        'date': date,
        'startTime': startTime,
        'endTime': endTime,
        'roomId': roomId,
        'excludeSectionId': excludeSectionId,
      },
    );
    return asList(data)
        .whereType<Map>()
        .map((item) => RoomAvailabilityResult.fromJson(asMap(item)))
        .toList(growable: false);
  }

  /// Bulk preflight for bulk-session creation (≤40 windows).
  Future<List<RoomAvailabilityWindowResult>> checkAvailability(
    List<RoomAvailabilityWindow> windows, {
    String? roomId,
    String? excludeSectionId,
  }) async {
    final data = await postJson(
      '/rooms/availability',
      body: <String, dynamic>{
        'windows': [
          for (final w in windows)
            {'date': w.date, 'startTime': w.startTime, 'endTime': w.endTime},
        ],
        'roomId': ?roomId,
        'excludeSectionId': ?excludeSectionId,
      },
    );
    return asList(data)
        .whereType<Map>()
        .map((item) => RoomAvailabilityWindowResult.fromJson(asMap(item)))
        .toList(growable: false);
  }

  Future<PolyRoom> createRoom(CreateRoomInput input) async {
    final data = await postJson('/rooms', body: input.toJson());
    return PolyRoom.fromJson(asMap(data));
  }

  Future<PolyRoom> updateRoom(String id, UpdateRoomInput input) async {
    final data = await patchJson('/rooms/$id', body: input.toJson());
    return PolyRoom.fromJson(asMap(data));
  }

  Future<void> deleteRoom(String id) async {
    await deleteJson('/rooms/$id');
  }
}
