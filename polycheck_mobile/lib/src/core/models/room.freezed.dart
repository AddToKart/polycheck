// GENERATED CODE - DO NOT MODIFY BY HAND
// coverage:ignore-file
// ignore_for_file: type=lint, type=warning, deprecated_member_use, deprecated_member_use_from_same_package
// ignore_for_file: unused_element, deprecated_member_use, deprecated_member_use_from_same_package, use_function_type_syntax_for_parameters, unnecessary_const, avoid_init_to_null, invalid_override_different_default_values_named, prefer_expression_function_bodies, annotate_overrides, invalid_annotation_target, unnecessary_question_mark

part of 'room.dart';

// **************************************************************************
// FreezedGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// dart format off
T _$identity<T>(T value) => value;

/// @nodoc
mixin _$PolyRoom {

 String get id; String get code; String? get name; String? get building; int? get capacity; bool get isActive; int get sectionCount; String get createdAt; String get updatedAt;
/// Create a copy of PolyRoom
/// with the given fields replaced by the non-null parameter values.
@JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
$PolyRoomCopyWith<PolyRoom> get copyWith => _$PolyRoomCopyWithImpl<PolyRoom>(this as PolyRoom, _$identity);

  /// Serializes this PolyRoom to a JSON map.
  Map<String, dynamic> toJson();


@override
bool operator ==(Object other) {
  return identical(this, other) || (other.runtimeType == runtimeType&&other is PolyRoom&&(identical(other.id, id) || other.id == id)&&(identical(other.code, code) || other.code == code)&&(identical(other.name, name) || other.name == name)&&(identical(other.building, building) || other.building == building)&&(identical(other.capacity, capacity) || other.capacity == capacity)&&(identical(other.isActive, isActive) || other.isActive == isActive)&&(identical(other.sectionCount, sectionCount) || other.sectionCount == sectionCount)&&(identical(other.createdAt, createdAt) || other.createdAt == createdAt)&&(identical(other.updatedAt, updatedAt) || other.updatedAt == updatedAt));
}

@JsonKey(includeFromJson: false, includeToJson: false)
@override
int get hashCode => Object.hash(runtimeType,id,code,name,building,capacity,isActive,sectionCount,createdAt,updatedAt);

@override
String toString() {
  return 'PolyRoom(id: $id, code: $code, name: $name, building: $building, capacity: $capacity, isActive: $isActive, sectionCount: $sectionCount, createdAt: $createdAt, updatedAt: $updatedAt)';
}


}

/// @nodoc
abstract mixin class $PolyRoomCopyWith<$Res>  {
  factory $PolyRoomCopyWith(PolyRoom value, $Res Function(PolyRoom) _then) = _$PolyRoomCopyWithImpl;
@useResult
$Res call({
 String id, String code, String? name, String? building, int? capacity, bool isActive, int sectionCount, String createdAt, String updatedAt
});




}
/// @nodoc
class _$PolyRoomCopyWithImpl<$Res>
    implements $PolyRoomCopyWith<$Res> {
  _$PolyRoomCopyWithImpl(this._self, this._then);

  final PolyRoom _self;
  final $Res Function(PolyRoom) _then;

/// Create a copy of PolyRoom
/// with the given fields replaced by the non-null parameter values.
@pragma('vm:prefer-inline') @override $Res call({Object? id = null,Object? code = null,Object? name = freezed,Object? building = freezed,Object? capacity = freezed,Object? isActive = null,Object? sectionCount = null,Object? createdAt = null,Object? updatedAt = null,}) {
  return _then(PolyRoom(
id: null == id ? _self.id : id // ignore: cast_nullable_to_non_nullable
as String,code: null == code ? _self.code : code // ignore: cast_nullable_to_non_nullable
as String,name: freezed == name ? _self.name : name // ignore: cast_nullable_to_non_nullable
as String?,building: freezed == building ? _self.building : building // ignore: cast_nullable_to_non_nullable
as String?,capacity: freezed == capacity ? _self.capacity : capacity // ignore: cast_nullable_to_non_nullable
as int?,isActive: null == isActive ? _self.isActive : isActive // ignore: cast_nullable_to_non_nullable
as bool,sectionCount: null == sectionCount ? _self.sectionCount : sectionCount // ignore: cast_nullable_to_non_nullable
as int,createdAt: null == createdAt ? _self.createdAt : createdAt // ignore: cast_nullable_to_non_nullable
as String,updatedAt: null == updatedAt ? _self.updatedAt : updatedAt // ignore: cast_nullable_to_non_nullable
as String,
  ));
}

}


/// Adds pattern-matching-related methods to [PolyRoom].
extension PolyRoomPatterns on PolyRoom {
/// A variant of `map` that fallback to returning `orElse`.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case _:
///     return orElse();
/// }
/// ```

@optionalTypeArgs TResult maybeMap<TResult extends Object?>(TResult Function( _PolyRoom value)?  $default,{required TResult orElse(),}){
final _that = this;
switch (_that) {
case _PolyRoom() when $default != null:
return $default(_that);case _:
  return orElse();

}
}
/// A `switch`-like method, using callbacks.
///
/// Callbacks receives the raw object, upcasted.
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case final Subclass2 value:
///     return ...;
/// }
/// ```

@optionalTypeArgs TResult map<TResult extends Object?>(TResult Function( _PolyRoom value)  $default,){
final _that = this;
switch (_that) {
case _PolyRoom():
return $default(_that);case _:
  throw StateError('Unexpected subclass');

}
}
/// A variant of `map` that fallback to returning `null`.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case _:
///     return null;
/// }
/// ```

@optionalTypeArgs TResult? mapOrNull<TResult extends Object?>(TResult? Function( _PolyRoom value)?  $default,){
final _that = this;
switch (_that) {
case _PolyRoom() when $default != null:
return $default(_that);case _:
  return null;

}
}
/// A variant of `when` that fallback to an `orElse` callback.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case _:
///     return orElse();
/// }
/// ```

@optionalTypeArgs TResult maybeWhen<TResult extends Object?>(TResult Function( String id,  String code,  String? name,  String? building,  int? capacity,  bool isActive,  int sectionCount,  String createdAt,  String updatedAt)?  $default,{required TResult orElse(),}) {final _that = this;
switch (_that) {
case _PolyRoom() when $default != null:
return $default(_that.id,_that.code,_that.name,_that.building,_that.capacity,_that.isActive,_that.sectionCount,_that.createdAt,_that.updatedAt);case _:
  return orElse();

}
}
/// A `switch`-like method, using callbacks.
///
/// As opposed to `map`, this offers destructuring.
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case Subclass2(:final field2):
///     return ...;
/// }
/// ```

@optionalTypeArgs TResult when<TResult extends Object?>(TResult Function( String id,  String code,  String? name,  String? building,  int? capacity,  bool isActive,  int sectionCount,  String createdAt,  String updatedAt)  $default,) {final _that = this;
switch (_that) {
case _PolyRoom():
return $default(_that.id,_that.code,_that.name,_that.building,_that.capacity,_that.isActive,_that.sectionCount,_that.createdAt,_that.updatedAt);case _:
  throw StateError('Unexpected subclass');

}
}
/// A variant of `when` that fallback to returning `null`
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case _:
///     return null;
/// }
/// ```

@optionalTypeArgs TResult? whenOrNull<TResult extends Object?>(TResult? Function( String id,  String code,  String? name,  String? building,  int? capacity,  bool isActive,  int sectionCount,  String createdAt,  String updatedAt)?  $default,) {final _that = this;
switch (_that) {
case _PolyRoom() when $default != null:
return $default(_that.id,_that.code,_that.name,_that.building,_that.capacity,_that.isActive,_that.sectionCount,_that.createdAt,_that.updatedAt);case _:
  return null;

}
}

}

/// @nodoc

@JsonSerializable(fieldRename: FieldRename.none, explicitToJson: true)
class _PolyRoom implements PolyRoom {
  const _PolyRoom({required this.id, required this.code, this.name, this.building, this.capacity, this.isActive = true, this.sectionCount = 0, this.createdAt = '', this.updatedAt = ''});
  factory _PolyRoom.fromJson(Map<String, dynamic> json) => _$PolyRoomFromJson(json);

@override final  String id;
@override final  String code;
@override final  String? name;
@override final  String? building;
@override final  int? capacity;
@override@JsonKey() final  bool isActive;
@override@JsonKey() final  int sectionCount;
@override@JsonKey() final  String createdAt;
@override@JsonKey() final  String updatedAt;

/// Create a copy of PolyRoom
/// with the given fields replaced by the non-null parameter values.
@override @JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
_$PolyRoomCopyWith<_PolyRoom> get copyWith => __$PolyRoomCopyWithImpl<_PolyRoom>(this, _$identity);

@override
Map<String, dynamic> toJson() {
  return _$PolyRoomToJson(this, );
}

@override
bool operator ==(Object other) {
  return identical(this, other) || (other.runtimeType == runtimeType&&other is _PolyRoom&&(identical(other.id, id) || other.id == id)&&(identical(other.code, code) || other.code == code)&&(identical(other.name, name) || other.name == name)&&(identical(other.building, building) || other.building == building)&&(identical(other.capacity, capacity) || other.capacity == capacity)&&(identical(other.isActive, isActive) || other.isActive == isActive)&&(identical(other.sectionCount, sectionCount) || other.sectionCount == sectionCount)&&(identical(other.createdAt, createdAt) || other.createdAt == createdAt)&&(identical(other.updatedAt, updatedAt) || other.updatedAt == updatedAt));
}

@JsonKey(includeFromJson: false, includeToJson: false)
@override
int get hashCode => Object.hash(runtimeType,id,code,name,building,capacity,isActive,sectionCount,createdAt,updatedAt);

@override
String toString() {
  return 'PolyRoom(id: $id, code: $code, name: $name, building: $building, capacity: $capacity, isActive: $isActive, sectionCount: $sectionCount, createdAt: $createdAt, updatedAt: $updatedAt)';
}


}

