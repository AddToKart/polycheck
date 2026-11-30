// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'room.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

_PolyRoom _$PolyRoomFromJson(Map<String, dynamic> json) => _PolyRoom(
  id: json['id'] as String,
  code: json['code'] as String,
  name: json['name'] as String?,
  building: json['building'] as String?,
  capacity: (json['capacity'] as num?)?.toInt(),
  isActive: json['isActive'] as bool? ?? true,
  sectionCount: (json['sectionCount'] as num?)?.toInt() ?? 0,
  createdAt: json['createdAt'] as String? ?? '',
  updatedAt: json['updatedAt'] as String? ?? '',
);

Map<String, dynamic> _$PolyRoomToJson(_PolyRoom instance) => <String, dynamic>{
  'id': instance.id,
  'code': instance.code,
  'name': instance.name,
  'building': instance.building,
  'capacity': instance.capacity,
  'isActive': instance.isActive,
  'sectionCount': instance.sectionCount,
  'createdAt': instance.createdAt,
  'updatedAt': instance.updatedAt,
};

_RoomOccupant _$RoomOccupantFromJson(Map<String, dynamic> json) =>
    _RoomOccupant(
      startTime: json['startTime'] as String,
      endTime: json['endTime'] as String,
      subjectName: json['subjectName'] as String? ?? '',
      sectionLabel: json['sectionLabel'] as String? ?? '',
      teacherName: json['teacherName'] as String? ?? '',
      live: json['live'] as bool? ?? false,
      sectionId: json['sectionId'] as String? ?? '',
      reserved: json['reserved'] as bool? ?? false,
      blocking: json['blocking'] as bool? ?? false,
    );

Map<String, dynamic> _$RoomOccupantToJson(_RoomOccupant instance) =>
    <String, dynamic>{
      'startTime': instance.startTime,
      'endTime': instance.endTime,
      'subjectName': instance.subjectName,
      'sectionLabel': instance.sectionLabel,
      'teacherName': instance.teacherName,
      'live': instance.live,
      'sectionId': instance.sectionId,
      'reserved': instance.reserved,
      'blocking': instance.blocking,
    };

_RoomAvailabilityResult _$RoomAvailabilityResultFromJson(
  Map<String, dynamic> json,
) => _RoomAvailabilityResult(
  roomId: json['roomId'] as String,
  code: json['code'] as String,
  name: json['name'] as String?,
  status: const RoomAvailabilityStatusConverter().fromJson(
    json['status'] as String,
  ),
  blocked: json['blocked'] as bool? ?? false,
  occupants:
      (json['occupants'] as List<dynamic>?)
          ?.map((e) => RoomOccupant.fromJson(e as Map<String, dynamic>))
          .toList() ??
      const <RoomOccupant>[],
);

Map<String, dynamic> _$RoomAvailabilityResultToJson(
  _RoomAvailabilityResult instance,
) => <String, dynamic>{
  'roomId': instance.roomId,
  'code': instance.code,
  'name': instance.name,
  'status': const RoomAvailabilityStatusConverter().toJson(instance.status),
  'blocked': instance.blocked,
  'occupants': instance.occupants.map((e) => e.toJson()).toList(),
};

_RoomAvailabilityWindowResult _$RoomAvailabilityWindowResultFromJson(
  Map<String, dynamic> json,
) => _RoomAvailabilityWindowResult(
  date: json['date'] as String,
  startTime: json['startTime'] as String,
  endTime: json['endTime'] as String,
  rooms:
      (json['rooms'] as List<dynamic>?)
          ?.map(
            (e) => RoomAvailabilityResult.fromJson(e as Map<String, dynamic>),
          )
          .toList() ??
      const <RoomAvailabilityResult>[],
);

Map<String, dynamic> _$RoomAvailabilityWindowResultToJson(
  _RoomAvailabilityWindowResult instance,
) => <String, dynamic>{
  'date': instance.date,
  'startTime': instance.startTime,
  'endTime': instance.endTime,
  'rooms': instance.rooms.map((e) => e.toJson()).toList(),
};

_RoomAvailabilityWindow _$RoomAvailabilityWindowFromJson(
  Map<String, dynamic> json,
) => _RoomAvailabilityWindow(
  date: json['date'] as String,
  startTime: json['startTime'] as String,
  endTime: json['endTime'] as String,
);

Map<String, dynamic> _$RoomAvailabilityWindowToJson(
  _RoomAvailabilityWindow instance,
) => <String, dynamic>{
  'date': instance.date,
  'startTime': instance.startTime,
  'endTime': instance.endTime,
};

_CreateRoomInput _$CreateRoomInputFromJson(Map<String, dynamic> json) =>
    _CreateRoomInput(
      code: json['code'] as String,
      name: json['name'] as String?,
      building: json['building'] as String?,
      capacity: (json['capacity'] as num?)?.toInt(),
    );

Map<String, dynamic> _$CreateRoomInputToJson(_CreateRoomInput instance) =>
    <String, dynamic>{
      'code': instance.code,
      'name': instance.name,
      'building': instance.building,
      'capacity': instance.capacity,
    };

_UpdateRoomInput _$UpdateRoomInputFromJson(Map<String, dynamic> json) =>
    _UpdateRoomInput(
      code: json['code'] as String?,
      name: json['name'] as String?,
      building: json['building'] as String?,
      capacity: (json['capacity'] as num?)?.toInt(),
      isActive: json['isActive'] as bool?,
    );

Map<String, dynamic> _$UpdateRoomInputToJson(_UpdateRoomInput instance) =>
    <String, dynamic>{
      'code': instance.code,
      'name': instance.name,
      'building': instance.building,
      'capacity': instance.capacity,
      'isActive': instance.isActive,
    };

_RoomOverlapConflict _$RoomOverlapConflictFromJson(Map<String, dynamic> json) =>
    _RoomOverlapConflict(
      roomId: json['roomId'] as String,
      roomCode: json['roomCode'] as String? ?? '',
      date: json['date'] as String,
      startTime: json['startTime'] as String,
      endTime: json['endTime'] as String,
      subjectName: json['subjectName'] as String? ?? '',
      sectionLabel: json['sectionLabel'] as String? ?? '',
      teacherName: json['teacherName'] as String? ?? '',
      live: json['live'] as bool? ?? false,
      sectionId: json['sectionId'] as String? ?? '',
    );

Map<String, dynamic> _$RoomOverlapConflictToJson(
  _RoomOverlapConflict instance,
) => <String, dynamic>{
  'roomId': instance.roomId,
  'roomCode': instance.roomCode,
  'date': instance.date,
  'startTime': instance.startTime,
  'endTime': instance.endTime,
  'subjectName': instance.subjectName,
  'sectionLabel': instance.sectionLabel,
  'teacherName': instance.teacherName,
  'live': instance.live,
  'sectionId': instance.sectionId,
};
