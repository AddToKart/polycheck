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

  /// What every room is doing right now.
  Future<List<RoomStatusEntry>> getRoomStatuses() async {
    final data = await getJson('/rooms/status');
    return asList(data)
        .whereType<Map>()
        .map((item) => RoomStatusEntry.tryParse(asMap(item)))
        .nonNulls
        .toList(growable: false);
  }

  /// Every class listed in a room on one day.
  Future<List<RoomBooking>> getRoomSchedule(String roomId, String date) async {
    final data = await getJson(
      '/rooms/$roomId/schedule',
      query: {'date': date},
    );
    return asList(data)
        .whereType<Map>()
        .map((item) => RoomBooking.fromJson(asMap(item)))
        .toList(growable: false);
  }

  Future<PolyRoom> createRoom(CreateRoomInput input) async {
    final data = await postJson('/rooms', body: input.toJson());
    return PolyRoom.fromJson(asMap(data));
  }

  /// Fields left null are not changed. An empty name or building clears it;
  /// [clearCapacity] removes the capacity, which has no empty value.
  Future<PolyRoom> updateRoom(
    String id,
    UpdateRoomInput input, {
    bool clearCapacity = false,
  }) async {
    final body = <String, dynamic>{
      for (final entry in input.toJson().entries)
        if (entry.value != null) entry.key: entry.value,
      if (clearCapacity) 'capacity': null,
    };
    final data = await patchJson('/rooms/$id', body: body, dropNulls: false);
    return PolyRoom.fromJson(asMap(data));
  }

  Future<void> deleteRoom(String id) async {
    await deleteJson('/rooms/$id');
  }

  /// Other professors' classes in a different room at an overlapping time:
  /// who this class could swap rooms with.
  Future<List<RoomSwapSide>> getRoomSwapCandidates(String sessionId) async {
    final data = await getJson(
      '/room-swaps/candidates',
      query: {'sessionId': sessionId},
    );
    return asList(data)
        .whereType<Map>()
        .map((item) => RoomSwapSide.fromJson(asMap(item)))
        .toList(growable: false);
  }

  /// Open requests (asked and received) and recently answered ones.
  Future<List<RoomSwapRequest>> getRoomSwaps() async {
    final data = await getJson('/room-swaps');
    return asList(data)
        .whereType<Map>()
        .map((item) => RoomSwapRequest.fromJson(asMap(item)))
        .toList(growable: false);
  }

  /// Asks the other professor to swap. Nothing changes until they accept.
  Future<RoomSwapRequest> requestRoomSwap(
    String sessionId,
    String targetSessionId,
  ) async {
    final data = await postJson(
      '/room-swaps',
      body: <String, dynamic>{
        'sessionId': sessionId,
        'targetSessionId': targetSessionId,
      },
    );
    return RoomSwapRequest.fromJson(asMap(data));
  }

  /// `accept` or `decline` a request made to me, or `cancel` one I made.
  Future<RoomSwapRequest> answerRoomSwap(String id, String action) async {
    final data = await postJson(
      '/room-swaps/$id/$action',
      body: const <String, dynamic>{},
    );
    return RoomSwapRequest.fromJson(asMap(data));
  }
}