/// @nodoc
abstract mixin class _$PolyRoomCopyWith<$Res> implements $PolyRoomCopyWith<$Res> {
  factory _$PolyRoomCopyWith(_PolyRoom value, $Res Function(_PolyRoom) _then) = __$PolyRoomCopyWithImpl;
@override @useResult
$Res call({
 String id, String code, String? name, String? building, int? capacity, bool isActive, int sectionCount, String createdAt, String updatedAt
});




}
/// @nodoc
class __$PolyRoomCopyWithImpl<$Res>
    implements _$PolyRoomCopyWith<$Res> {
  __$PolyRoomCopyWithImpl(this._self, this._then);

  final _PolyRoom _self;
  final $Res Function(_PolyRoom) _then;

/// Create a copy of PolyRoom
/// with the given fields replaced by the non-null parameter values.
@override @pragma('vm:prefer-inline') $Res call({Object? id = null,Object? code = null,Object? name = freezed,Object? building = freezed,Object? capacity = freezed,Object? isActive = null,Object? sectionCount = null,Object? createdAt = null,Object? updatedAt = null,}) {
  return _then(_PolyRoom(
id: null == id ? _self.id : id // ignore: cast_nullable_to_non_nullable
as String,code: null == code ? _self.code : code // ignore: cast_nullable_to_non_nullable
as String,name: freezed == name ? _self.name : name // ignore: cast_nullable_to_non_nullable
as String?,building: freezed == building ? _self.building : building // ignore: cast_nullable_to_non_nullable
as String?,capacity: freezed == capacity ? _self.capacity : capacity // ignore: cast_nullable_to_non_nullable
as int?,isActive: null == isActive ? _self.isActive : isActive // ignore: cast_nullable_to_non_nullable
as bool,sectionCount: null == sectionCount ? _self.sectionCount : sectionCount // ignore: cast_nullable_to_non_nullable
as int,createdAt: null == createdAt ? _self.createdAt : createdAt // ignore: cast_nullable_to_non_nullable
as String,updatedAt: null == updatedAt ? _self.updatedAt : updatedAt // ignore: cast_nullable_to_non_nullable
as String,
  ));
}


}


/// @nodoc
mixin _$RoomOccupant {

 String get startTime; String get endTime; String get subjectName; String get sectionLabel; String get teacherName; bool get live; String get sectionId;/// Rooms are no longer reserved; always false.
 bool get reserved;/// Another class is already listed here, so the professor is asked to confirm.
 bool get blocking;
/// Create a copy of RoomOccupant
/// with the given fields replaced by the non-null parameter values.
@JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
$RoomOccupantCopyWith<RoomOccupant> get copyWith => _$RoomOccupantCopyWithImpl<RoomOccupant>(this as RoomOccupant, _$identity);

  /// Serializes this RoomOccupant to a JSON map.
  Map<String, dynamic> toJson();


@override
bool operator ==(Object other) {
  return identical(this, other) || (other.runtimeType == runtimeType&&other is RoomOccupant&&(identical(other.startTime, startTime) || other.startTime == startTime)&&(identical(other.endTime, endTime) || other.endTime == endTime)&&(identical(other.subjectName, subjectName) || other.subjectName == subjectName)&&(identical(other.sectionLabel, sectionLabel) || other.sectionLabel == sectionLabel)&&(identical(other.teacherName, teacherName) || other.teacherName == teacherName)&&(identical(other.live, live) || other.live == live)&&(identical(other.sectionId, sectionId) || other.sectionId == sectionId)&&(identical(other.reserved, reserved) || other.reserved == reserved)&&(identical(other.blocking, blocking) || other.blocking == blocking));
}

@JsonKey(includeFromJson: false, includeToJson: false)
@override
int get hashCode => Object.hash(runtimeType,startTime,endTime,subjectName,sectionLabel,teacherName,live,sectionId,reserved,blocking);

@override
String toString() {
  return 'RoomOccupant(startTime: $startTime, endTime: $endTime, subjectName: $subjectName, sectionLabel: $sectionLabel, teacherName: $teacherName, live: $live, sectionId: $sectionId, reserved: $reserved, blocking: $blocking)';
}


}

/// @nodoc
abstract mixin class $RoomOccupantCopyWith<$Res>  {
  factory $RoomOccupantCopyWith(RoomOccupant value, $Res Function(RoomOccupant) _then) = _$RoomOccupantCopyWithImpl;
@useResult
$Res call({
 String startTime, String endTime, String subjectName, String sectionLabel, String teacherName, bool live, String sectionId, bool reserved, bool blocking
});




}
/// @nodoc
class _$RoomOccupantCopyWithImpl<$Res>
    implements $RoomOccupantCopyWith<$Res> {
  _$RoomOccupantCopyWithImpl(this._self, this._then);

  final RoomOccupant _self;
  final $Res Function(RoomOccupant) _then;

/// Create a copy of RoomOccupant
/// with the given fields replaced by the non-null parameter values.
@pragma('vm:prefer-inline') @override $Res call({Object? startTime = null,Object? endTime = null,Object? subjectName = null,Object? sectionLabel = null,Object? teacherName = null,Object? live = null,Object? sectionId = null,Object? reserved = null,Object? blocking = null,}) {
  return _then(RoomOccupant(
startTime: null == startTime ? _self.startTime : startTime // ignore: cast_nullable_to_non_nullable
as String,endTime: null == endTime ? _self.endTime : endTime // ignore: cast_nullable_to_non_nullable
as String,subjectName: null == subjectName ? _self.subjectName : subjectName // ignore: cast_nullable_to_non_nullable
as String,sectionLabel: null == sectionLabel ? _self.sectionLabel : sectionLabel // ignore: cast_nullable_to_non_nullable
as String,teacherName: null == teacherName ? _self.teacherName : teacherName // ignore: cast_nullable_to_non_nullable
as String,live: null == live ? _self.live : live // ignore: cast_nullable_to_non_nullable
as bool,sectionId: null == sectionId ? _self.sectionId : sectionId // ignore: cast_nullable_to_non_nullable
as String,reserved: null == reserved ? _self.reserved : reserved // ignore: cast_nullable_to_non_nullable
as bool,blocking: null == blocking ? _self.blocking : blocking // ignore: cast_nullable_to_non_nullable
as bool,
  ));
}

}


/// Adds pattern-matching-related methods to [RoomOccupant].
extension RoomOccupantPatterns on RoomOccupant {
/// A variant of `map` that fallback to returning `orElse`.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case _:
///     return orElse();
/// }
/// ```

@optionalTypeArgs TResult maybeMap<TResult extends Object?>(TResult Function( _RoomOccupant value)?  $default,{required TResult orElse(),}){
final _that = this;
switch (_that) {
case _RoomOccupant() when $default != null:
return $default(_that);case _:
  return orElse();

}
}
/// A `switch`-like method, using callbacks.
///
/// Callbacks receives the raw object, upcasted.
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case final Subclass2 value:
///     return ...;
/// }
/// ```

@optionalTypeArgs TResult map<TResult extends Object?>(TResult Function( _RoomOccupant value)  $default,){
final _that = this;
switch (_that) {
case _RoomOccupant():
return $default(_that);case _:
  throw StateError('Unexpected subclass');

}
}
/// A variant of `map` that fallback to returning `null`.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case _:
///     return null;
/// }
/// ```

@optionalTypeArgs TResult? mapOrNull<TResult extends Object?>(TResult? Function( _RoomOccupant value)?  $default,){
final _that = this;
switch (_that) {
case _RoomOccupant() when $default != null:
return $default(_that);case _:
  return null;

}
}
/// A variant of `when` that fallback to an `orElse` callback.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case _:
///     return orElse();
/// }
/// ```

@optionalTypeArgs TResult maybeWhen<TResult extends Object?>(TResult Function( String startTime,  String endTime,  String subjectName,  String sectionLabel,  String teacherName,  bool live,  String sectionId,  bool reserved,  bool blocking)?  $default,{required TResult orElse(),}) {final _that = this;
switch (_that) {
case _RoomOccupant() when $default != null:
return $default(_that.startTime,_that.endTime,_that.subjectName,_that.sectionLabel,_that.teacherName,_that.live,_that.sectionId,_that.reserved,_that.blocking);case _:
  return orElse();

}
}
/// A `switch`-like method, using callbacks.
///
/// As opposed to `map`, this offers destructuring.
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case Subclass2(:final field2):
///     return ...;
/// }
/// ```

@optionalTypeArgs TResult when<TResult extends Object?>(TResult Function( String startTime,  String endTime,  String subjectName,  String sectionLabel,  String teacherName,  bool live,  String sectionId,  bool reserved,  bool blocking)  $default,) {final _that = this;
switch (_that) {
case _RoomOccupant():
return $default(_that.startTime,_that.endTime,_that.subjectName,_that.sectionLabel,_that.teacherName,_that.live,_that.sectionId,_that.reserved,_that.blocking);case _:
  throw StateError('Unexpected subclass');

}
}
/// A variant of `when` that fallback to returning `null`
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case _:
///     return null;
/// }
/// ```

@optionalTypeArgs TResult? whenOrNull<TResult extends Object?>(TResult? Function( String startTime,  String endTime,  String subjectName,  String sectionLabel,  String teacherName,  bool live,  String sectionId,  bool reserved,  bool blocking)?  $default,) {final _that = this;
switch (_that) {
case _RoomOccupant() when $default != null:
return $default(_that.startTime,_that.endTime,_that.subjectName,_that.sectionLabel,_that.teacherName,_that.live,_that.sectionId,_that.reserved,_that.blocking);case _:
  return null;

}
}

}

/// @nodoc

@JsonSerializable(fieldRename: FieldRename.none, explicitToJson: true)
class _RoomOccupant implements RoomOccupant {
  const _RoomOccupant({required this.startTime, required this.endTime, this.subjectName = '', this.sectionLabel = '', this.teacherName = '', this.live = false, this.sectionId = '', this.reserved = false, this.blocking = false});
  factory _RoomOccupant.fromJson(Map<String, dynamic> json) => _$RoomOccupantFromJson(json);

@override final  String startTime;
@override final  String endTime;
@override@JsonKey() final  String subjectName;
@override@JsonKey() final  String sectionLabel;
@override@JsonKey() final  String teacherName;
@override@JsonKey() final  bool live;
@override@JsonKey() final  String sectionId;
/// Rooms are no longer reserved; always false.
@override@JsonKey() final  bool reserved;
/// Another class is already listed here, so the professor is asked to confirm.
@override@JsonKey() final  bool blocking;

/// Create a copy of RoomOccupant
/// with the given fields replaced by the non-null parameter values.
@override @JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
_$RoomOccupantCopyWith<_RoomOccupant> get copyWith => __$RoomOccupantCopyWithImpl<_RoomOccupant>(this, _$identity);

@override
Map<String, dynamic> toJson() {
  return _$RoomOccupantToJson(this, );
}

@override
bool operator ==(Object other) {
  return identical(this, other) || (other.runtimeType == runtimeType&&other is _RoomOccupant&&(identical(other.startTime, startTime) || other.startTime == startTime)&&(identical(other.endTime, endTime) || other.endTime == endTime)&&(identical(other.subjectName, subjectName) || other.subjectName == subjectName)&&(identical(other.sectionLabel, sectionLabel) || other.sectionLabel == sectionLabel)&&(identical(other.teacherName, teacherName) || other.teacherName == teacherName)&&(identical(other.live, live) || other.live == live)&&(identical(other.sectionId, sectionId) || other.sectionId == sectionId)&&(identical(other.reserved, reserved) || other.reserved == reserved)&&(identical(other.blocking, blocking) || other.blocking == blocking));
}

@JsonKey(includeFromJson: false, includeToJson: false)
@override
int get hashCode => Object.hash(runtimeType,startTime,endTime,subjectName,sectionLabel,teacherName,live,sectionId,reserved,blocking);

@override
String toString() {
  return 'RoomOccupant(startTime: $startTime, endTime: $endTime, subjectName: $subjectName, sectionLabel: $sectionLabel, teacherName: $teacherName, live: $live, sectionId: $sectionId, reserved: $reserved, blocking: $blocking)';
}


}

/// @nodoc
abstract mixin class _$RoomOccupantCopyWith<$Res> implements $RoomOccupantCopyWith<$Res> {
  factory _$RoomOccupantCopyWith(_RoomOccupant value, $Res Function(_RoomOccupant) _then) = __$RoomOccupantCopyWithImpl;
@override @useResult
$Res call({
 String startTime, String endTime, String subjectName, String sectionLabel, String teacherName, bool live, String sectionId, bool reserved, bool blocking
});




}
/// @nodoc
class __$RoomOccupantCopyWithImpl<$Res>
    implements _$RoomOccupantCopyWith<$Res> {
  __$RoomOccupantCopyWithImpl(this._self, this._then);

  final _RoomOccupant _self;
  final $Res Function(_RoomOccupant) _then;

/// Create a copy of RoomOccupant
/// with the given fields replaced by the non-null parameter values.
@override @pragma('vm:prefer-inline') $Res call({Object? startTime = null,Object? endTime = null,Object? subjectName = null,Object? sectionLabel = null,Object? teacherName = null,Object? live = null,Object? sectionId = null,Object? reserved = null,Object? blocking = null,}) {
  return _then(_RoomOccupant(
startTime: null == startTime ? _self.startTime : startTime // ignore: cast_nullable_to_non_nullable
as String,endTime: null == endTime ? _self.endTime : endTime // ignore: cast_nullable_to_non_nullable
as String,subjectName: null == subjectName ? _self.subjectName : subjectName // ignore: cast_nullable_to_non_nullable
as String,sectionLabel: null == sectionLabel ? _self.sectionLabel : sectionLabel // ignore: cast_nullable_to_non_nullable
as String,teacherName: null == teacherName ? _self.teacherName : teacherName // ignore: cast_nullable_to_non_nullable
as String,live: null == live ? _self.live : live // ignore: cast_nullable_to_non_nullable
as bool,sectionId: null == sectionId ? _self.sectionId : sectionId // ignore: cast_nullable_to_non_nullable
as String,reserved: null == reserved ? _self.reserved : reserved // ignore: cast_nullable_to_non_nullable
as bool,blocking: null == blocking ? _self.blocking : blocking // ignore: cast_nullable_to_non_nullable
as bool,
  ));
}


}


/// @nodoc
mixin _$RoomAvailabilityResult {

 String get roomId; String get code; String? get name; RoomAvailabilityStatus get status;/// Another class is listed in part of this time, so the professor is asked to confirm.
 bool get blocked; List<RoomOccupant> get occupants;
/// Create a copy of RoomAvailabilityResult
/// with the given fields replaced by the non-null parameter values.
@JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
$RoomAvailabilityResultCopyWith<RoomAvailabilityResult> get copyWith => _$RoomAvailabilityResultCopyWithImpl<RoomAvailabilityResult>(this as RoomAvailabilityResult, _$identity);

  /// Serializes this RoomAvailabilityResult to a JSON map.
  Map<String, dynamic> toJson();


@override
bool operator ==(Object other) {
  return identical(this, other) || (other.runtimeType == runtimeType&&other is RoomAvailabilityResult&&(identical(other.roomId, roomId) || other.roomId == roomId)&&(identical(other.code, code) || other.code == code)&&(identical(other.name, name) || other.name == name)&&(identical(other.status, status) || other.status == status)&&(identical(other.blocked, blocked) || other.blocked == blocked)&&const DeepCollectionEquality().equals(other.occupants, occupants));
}

@JsonKey(includeFromJson: false, includeToJson: false)
@override
int get hashCode => Object.hash(runtimeType,roomId,code,name,status,blocked,const DeepCollectionEquality().hash(occupants));

@override
String toString() {
  return 'RoomAvailabilityResult(roomId: $roomId, code: $code, name: $name, status: $status, blocked: $blocked, occupants: $occupants)';
}


}

/// @nodoc
abstract mixin class $RoomAvailabilityResultCopyWith<$Res>  {
  factory $RoomAvailabilityResultCopyWith(RoomAvailabilityResult value, $Res Function(RoomAvailabilityResult) _then) = _$RoomAvailabilityResultCopyWithImpl;
@useResult
$Res call({
 String roomId, String code, String? name, RoomAvailabilityStatus status, bool blocked, List<RoomOccupant> occupants
});




}
/// @nodoc
class _$RoomAvailabilityResultCopyWithImpl<$Res>
    implements $RoomAvailabilityResultCopyWith<$Res> {
  _$RoomAvailabilityResultCopyWithImpl(this._self, this._then);

  final RoomAvailabilityResult _self;
  final $Res Function(RoomAvailabilityResult) _then;

/// Create a copy of RoomAvailabilityResult
/// with the given fields replaced by the non-null parameter values.
@pragma('vm:prefer-inline') @override $Res call({Object? roomId = null,Object? code = null,Object? name = freezed,Object? status = null,Object? blocked = null,Object? occupants = null,}) {
  return _then(RoomAvailabilityResult(
roomId: null == roomId ? _self.roomId : roomId // ignore: cast_nullable_to_non_nullable
as String,code: null == code ? _self.code : code // ignore: cast_nullable_to_non_nullable
as String,name: freezed == name ? _self.name : name // ignore: cast_nullable_to_non_nullable
as String?,status: null == status ? _self.status : status // ignore: cast_nullable_to_non_nullable
as RoomAvailabilityStatus,blocked: null == blocked ? _self.blocked : blocked // ignore: cast_nullable_to_non_nullable
as bool,occupants: null == occupants ? _self.occupants : occupants // ignore: cast_nullable_to_non_nullable
as List<RoomOccupant>,
  ));
}

}


/// Adds pattern-matching-related methods to [RoomAvailabilityResult].
extension RoomAvailabilityResultPatterns on RoomAvailabilityResult {
/// A variant of `map` that fallback to returning `orElse`.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case _:
///     return orElse();
/// }
/// ```

@optionalTypeArgs TResult maybeMap<TResult extends Object?>(TResult Function( _RoomAvailabilityResult value)?  $default,{required TResult orElse(),}){
final _that = this;
switch (_that) {
case _RoomAvailabilityResult() when $default != null:
return $default(_that);case _:
  return orElse();

}
}
/// A `switch`-like method, using callbacks.
///
/// Callbacks receives the raw object, upcasted.
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case final Subclass2 value:
///     return ...;
/// }
/// ```

@optionalTypeArgs TResult map<TResult extends Object?>(TResult Function( _RoomAvailabilityResult value)  $default,){
final _that = this;
switch (_that) {
case _RoomAvailabilityResult():
return $default(_that);case _:
  throw StateError('Unexpected subclass');

}
}
/// A variant of `map` that fallback to returning `null`.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case _:
///     return null;
/// }
/// ```

@optionalTypeArgs TResult? mapOrNull<TResult extends Object?>(TResult? Function( _RoomAvailabilityResult value)?  $default,){
final _that = this;
switch (_that) {
case _RoomAvailabilityResult() when $default != null:
return $default(_that);case _:
  return null;

}
}
/// A variant of `when` that fallback to an `orElse` callback.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case _:
///     return orElse();
/// }
/// ```

@optionalTypeArgs TResult maybeWhen<TResult extends Object?>(TResult Function( String roomId,  String code,  String? name,  RoomAvailabilityStatus status,  bool blocked,  List<RoomOccupant> occupants)?  $default,{required TResult orElse(),}) {final _that = this;
switch (_that) {
case _RoomAvailabilityResult() when $default != null:
return $default(_that.roomId,_that.code,_that.name,_that.status,_that.blocked,_that.occupants);case _:
  return orElse();

}
}
/// A `switch`-like method, using callbacks.
///
/// As opposed to `map`, this offers destructuring.
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case Subclass2(:final field2):
///     return ...;
/// }
/// ```

@optionalTypeArgs TResult when<TResult extends Object?>(TResult Function( String roomId,  String code,  String? name,  RoomAvailabilityStatus status,  bool blocked,  List<RoomOccupant> occupants)  $default,) {final _that = this;
switch (_that) {
case _RoomAvailabilityResult():
return $default(_that.roomId,_that.code,_that.name,_that.status,_that.blocked,_that.occupants);case _:
  throw StateError('Unexpected subclass');

}
}
/// A variant of `when` that fallback to returning `null`
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case _:
///     return null;
/// }
/// ```

@optionalTypeArgs TResult? whenOrNull<TResult extends Object?>(TResult? Function( String roomId,  String code,  String? name,  RoomAvailabilityStatus status,  bool blocked,  List<RoomOccupant> occupants)?  $default,) {final _that = this;
switch (_that) {
case _RoomAvailabilityResult() when $default != null:
return $default(_that.roomId,_that.code,_that.name,_that.status,_that.blocked,_that.occupants);case _:
  return null;

}
}

}

/// @nodoc

@JsonSerializable(fieldRename: FieldRename.none, explicitToJson: true, converters: [RoomAvailabilityStatusConverter()])
class _RoomAvailabilityResult implements RoomAvailabilityResult {
  const _RoomAvailabilityResult({required this.roomId, required this.code, this.name, required this.status, this.blocked = false,  List<RoomOccupant> occupants = const <RoomOccupant>[]}): _occupants = occupants;
  factory _RoomAvailabilityResult.fromJson(Map<String, dynamic> json) => _$RoomAvailabilityResultFromJson(json);

@override final  String roomId;
@override final  String code;
@override final  String? name;
@override final  RoomAvailabilityStatus status;
/// Another class is listed in part of this time, so the professor is asked to confirm.
@override@JsonKey() final  bool blocked;
 final  List<RoomOccupant> _occupants;
@override@JsonKey() List<RoomOccupant> get occupants {
  if (_occupants is EqualUnmodifiableListView) return _occupants;
  // ignore: implicit_dynamic_type
  return EqualUnmodifiableListView(_occupants);
}


/// Create a copy of RoomAvailabilityResult
/// with the given fields replaced by the non-null parameter values.
@override @JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
_$RoomAvailabilityResultCopyWith<_RoomAvailabilityResult> get copyWith => __$RoomAvailabilityResultCopyWithImpl<_RoomAvailabilityResult>(this, _$identity);

@override
Map<String, dynamic> toJson() {
  return _$RoomAvailabilityResultToJson(this, );
}

@override
bool operator ==(Object other) {
  return identical(this, other) || (other.runtimeType == runtimeType&&other is _RoomAvailabilityResult&&(identical(other.roomId, roomId) || other.roomId == roomId)&&(identical(other.code, code) || other.code == code)&&(identical(other.name, name) || other.name == name)&&(identical(other.status, status) || other.status == status)&&(identical(other.blocked, blocked) || other.blocked == blocked)&&const DeepCollectionEquality().equals(other._occupants, _occupants));
}

@JsonKey(includeFromJson: false, includeToJson: false)
@override
int get hashCode => Object.hash(runtimeType,roomId,code,name,status,blocked,const DeepCollectionEquality().hash(_occupants));

@override
String toString() {
  return 'RoomAvailabilityResult(roomId: $roomId, code: $code, name: $name, status: $status, blocked: $blocked, occupants: $occupants)';
}


}

/// @nodoc
abstract mixin class _$RoomAvailabilityResultCopyWith<$Res> implements $RoomAvailabilityResultCopyWith<$Res> {
  factory _$RoomAvailabilityResultCopyWith(_RoomAvailabilityResult value, $Res Function(_RoomAvailabilityResult) _then) = __$RoomAvailabilityResultCopyWithImpl;
@override @useResult
$Res call({
 String roomId, String code, String? name, RoomAvailabilityStatus status, bool blocked, List<RoomOccupant> occupants
});




}
/// @nodoc
class __$RoomAvailabilityResultCopyWithImpl<$Res>
    implements _$RoomAvailabilityResultCopyWith<$Res> {
  __$RoomAvailabilityResultCopyWithImpl(this._self, this._then);

  final _RoomAvailabilityResult _self;
  final $Res Function(_RoomAvailabilityResult) _then;

/// Create a copy of RoomAvailabilityResult
/// with the given fields replaced by the non-null parameter values.
@override @pragma('vm:prefer-inline') $Res call({Object? roomId = null,Object? code = null,Object? name = freezed,Object? status = null,Object? blocked = null,Object? occupants = null,}) {
  return _then(_RoomAvailabilityResult(
roomId: null == roomId ? _self.roomId : roomId // ignore: cast_nullable_to_non_nullable
as String,code: null == code ? _self.code : code // ignore: cast_nullable_to_non_nullable
as String,name: freezed == name ? _self.name : name // ignore: cast_nullable_to_non_nullable
as String?,status: null == status ? _self.status : status // ignore: cast_nullable_to_non_nullable
as RoomAvailabilityStatus,blocked: null == blocked ? _self.blocked : blocked // ignore: cast_nullable_to_non_nullable
as bool,occupants: null == occupants ? _self._occupants : occupants // ignore: cast_nullable_to_non_nullable
as List<RoomOccupant>,
  ));
}


}


/// @nodoc
mixin _$RoomAvailabilityWindowResult {

 String get date; String get startTime; String get endTime; List<RoomAvailabilityResult> get rooms;
/// Create a copy of RoomAvailabilityWindowResult
/// with the given fields replaced by the non-null parameter values.
@JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
$RoomAvailabilityWindowResultCopyWith<RoomAvailabilityWindowResult> get copyWith => _$RoomAvailabilityWindowResultCopyWithImpl<RoomAvailabilityWindowResult>(this as RoomAvailabilityWindowResult, _$identity);

  /// Serializes this RoomAvailabilityWindowResult to a JSON map.
  Map<String, dynamic> toJson();


@override
bool operator ==(Object other) {
  return identical(this, other) || (other.runtimeType == runtimeType&&other is RoomAvailabilityWindowResult&&(identical(other.date, date) || other.date == date)&&(identical(other.startTime, startTime) || other.startTime == startTime)&&(identical(other.endTime, endTime) || other.endTime == endTime)&&const DeepCollectionEquality().equals(other.rooms, rooms));
}

@JsonKey(includeFromJson: false, includeToJson: false)
@override
int get hashCode => Object.hash(runtimeType,date,startTime,endTime,const DeepCollectionEquality().hash(rooms));

@override
String toString() {
  return 'RoomAvailabilityWindowResult(date: $date, startTime: $startTime, endTime: $endTime, rooms: $rooms)';
}


}

/// @nodoc
abstract mixin class $RoomAvailabilityWindowResultCopyWith<$Res>  {
  factory $RoomAvailabilityWindowResultCopyWith(RoomAvailabilityWindowResult value, $Res Function(RoomAvailabilityWindowResult) _then) = _$RoomAvailabilityWindowResultCopyWithImpl;
@useResult
$Res call({
 String date, String startTime, String endTime, List<RoomAvailabilityResult> rooms
});




}
/// @nodoc
class _$RoomAvailabilityWindowResultCopyWithImpl<$Res>
    implements $RoomAvailabilityWindowResultCopyWith<$Res> {
  _$RoomAvailabilityWindowResultCopyWithImpl(this._self, this._then);

  final RoomAvailabilityWindowResult _self;
  final $Res Function(RoomAvailabilityWindowResult) _then;

/// Create a copy of RoomAvailabilityWindowResult
/// with the given fields replaced by the non-null parameter values.
@pragma('vm:prefer-inline') @override $Res call({Object? date = null,Object? startTime = null,Object? endTime = null,Object? rooms = null,}) {
  return _then(RoomAvailabilityWindowResult(
date: null == date ? _self.date : date // ignore: cast_nullable_to_non_nullable
as String,startTime: null == startTime ? _self.startTime : startTime // ignore: cast_nullable_to_non_nullable
as String,endTime: null == endTime ? _self.endTime : endTime // ignore: cast_nullable_to_non_nullable
as String,rooms: null == rooms ? _self.rooms : rooms // ignore: cast_nullable_to_non_nullable
as List<RoomAvailabilityResult>,
  ));
}

}


/// Adds pattern-matching-related methods to [RoomAvailabilityWindowResult].
extension RoomAvailabilityWindowResultPatterns on RoomAvailabilityWindowResult {
/// A variant of `map` that fallback to returning `orElse`.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case _:
///     return orElse();
/// }
/// ```

@optionalTypeArgs TResult maybeMap<TResult extends Object?>(TResult Function( _RoomAvailabilityWindowResult value)?  $default,{required TResult orElse(),}){
final _that = this;
switch (_that) {
case _RoomAvailabilityWindowResult() when $default != null:
return $default(_that);case _:
  return orElse();

}
}
/// A `switch`-like method, using callbacks.
///
/// Callbacks receives the raw object, upcasted.
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case final Subclass2 value:
///     return ...;
/// }
/// ```

@optionalTypeArgs TResult map<TResult extends Object?>(TResult Function( _RoomAvailabilityWindowResult value)  $default,){
final _that = this;
switch (_that) {
case _RoomAvailabilityWindowResult():
return $default(_that);case _:
  throw StateError('Unexpected subclass');

}
}
/// A variant of `map` that fallback to returning `null`.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case _:
///     return null;
/// }
/// ```

@optionalTypeArgs TResult? mapOrNull<TResult extends Object?>(TResult? Function( _RoomAvailabilityWindowResult value)?  $default,){
final _that = this;
switch (_that) {
case _RoomAvailabilityWindowResult() when $default != null:
return $default(_that);case _:
  return null;

}
}
/// A variant of `when` that fallback to an `orElse` callback.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case _:
///     return orElse();
/// }
/// ```

@optionalTypeArgs TResult maybeWhen<TResult extends Object?>(TResult Function( String date,  String startTime,  String endTime,  List<RoomAvailabilityResult> rooms)?  $default,{required TResult orElse(),}) {final _that = this;
switch (_that) {
case _RoomAvailabilityWindowResult() when $default != null:
return $default(_that.date,_that.startTime,_that.endTime,_that.rooms);case _:
  return orElse();

}
}
/// A `switch`-like method, using callbacks.
///
/// As opposed to `map`, this offers destructuring.
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case Subclass2(:final field2):
///     return ...;
/// }
/// ```

@optionalTypeArgs TResult when<TResult extends Object?>(TResult Function( String date,  String startTime,  String endTime,  List<RoomAvailabilityResult> rooms)  $default,) {final _that = this;
switch (_that) {
case _RoomAvailabilityWindowResult():
return $default(_that.date,_that.startTime,_that.endTime,_that.rooms);case _:
  throw StateError('Unexpected subclass');

}
}
/// A variant of `when` that fallback to returning `null`
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case _:
///     return null;
/// }
/// ```

@optionalTypeArgs TResult? whenOrNull<TResult extends Object?>(TResult? Function( String date,  String startTime,  String endTime,  List<RoomAvailabilityResult> rooms)?  $default,) {final _that = this;
switch (_that) {
case _RoomAvailabilityWindowResult() when $default != null:
return $default(_that.date,_that.startTime,_that.endTime,_that.rooms);case _:
  return null;

}
}

}

/// @nodoc

@JsonSerializable(fieldRename: FieldRename.none, explicitToJson: true)
class _RoomAvailabilityWindowResult implements RoomAvailabilityWindowResult {
  const _RoomAvailabilityWindowResult({required this.date, required this.startTime, required this.endTime,  List<RoomAvailabilityResult> rooms = const <RoomAvailabilityResult>[]}): _rooms = rooms;
  factory _RoomAvailabilityWindowResult.fromJson(Map<String, dynamic> json) => _$RoomAvailabilityWindowResultFromJson(json);

@override final  String date;
@override final  String startTime;
@override final  String endTime;
 final  List<RoomAvailabilityResult> _rooms;
@override@JsonKey() List<RoomAvailabilityResult> get rooms {
  if (_rooms is EqualUnmodifiableListView) return _rooms;
  // ignore: implicit_dynamic_type
  return EqualUnmodifiableListView(_rooms);
}


/// Create a copy of RoomAvailabilityWindowResult
/// with the given fields replaced by the non-null parameter values.
@override @JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
_$RoomAvailabilityWindowResultCopyWith<_RoomAvailabilityWindowResult> get copyWith => __$RoomAvailabilityWindowResultCopyWithImpl<_RoomAvailabilityWindowResult>(this, _$identity);

@override
Map<String, dynamic> toJson() {
  return _$RoomAvailabilityWindowResultToJson(this, );
}

@override
bool operator ==(Object other) {
  return identical(this, other) || (other.runtimeType == runtimeType&&other is _RoomAvailabilityWindowResult&&(identical(other.date, date) || other.date == date)&&(identical(other.startTime, startTime) || other.startTime == startTime)&&(identical(other.endTime, endTime) || other.endTime == endTime)&&const DeepCollectionEquality().equals(other._rooms, _rooms));
}

@JsonKey(includeFromJson: false, includeToJson: false)
@override
int get hashCode => Object.hash(runtimeType,date,startTime,endTime,const DeepCollectionEquality().hash(_rooms));

@override
String toString() {
  return 'RoomAvailabilityWindowResult(date: $date, startTime: $startTime, endTime: $endTime, rooms: $rooms)';
}


}

/// @nodoc
abstract mixin class _$RoomAvailabilityWindowResultCopyWith<$Res> implements $RoomAvailabilityWindowResultCopyWith<$Res> {
  factory _$RoomAvailabilityWindowResultCopyWith(_RoomAvailabilityWindowResult value, $Res Function(_RoomAvailabilityWindowResult) _then) = __$RoomAvailabilityWindowResultCopyWithImpl;
@override @useResult
$Res call({
 String date, String startTime, String endTime, List<RoomAvailabilityResult> rooms
});




}
/// @nodoc
class __$RoomAvailabilityWindowResultCopyWithImpl<$Res>
    implements _$RoomAvailabilityWindowResultCopyWith<$Res> {
  __$RoomAvailabilityWindowResultCopyWithImpl(this._self, this._then);

  final _RoomAvailabilityWindowResult _self;
  final $Res Function(_RoomAvailabilityWindowResult) _then;

/// Create a copy of RoomAvailabilityWindowResult
/// with the given fields replaced by the non-null parameter values.
@override @pragma('vm:prefer-inline') $Res call({Object? date = null,Object? startTime = null,Object? endTime = null,Object? rooms = null,}) {
  return _then(_RoomAvailabilityWindowResult(
date: null == date ? _self.date : date // ignore: cast_nullable_to_non_nullable
as String,startTime: null == startTime ? _self.startTime : startTime // ignore: cast_nullable_to_non_nullable
as String,endTime: null == endTime ? _self.endTime : endTime // ignore: cast_nullable_to_non_nullable
as String,rooms: null == rooms ? _self._rooms : rooms // ignore: cast_nullable_to_non_nullable
as List<RoomAvailabilityResult>,
  ));
}


}


/// @nodoc
mixin _$RoomAvailabilityWindow {

 String get date; String get startTime; String get endTime;
/// Create a copy of RoomAvailabilityWindow
/// with the given fields replaced by the non-null parameter values.
@JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
$RoomAvailabilityWindowCopyWith<RoomAvailabilityWindow> get copyWith => _$RoomAvailabilityWindowCopyWithImpl<RoomAvailabilityWindow>(this as RoomAvailabilityWindow, _$identity);

  /// Serializes this RoomAvailabilityWindow to a JSON map.
  Map<String, dynamic> toJson();


@override
bool operator ==(Object other) {
  return identical(this, other) || (other.runtimeType == runtimeType&&other is RoomAvailabilityWindow&&(identical(other.date, date) || other.date == date)&&(identical(other.startTime, startTime) || other.startTime == startTime)&&(identical(other.endTime, endTime) || other.endTime == endTime));
}

@JsonKey(includeFromJson: false, includeToJson: false)
@override
int get hashCode => Object.hash(runtimeType,date,startTime,endTime);

@override
String toString() {
  return 'RoomAvailabilityWindow(date: $date, startTime: $startTime, endTime: $endTime)';
}


}

/// @nodoc
abstract mixin class $RoomAvailabilityWindowCopyWith<$Res>  {
  factory $RoomAvailabilityWindowCopyWith(RoomAvailabilityWindow value, $Res Function(RoomAvailabilityWindow) _then) = _$RoomAvailabilityWindowCopyWithImpl;
@useResult
$Res call({
 String date, String startTime, String endTime
});




}
/// @nodoc
class _$RoomAvailabilityWindowCopyWithImpl<$Res>
    implements $RoomAvailabilityWindowCopyWith<$Res> {
  _$RoomAvailabilityWindowCopyWithImpl(this._self, this._then);

  final RoomAvailabilityWindow _self;
  final $Res Function(RoomAvailabilityWindow) _then;

/// Create a copy of RoomAvailabilityWindow
/// with the given fields replaced by the non-null parameter values.
@pragma('vm:prefer-inline') @override $Res call({Object? date = null,Object? startTime = null,Object? endTime = null,}) {
  return _then(RoomAvailabilityWindow(
date: null == date ? _self.date : date // ignore: cast_nullable_to_non_nullable
as String,startTime: null == startTime ? _self.startTime : startTime // ignore: cast_nullable_to_non_nullable
as String,endTime: null == endTime ? _self.endTime : endTime // ignore: cast_nullable_to_non_nullable
as String,
  ));
}

}


/// Adds pattern-matching-related methods to [RoomAvailabilityWindow].
extension RoomAvailabilityWindowPatterns on RoomAvailabilityWindow {
/// A variant of `map` that fallback to returning `orElse`.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case _:
///     return orElse();
/// }
/// ```

@optionalTypeArgs TResult maybeMap<TResult extends Object?>(TResult Function( _RoomAvailabilityWindow value)?  $default,{required TResult orElse(),}){
final _that = this;
switch (_that) {
case _RoomAvailabilityWindow() when $default != null:
return $default(_that);case _:
  return orElse();

}
}
/// A `switch`-like method, using callbacks.
///
/// Callbacks receives the raw object, upcasted.
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case final Subclass2 value:
///     return ...;
/// }
/// ```

@optionalTypeArgs TResult map<TResult extends Object?>(TResult Function( _RoomAvailabilityWindow value)  $default,){
final _that = this;
switch (_that) {
case _RoomAvailabilityWindow():
return $default(_that);case _:
  throw StateError('Unexpected subclass');

}
}
/// A variant of `map` that fallback to returning `null`.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case _:
///     return null;
/// }
/// ```

@optionalTypeArgs TResult? mapOrNull<TResult extends Object?>(TResult? Function( _RoomAvailabilityWindow value)?  $default,){
final _that = this;
switch (_that) {
case _RoomAvailabilityWindow() when $default != null:
return $default(_that);case _:
  return null;

}
}
/// A variant of `when` that fallback to an `orElse` callback.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case _:
///     return orElse();
/// }
/// ```

@optionalTypeArgs TResult maybeWhen<TResult extends Object?>(TResult Function( String date,  String startTime,  String endTime)?  $default,{required TResult orElse(),}) {final _that = this;
switch (_that) {
case _RoomAvailabilityWindow() when $default != null:
return $default(_that.date,_that.startTime,_that.endTime);case _:
  return orElse();

}
}
/// A `switch`-like method, using callbacks.
///
/// As opposed to `map`, this offers destructuring.
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case Subclass2(:final field2):
///     return ...;
/// }
/// ```

@optionalTypeArgs TResult when<TResult extends Object?>(TResult Function( String date,  String startTime,  String endTime)  $default,) {final _that = this;
switch (_that) {
case _RoomAvailabilityWindow():
return $default(_that.date,_that.startTime,_that.endTime);case _:
  throw StateError('Unexpected subclass');

}
}
/// A variant of `when` that fallback to returning `null`
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case _:
///     return null;
/// }
/// ```

@optionalTypeArgs TResult? whenOrNull<TResult extends Object?>(TResult? Function( String date,  String startTime,  String endTime)?  $default,) {final _that = this;
switch (_that) {
case _RoomAvailabilityWindow() when $default != null:
return $default(_that.date,_that.startTime,_that.endTime);case _:
  return null;

}
}

}

/// @nodoc

@JsonSerializable(fieldRename: FieldRename.none, explicitToJson: true)
class _RoomAvailabilityWindow implements RoomAvailabilityWindow {
  const _RoomAvailabilityWindow({required this.date, required this.startTime, required this.endTime});
  factory _RoomAvailabilityWindow.fromJson(Map<String, dynamic> json) => _$RoomAvailabilityWindowFromJson(json);

@override final  String date;
@override final  String startTime;
@override final  String endTime;

/// Create a copy of RoomAvailabilityWindow
/// with the given fields replaced by the non-null parameter values.
@override @JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
_$RoomAvailabilityWindowCopyWith<_RoomAvailabilityWindow> get copyWith => __$RoomAvailabilityWindowCopyWithImpl<_RoomAvailabilityWindow>(this, _$identity);

@override
Map<String, dynamic> toJson() {
  return _$RoomAvailabilityWindowToJson(this, );
}

@override
bool operator ==(Object other) {
  return identical(this, other) || (other.runtimeType == runtimeType&&other is _RoomAvailabilityWindow&&(identical(other.date, date) || other.date == date)&&(identical(other.startTime, startTime) || other.startTime == startTime)&&(identical(other.endTime, endTime) || other.endTime == endTime));
}

@JsonKey(includeFromJson: false, includeToJson: false)
@override
int get hashCode => Object.hash(runtimeType,date,startTime,endTime);

@override
String toString() {
  return 'RoomAvailabilityWindow(date: $date, startTime: $startTime, endTime: $endTime)';
}


}

/// @nodoc
abstract mixin class _$RoomAvailabilityWindowCopyWith<$Res> implements $RoomAvailabilityWindowCopyWith<$Res> {
  factory _$RoomAvailabilityWindowCopyWith(_RoomAvailabilityWindow value, $Res Function(_RoomAvailabilityWindow) _then) = __$RoomAvailabilityWindowCopyWithImpl;
@override @useResult
$Res call({
 String date, String startTime, String endTime
});




}
/// @nodoc
class __$RoomAvailabilityWindowCopyWithImpl<$Res>
    implements _$RoomAvailabilityWindowCopyWith<$Res> {
  __$RoomAvailabilityWindowCopyWithImpl(this._self, this._then);

  final _RoomAvailabilityWindow _self;
  final $Res Function(_RoomAvailabilityWindow) _then;

/// Create a copy of RoomAvailabilityWindow
/// with the given fields replaced by the non-null parameter values.
@override @pragma('vm:prefer-inline') $Res call({Object? date = null,Object? startTime = null,Object? endTime = null,}) {
  return _then(_RoomAvailabilityWindow(
date: null == date ? _self.date : date // ignore: cast_nullable_to_non_nullable
as String,startTime: null == startTime ? _self.startTime : startTime // ignore: cast_nullable_to_non_nullable
as String,endTime: null == endTime ? _self.endTime : endTime // ignore: cast_nullable_to_non_nullable
as String,
  ));
}


}


/// @nodoc
mixin _$CreateRoomInput {

 String get code; String? get name; String? get building; int? get capacity;
/// Create a copy of CreateRoomInput
/// with the given fields replaced by the non-null parameter values.
@JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
$CreateRoomInputCopyWith<CreateRoomInput> get copyWith => _$CreateRoomInputCopyWithImpl<CreateRoomInput>(this as CreateRoomInput, _$identity);

  /// Serializes this CreateRoomInput to a JSON map.
  Map<String, dynamic> toJson();


@override
bool operator ==(Object other) {
  return identical(this, other) || (other.runtimeType == runtimeType&&other is CreateRoomInput&&(identical(other.code, code) || other.code == code)&&(identical(other.name, name) || other.name == name)&&(identical(other.building, building) || other.building == building)&&(identical(other.capacity, capacity) || other.capacity == capacity));
}

@JsonKey(includeFromJson: false, includeToJson: false)
@override
int get hashCode => Object.hash(runtimeType,code,name,building,capacity);

@override
String toString() {
  return 'CreateRoomInput(code: $code, name: $name, building: $building, capacity: $capacity)';
}


}

/// @nodoc
abstract mixin class $CreateRoomInputCopyWith<$Res>  {
  factory $CreateRoomInputCopyWith(CreateRoomInput value, $Res Function(CreateRoomInput) _then) = _$CreateRoomInputCopyWithImpl;
@useResult
$Res call({
 String code, String? name, String? building, int? capacity
});




}
/// @nodoc
class _$CreateRoomInputCopyWithImpl<$Res>
    implements $CreateRoomInputCopyWith<$Res> {
  _$CreateRoomInputCopyWithImpl(this._self, this._then);

  final CreateRoomInput _self;
  final $Res Function(CreateRoomInput) _then;

/// Create a copy of CreateRoomInput
/// with the given fields replaced by the non-null parameter values.
@pragma('vm:prefer-inline') @override $Res call({Object? code = null,Object? name = freezed,Object? building = freezed,Object? capacity = freezed,}) {
  return _then(CreateRoomInput(
code: null == code ? _self.code : code // ignore: cast_nullable_to_non_nullable
as String,name: freezed == name ? _self.name : name // ignore: cast_nullable_to_non_nullable
as String?,building: freezed == building ? _self.building : building // ignore: cast_nullable_to_non_nullable
as String?,capacity: freezed == capacity ? _self.capacity : capacity // ignore: cast_nullable_to_non_nullable
as int?,
  ));
}

}


/// Adds pattern-matching-related methods to [CreateRoomInput].
extension CreateRoomInputPatterns on CreateRoomInput {
/// A variant of `map` that fallback to returning `orElse`.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case _:
///     return orElse();
/// }
/// ```

@optionalTypeArgs TResult maybeMap<TResult extends Object?>(TResult Function( _CreateRoomInput value)?  $default,{required TResult orElse(),}){
final _that = this;
switch (_that) {
case _CreateRoomInput() when $default != null:
return $default(_that);case _:
  return orElse();

}
}
/// A `switch`-like method, using callbacks.
///
/// Callbacks receives the raw object, upcasted.
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case final Subclass2 value:
///     return ...;
/// }
/// ```

@optionalTypeArgs TResult map<TResult extends Object?>(TResult Function( _CreateRoomInput value)  $default,){
final _that = this;
switch (_that) {
case _CreateRoomInput():
return $default(_that);case _:
  throw StateError('Unexpected subclass');

}
}
/// A variant of `map` that fallback to returning `null`.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case _:
///     return null;
/// }
/// ```

@optionalTypeArgs TResult? mapOrNull<TResult extends Object?>(TResult? Function( _CreateRoomInput value)?  $default,){
final _that = this;
switch (_that) {
case _CreateRoomInput() when $default != null:
return $default(_that);case _:
  return null;

}
}
/// A variant of `when` that fallback to an `orElse` callback.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case _:
///     return orElse();
/// }
/// ```

@optionalTypeArgs TResult maybeWhen<TResult extends Object?>(TResult Function( String code,  String? name,  String? building,  int? capacity)?  $default,{required TResult orElse(),}) {final _that = this;
switch (_that) {
case _CreateRoomInput() when $default != null:
return $default(_that.code,_that.name,_that.building,_that.capacity);case _:
  return orElse();

}
}
/// A `switch`-like method, using callbacks.
///
/// As opposed to `map`, this offers destructuring.
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case Subclass2(:final field2):
///     return ...;
/// }
/// ```

@optionalTypeArgs TResult when<TResult extends Object?>(TResult Function( String code,  String? name,  String? building,  int? capacity)  $default,) {final _that = this;
switch (_that) {
case _CreateRoomInput():
return $default(_that.code,_that.name,_that.building,_that.capacity);case _:
  throw StateError('Unexpected subclass');

}
}
/// A variant of `when` that fallback to returning `null`
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case _:
///     return null;
/// }
/// ```

@optionalTypeArgs TResult? whenOrNull<TResult extends Object?>(TResult? Function( String code,  String? name,  String? building,  int? capacity)?  $default,) {final _that = this;
switch (_that) {
case _CreateRoomInput() when $default != null:
return $default(_that.code,_that.name,_that.building,_that.capacity);case _:
  return null;

}
}

}

/// @nodoc

@JsonSerializable(fieldRename: FieldRename.none, explicitToJson: true)
class _CreateRoomInput implements CreateRoomInput {
  const _CreateRoomInput({required this.code, this.name, this.building, this.capacity});
  factory _CreateRoomInput.fromJson(Map<String, dynamic> json) => _$CreateRoomInputFromJson(json);

@override final  String code;
@override final  String? name;
@override final  String? building;
@override final  int? capacity;

/// Create a copy of CreateRoomInput
/// with the given fields replaced by the non-null parameter values.
@override @JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
_$CreateRoomInputCopyWith<_CreateRoomInput> get copyWith => __$CreateRoomInputCopyWithImpl<_CreateRoomInput>(this, _$identity);

@override
Map<String, dynamic> toJson() {
  return _$CreateRoomInputToJson(this, );
}

@override
bool operator ==(Object other) {
  return identical(this, other) || (other.runtimeType == runtimeType&&other is _CreateRoomInput&&(identical(other.code, code) || other.code == code)&&(identical(other.name, name) || other.name == name)&&(identical(other.building, building) || other.building == building)&&(identical(other.capacity, capacity) || other.capacity == capacity));
}

@JsonKey(includeFromJson: false, includeToJson: false)
@override
int get hashCode => Object.hash(runtimeType,code,name,building,capacity);

@override
String toString() {
  return 'CreateRoomInput(code: $code, name: $name, building: $building, capacity: $capacity)';
}


}

/// @nodoc
abstract mixin class _$CreateRoomInputCopyWith<$Res> implements $CreateRoomInputCopyWith<$Res> {
  factory _$CreateRoomInputCopyWith(_CreateRoomInput value, $Res Function(_CreateRoomInput) _then) = __$CreateRoomInputCopyWithImpl;
@override @useResult
$Res call({
 String code, String? name, String? building, int? capacity
});




}
/// @nodoc
class __$CreateRoomInputCopyWithImpl<$Res>
    implements _$CreateRoomInputCopyWith<$Res> {
  __$CreateRoomInputCopyWithImpl(this._self, this._then);

  final _CreateRoomInput _self;
  final $Res Function(_CreateRoomInput) _then;

/// Create a copy of CreateRoomInput
/// with the given fields replaced by the non-null parameter values.
@override @pragma('vm:prefer-inline') $Res call({Object? code = null,Object? name = freezed,Object? building = freezed,Object? capacity = freezed,}) {
  return _then(_CreateRoomInput(
code: null == code ? _self.code : code // ignore: cast_nullable_to_non_nullable
as String,name: freezed == name ? _self.name : name // ignore: cast_nullable_to_non_nullable
as String?,building: freezed == building ? _self.building : building // ignore: cast_nullable_to_non_nullable
as String?,capacity: freezed == capacity ? _self.capacity : capacity // ignore: cast_nullable_to_non_nullable
as int?,
  ));
}


}


/// @nodoc
mixin _$UpdateRoomInput {

 String? get code; String? get name; String? get building; int? get capacity; bool? get isActive;
/// Create a copy of UpdateRoomInput
/// with the given fields replaced by the non-null parameter values.
@JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
$UpdateRoomInputCopyWith<UpdateRoomInput> get copyWith => _$UpdateRoomInputCopyWithImpl<UpdateRoomInput>(this as UpdateRoomInput, _$identity);

  /// Serializes this UpdateRoomInput to a JSON map.
  Map<String, dynamic> toJson();


@override
bool operator ==(Object other) {
  return identical(this, other) || (other.runtimeType == runtimeType&&other is UpdateRoomInput&&(identical(other.code, code) || other.code == code)&&(identical(other.name, name) || other.name == name)&&(identical(other.building, building) || other.building == building)&&(identical(other.capacity, capacity) || other.capacity == capacity)&&(identical(other.isActive, isActive) || other.isActive == isActive));
}

@JsonKey(includeFromJson: false, includeToJson: false)
@override
int get hashCode => Object.hash(runtimeType,code,name,building,capacity,isActive);

@override
String toString() {
  return 'UpdateRoomInput(code: $code, name: $name, building: $building, capacity: $capacity, isActive: $isActive)';
}


}

/// @nodoc
abstract mixin class $UpdateRoomInputCopyWith<$Res>  {
  factory $UpdateRoomInputCopyWith(UpdateRoomInput value, $Res Function(UpdateRoomInput) _then) = _$UpdateRoomInputCopyWithImpl;
@useResult
$Res call({
 String? code, String? name, String? building, int? capacity, bool? isActive
});




}
/// @nodoc
class _$UpdateRoomInputCopyWithImpl<$Res>
    implements $UpdateRoomInputCopyWith<$Res> {
  _$UpdateRoomInputCopyWithImpl(this._self, this._then);

  final UpdateRoomInput _self;
  final $Res Function(UpdateRoomInput) _then;

/// Create a copy of UpdateRoomInput
/// with the given fields replaced by the non-null parameter values.
@pragma('vm:prefer-inline') @override $Res call({Object? code = freezed,Object? name = freezed,Object? building = freezed,Object? capacity = freezed,Object? isActive = freezed,}) {
  return _then(UpdateRoomInput(
code: freezed == code ? _self.code : code // ignore: cast_nullable_to_non_nullable
as String?,name: freezed == name ? _self.name : name // ignore: cast_nullable_to_non_nullable
as String?,building: freezed == building ? _self.building : building // ignore: cast_nullable_to_non_nullable
as String?,capacity: freezed == capacity ? _self.capacity : capacity // ignore: cast_nullable_to_non_nullable
as int?,isActive: freezed == isActive ? _self.isActive : isActive // ignore: cast_nullable_to_non_nullable
as bool?,
  ));
}

}


/// Adds pattern-matching-related methods to [UpdateRoomInput].
extension UpdateRoomInputPatterns on UpdateRoomInput {
/// A variant of `map` that fallback to returning `orElse`.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case _:
///     return orElse();
/// }
/// ```

@optionalTypeArgs TResult maybeMap<TResult extends Object?>(TResult Function( _UpdateRoomInput value)?  $default,{required TResult orElse(),}){
final _that = this;
switch (_that) {
case _UpdateRoomInput() when $default != null:
return $default(_that);case _:
  return orElse();

}
}
/// A `switch`-like method, using callbacks.
///
/// Callbacks receives the raw object, upcasted.
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case final Subclass2 value:
///     return ...;
/// }
/// ```

@optionalTypeArgs TResult map<TResult extends Object?>(TResult Function( _UpdateRoomInput value)  $default,){
final _that = this;
switch (_that) {
case _UpdateRoomInput():
return $default(_that);case _:
  throw StateError('Unexpected subclass');

}
}
/// A variant of `map` that fallback to returning `null`.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case _:
///     return null;
/// }
/// ```

@optionalTypeArgs TResult? mapOrNull<TResult extends Object?>(TResult? Function( _UpdateRoomInput value)?  $default,){
final _that = this;
switch (_that) {
case _UpdateRoomInput() when $default != null:
return $default(_that);case _:
  return null;

}
}
/// A variant of `when` that fallback to an `orElse` callback.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case _:
///     return orElse();
/// }
/// ```

@optionalTypeArgs TResult maybeWhen<TResult extends Object?>(TResult Function( String? code,  String? name,  String? building,  int? capacity,  bool? isActive)?  $default,{required TResult orElse(),}) {final _that = this;
switch (_that) {
case _UpdateRoomInput() when $default != null:
return $default(_that.code,_that.name,_that.building,_that.capacity,_that.isActive);case _:
  return orElse();

}
}
/// A `switch`-like method, using callbacks.
///
/// As opposed to `map`, this offers destructuring.
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case Subclass2(:final field2):
///     return ...;
/// }
/// ```

@optionalTypeArgs TResult when<TResult extends Object?>(TResult Function( String? code,  String? name,  String? building,  int? capacity,  bool? isActive)  $default,) {final _that = this;
switch (_that) {
case _UpdateRoomInput():
return $default(_that.code,_that.name,_that.building,_that.capacity,_that.isActive);case _:
  throw StateError('Unexpected subclass');

}
}
/// A variant of `when` that fallback to returning `null`
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case _:
///     return null;
/// }
/// ```

@optionalTypeArgs TResult? whenOrNull<TResult extends Object?>(TResult? Function( String? code,  String? name,  String? building,  int? capacity,  bool? isActive)?  $default,) {final _that = this;
switch (_that) {
case _UpdateRoomInput() when $default != null:
return $default(_that.code,_that.name,_that.building,_that.capacity,_that.isActive);case _:
  return null;

}
}

}

/// @nodoc

@JsonSerializable(fieldRename: FieldRename.none, explicitToJson: true)
class _UpdateRoomInput implements UpdateRoomInput {
  const _UpdateRoomInput({this.code, this.name, this.building, this.capacity, this.isActive});
  factory _UpdateRoomInput.fromJson(Map<String, dynamic> json) => _$UpdateRoomInputFromJson(json);

@override final  String? code;
@override final  String? name;
@override final  String? building;
@override final  int? capacity;
@override final  bool? isActive;

/// Create a copy of UpdateRoomInput
/// with the given fields replaced by the non-null parameter values.
@override @JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
_$UpdateRoomInputCopyWith<_UpdateRoomInput> get copyWith => __$UpdateRoomInputCopyWithImpl<_UpdateRoomInput>(this, _$identity);

@override
Map<String, dynamic> toJson() {
  return _$UpdateRoomInputToJson(this, );
}

@override
bool operator ==(Object other) {
  return identical(this, other) || (other.runtimeType == runtimeType&&other is _UpdateRoomInput&&(identical(other.code, code) || other.code == code)&&(identical(other.name, name) || other.name == name)&&(identical(other.building, building) || other.building == building)&&(identical(other.capacity, capacity) || other.capacity == capacity)&&(identical(other.isActive, isActive) || other.isActive == isActive));
}

@JsonKey(includeFromJson: false, includeToJson: false)
@override
int get hashCode => Object.hash(runtimeType,code,name,building,capacity,isActive);

@override
String toString() {
  return 'UpdateRoomInput(code: $code, name: $name, building: $building, capacity: $capacity, isActive: $isActive)';
}


}

/// @nodoc
abstract mixin class _$UpdateRoomInputCopyWith<$Res> implements $UpdateRoomInputCopyWith<$Res> {
  factory _$UpdateRoomInputCopyWith(_UpdateRoomInput value, $Res Function(_UpdateRoomInput) _then) = __$UpdateRoomInputCopyWithImpl;
@override @useResult
$Res call({
 String? code, String? name, String? building, int? capacity, bool? isActive
});




}
/// @nodoc
class __$UpdateRoomInputCopyWithImpl<$Res>
    implements _$UpdateRoomInputCopyWith<$Res> {
  __$UpdateRoomInputCopyWithImpl(this._self, this._then);

  final _UpdateRoomInput _self;
  final $Res Function(_UpdateRoomInput) _then;

/// Create a copy of UpdateRoomInput
/// with the given fields replaced by the non-null parameter values.
@override @pragma('vm:prefer-inline') $Res call({Object? code = freezed,Object? name = freezed,Object? building = freezed,Object? capacity = freezed,Object? isActive = freezed,}) {
  return _then(_UpdateRoomInput(
code: freezed == code ? _self.code : code // ignore: cast_nullable_to_non_nullable
as String?,name: freezed == name ? _self.name : name // ignore: cast_nullable_to_non_nullable
as String?,building: freezed == building ? _self.building : building // ignore: cast_nullable_to_non_nullable
as String?,capacity: freezed == capacity ? _self.capacity : capacity // ignore: cast_nullable_to_non_nullable
as int?,isActive: freezed == isActive ? _self.isActive : isActive // ignore: cast_nullable_to_non_nullable
as bool?,
  ));
}


}


/// @nodoc
mixin _$RoomOverlapConflict {

 String get roomId; String get roomCode; String get date; String get startTime; String get endTime; String get subjectName; String get sectionLabel; String get teacherName; bool get live; String get sectionId;
/// Create a copy of RoomOverlapConflict
/// with the given fields replaced by the non-null parameter values.
@JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
$RoomOverlapConflictCopyWith<RoomOverlapConflict> get copyWith => _$RoomOverlapConflictCopyWithImpl<RoomOverlapConflict>(this as RoomOverlapConflict, _$identity);

  /// Serializes this RoomOverlapConflict to a JSON map.
  Map<String, dynamic> toJson();


@override
bool operator ==(Object other) {
  return identical(this, other) || (other.runtimeType == runtimeType&&other is RoomOverlapConflict&&(identical(other.roomId, roomId) || other.roomId == roomId)&&(identical(other.roomCode, roomCode) || other.roomCode == roomCode)&&(identical(other.date, date) || other.date == date)&&(identical(other.startTime, startTime) || other.startTime == startTime)&&(identical(other.endTime, endTime) || other.endTime == endTime)&&(identical(other.subjectName, subjectName) || other.subjectName == subjectName)&&(identical(other.sectionLabel, sectionLabel) || other.sectionLabel == sectionLabel)&&(identical(other.teacherName, teacherName) || other.teacherName == teacherName)&&(identical(other.live, live) || other.live == live)&&(identical(other.sectionId, sectionId) || other.sectionId == sectionId));
}

@JsonKey(includeFromJson: false, includeToJson: false)
@override
int get hashCode => Object.hash(runtimeType,roomId,roomCode,date,startTime,endTime,subjectName,sectionLabel,teacherName,live,sectionId);

@override
String toString() {
  return 'RoomOverlapConflict(roomId: $roomId, roomCode: $roomCode, date: $date, startTime: $startTime, endTime: $endTime, subjectName: $subjectName, sectionLabel: $sectionLabel, teacherName: $teacherName, live: $live, sectionId: $sectionId)';
}


}

/// @nodoc
abstract mixin class $RoomOverlapConflictCopyWith<$Res>  {
  factory $RoomOverlapConflictCopyWith(RoomOverlapConflict value, $Res Function(RoomOverlapConflict) _then) = _$RoomOverlapConflictCopyWithImpl;
@useResult
$Res call({
 String roomId, String roomCode, String date, String startTime, String endTime, String subjectName, String sectionLabel, String teacherName, bool live, String sectionId
});




}
/// @nodoc
class _$RoomOverlapConflictCopyWithImpl<$Res>
    implements $RoomOverlapConflictCopyWith<$Res> {
  _$RoomOverlapConflictCopyWithImpl(this._self, this._then);

  final RoomOverlapConflict _self;
  final $Res Function(RoomOverlapConflict) _then;

/// Create a copy of RoomOverlapConflict
/// with the given fields replaced by the non-null parameter values.
@pragma('vm:prefer-inline') @override $Res call({Object? roomId = null,Object? roomCode = null,Object? date = null,Object? startTime = null,Object? endTime = null,Object? subjectName = null,Object? sectionLabel = null,Object? teacherName = null,Object? live = null,Object? sectionId = null,}) {
  return _then(RoomOverlapConflict(
roomId: null == roomId ? _self.roomId : roomId // ignore: cast_nullable_to_non_nullable
as String,roomCode: null == roomCode ? _self.roomCode : roomCode // ignore: cast_nullable_to_non_nullable
as String,date: null == date ? _self.date : date // ignore: cast_nullable_to_non_nullable
as String,startTime: null == startTime ? _self.startTime : startTime // ignore: cast_nullable_to_non_nullable
as String,endTime: null == endTime ? _self.endTime : endTime // ignore: cast_nullable_to_non_nullable
as String,subjectName: null == subjectName ? _self.subjectName : subjectName // ignore: cast_nullable_to_non_nullable
as String,sectionLabel: null == sectionLabel ? _self.sectionLabel : sectionLabel // ignore: cast_nullable_to_non_nullable
as String,teacherName: null == teacherName ? _self.teacherName : teacherName // ignore: cast_nullable_to_non_nullable
as String,live: null == live ? _self.live : live // ignore: cast_nullable_to_non_nullable
as bool,sectionId: null == sectionId ? _self.sectionId : sectionId // ignore: cast_nullable_to_non_nullable
as String,
  ));
}

}


/// Adds pattern-matching-related methods to [RoomOverlapConflict].
extension RoomOverlapConflictPatterns on RoomOverlapConflict {
/// A variant of `map` that fallback to returning `orElse`.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case _:
///     return orElse();
/// }
/// ```

@optionalTypeArgs TResult maybeMap<TResult extends Object?>(TResult Function( _RoomOverlapConflict value)?  $default,{required TResult orElse(),}){
final _that = this;
switch (_that) {
case _RoomOverlapConflict() when $default != null:
return $default(_that);case _:
  return orElse();

}
}
/// A `switch`-like method, using callbacks.
///
/// Callbacks receives the raw object, upcasted.
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case final Subclass2 value:
///     return ...;
/// }
/// ```

@optionalTypeArgs TResult map<TResult extends Object?>(TResult Function( _RoomOverlapConflict value)  $default,){
final _that = this;
switch (_that) {
case _RoomOverlapConflict():
return $default(_that);case _:
  throw StateError('Unexpected subclass');

}
}
/// A variant of `map` that fallback to returning `null`.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case final Subclass value:
///     return ...;
///   case _:
///     return null;
/// }
/// ```

@optionalTypeArgs TResult? mapOrNull<TResult extends Object?>(TResult? Function( _RoomOverlapConflict value)?  $default,){
final _that = this;
switch (_that) {
case _RoomOverlapConflict() when $default != null:
return $default(_that);case _:
  return null;

}
}
/// A variant of `when` that fallback to an `orElse` callback.
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case _:
///     return orElse();
/// }
/// ```

@optionalTypeArgs TResult maybeWhen<TResult extends Object?>(TResult Function( String roomId,  String roomCode,  String date,  String startTime,  String endTime,  String subjectName,  String sectionLabel,  String teacherName,  bool live,  String sectionId)?  $default,{required TResult orElse(),}) {final _that = this;
switch (_that) {
case _RoomOverlapConflict() when $default != null:
return $default(_that.roomId,_that.roomCode,_that.date,_that.startTime,_that.endTime,_that.subjectName,_that.sectionLabel,_that.teacherName,_that.live,_that.sectionId);case _:
  return orElse();

}
}
/// A `switch`-like method, using callbacks.
///
/// As opposed to `map`, this offers destructuring.
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case Subclass2(:final field2):
///     return ...;
/// }
/// ```

@optionalTypeArgs TResult when<TResult extends Object?>(TResult Function( String roomId,  String roomCode,  String date,  String startTime,  String endTime,  String subjectName,  String sectionLabel,  String teacherName,  bool live,  String sectionId)  $default,) {final _that = this;
switch (_that) {
case _RoomOverlapConflict():
return $default(_that.roomId,_that.roomCode,_that.date,_that.startTime,_that.endTime,_that.subjectName,_that.sectionLabel,_that.teacherName,_that.live,_that.sectionId);case _:
  throw StateError('Unexpected subclass');

}
}
/// A variant of `when` that fallback to returning `null`
///
/// It is equivalent to doing:
/// ```dart
/// switch (sealedClass) {
///   case Subclass(:final field):
///     return ...;
///   case _:
///     return null;
/// }
/// ```

@optionalTypeArgs TResult? whenOrNull<TResult extends Object?>(TResult? Function( String roomId,  String roomCode,  String date,  String startTime,  String endTime,  String subjectName,  String sectionLabel,  String teacherName,  bool live,  String sectionId)?  $default,) {final _that = this;
switch (_that) {
case _RoomOverlapConflict() when $default != null:
return $default(_that.roomId,_that.roomCode,_that.date,_that.startTime,_that.endTime,_that.subjectName,_that.sectionLabel,_that.teacherName,_that.live,_that.sectionId);case _:
  return null;

}
}

}

/// @nodoc

@JsonSerializable(fieldRename: FieldRename.none, explicitToJson: true)
class _RoomOverlapConflict implements RoomOverlapConflict {
  const _RoomOverlapConflict({required this.roomId, this.roomCode = '', required this.date, required this.startTime, required this.endTime, this.subjectName = '', this.sectionLabel = '', this.teacherName = '', this.live = false, this.sectionId = ''});
  factory _RoomOverlapConflict.fromJson(Map<String, dynamic> json) => _$RoomOverlapConflictFromJson(json);

@override final  String roomId;
@override@JsonKey() final  String roomCode;
@override final  String date;
@override final  String startTime;
@override final  String endTime;
@override@JsonKey() final  String subjectName;
@override@JsonKey() final  String sectionLabel;
@override@JsonKey() final  String teacherName;
@override@JsonKey() final  bool live;
@override@JsonKey() final  String sectionId;

/// Create a copy of RoomOverlapConflict
/// with the given fields replaced by the non-null parameter values.
@override @JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
_$RoomOverlapConflictCopyWith<_RoomOverlapConflict> get copyWith => __$RoomOverlapConflictCopyWithImpl<_RoomOverlapConflict>(this, _$identity);

@override
Map<String, dynamic> toJson() {
  return _$RoomOverlapConflictToJson(this, );
}

@override
bool operator ==(Object other) {
  return identical(this, other) || (other.runtimeType == runtimeType&&other is _RoomOverlapConflict&&(identical(other.roomId, roomId) || other.roomId == roomId)&&(identical(other.roomCode, roomCode) || other.roomCode == roomCode)&&(identical(other.date, date) || other.date == date)&&(identical(other.startTime, startTime) || other.startTime == startTime)&&(identical(other.endTime, endTime) || other.endTime == endTime)&&(identical(other.subjectName, subjectName) || other.subjectName == subjectName)&&(identical(other.sectionLabel, sectionLabel) || other.sectionLabel == sectionLabel)&&(identical(other.teacherName, teacherName) || other.teacherName == teacherName)&&(identical(other.live, live) || other.live == live)&&(identical(other.sectionId, sectionId) || other.sectionId == sectionId));
}

@JsonKey(includeFromJson: false, includeToJson: false)
@override
int get hashCode => Object.hash(runtimeType,roomId,roomCode,date,startTime,endTime,subjectName,sectionLabel,teacherName,live,sectionId);

@override
String toString() {
  return 'RoomOverlapConflict(roomId: $roomId, roomCode: $roomCode, date: $date, startTime: $startTime, endTime: $endTime, subjectName: $subjectName, sectionLabel: $sectionLabel, teacherName: $teacherName, live: $live, sectionId: $sectionId)';
}


}

/// @nodoc
abstract mixin class _$RoomOverlapConflictCopyWith<$Res> implements $RoomOverlapConflictCopyWith<$Res> {
  factory _$RoomOverlapConflictCopyWith(_RoomOverlapConflict value, $Res Function(_RoomOverlapConflict) _then) = __$RoomOverlapConflictCopyWithImpl;
@override @useResult
$Res call({
 String roomId, String roomCode, String date, String startTime, String endTime, String subjectName, String sectionLabel, String teacherName, bool live, String sectionId
});




}
/// @nodoc
class __$RoomOverlapConflictCopyWithImpl<$Res>
    implements _$RoomOverlapConflictCopyWith<$Res> {
  __$RoomOverlapConflictCopyWithImpl(this._self, this._then);

  final _RoomOverlapConflict _self;
  final $Res Function(_RoomOverlapConflict) _then;

/// Create a copy of RoomOverlapConflict
/// with the given fields replaced by the non-null parameter values.
@override @pragma('vm:prefer-inline') $Res call({Object? roomId = null,Object? roomCode = null,Object? date = null,Object? startTime = null,Object? endTime = null,Object? subjectName = null,Object? sectionLabel = null,Object? teacherName = null,Object? live = null,Object? sectionId = null,}) {
  return _then(_RoomOverlapConflict(
roomId: null == roomId ? _self.roomId : roomId // ignore: cast_nullable_to_non_nullable
as String,roomCode: null == roomCode ? _self.roomCode : roomCode // ignore: cast_nullable_to_non_nullable
as String,date: null == date ? _self.date : date // ignore: cast_nullable_to_non_nullable
as String,startTime: null == startTime ? _self.startTime : startTime // ignore: cast_nullable_to_non_nullable
as String,endTime: null == endTime ? _self.endTime : endTime // ignore: cast_nullable_to_non_nullable
as String,subjectName: null == subjectName ? _self.subjectName : subjectName // ignore: cast_nullable_to_non_nullable
as String,sectionLabel: null == sectionLabel ? _self.sectionLabel : sectionLabel // ignore: cast_nullable_to_non_nullable
as String,teacherName: null == teacherName ? _self.teacherName : teacherName // ignore: cast_nullable_to_non_nullable
as String,live: null == live ? _self.live : live // ignore: cast_nullable_to_non_nullable
as bool,sectionId: null == sectionId ? _self.sectionId : sectionId // ignore: cast_nullable_to_non_nullable
as String,
  ));
}


}

// dart format on
