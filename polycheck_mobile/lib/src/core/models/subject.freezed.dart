// GENERATED CODE - DO NOT MODIFY BY HAND
// coverage:ignore-file
// ignore_for_file: type=lint, type=warning, deprecated_member_use, deprecated_member_use_from_same_package
// ignore_for_file: unused_element, deprecated_member_use, deprecated_member_use_from_same_package, use_function_type_syntax_for_parameters, unnecessary_const, avoid_init_to_null, invalid_override_different_default_values_named, prefer_expression_function_bodies, annotate_overrides, invalid_annotation_target, unnecessary_question_mark

part of 'subject.dart';

// **************************************************************************
// FreezedGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// dart format off
T _$identity<T>(T value) => value;

/// @nodoc
mixin _$ScheduleDay {

 DayOfWeek get day; String get startTime; String get endTime; String? get room;/// Catalog room link (per-meeting override); `room` stays the snapshot.
 String? get roomId;
/// Create a copy of ScheduleDay
/// with the given fields replaced by the non-null parameter values.
@JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
$ScheduleDayCopyWith<ScheduleDay> get copyWith => _$ScheduleDayCopyWithImpl<ScheduleDay>(this as ScheduleDay, _$identity);

  /// Serializes this ScheduleDay to a JSON map.
  Map<String, dynamic> toJson();


@override
bool operator ==(Object other) {
  return identical(this, other) || (other.runtimeType == runtimeType&&other is ScheduleDay&&(identical(other.day, day) || other.day == day)&&(identical(other.startTime, startTime) || other.startTime == startTime)&&(identical(other.endTime, endTime) || other.endTime == endTime)&&(identical(other.room, room) || other.room == room)&&(identical(other.roomId, roomId) || other.roomId == roomId));
}

@JsonKey(includeFromJson: false, includeToJson: false)
@override
int get hashCode => Object.hash(runtimeType,day,startTime,endTime,room,roomId);

@override
String toString() {
  return 'ScheduleDay(day: $day, startTime: $startTime, endTime: $endTime, room: $room, roomId: $roomId)';
}


}

/// @nodoc
abstract mixin class $ScheduleDayCopyWith<$Res>  {
  factory $ScheduleDayCopyWith(ScheduleDay value, $Res Function(ScheduleDay) _then) = _$ScheduleDayCopyWithImpl;
@useResult
$Res call({
 DayOfWeek day, String startTime, String endTime, String? room, String? roomId
});




}
/// @nodoc
class _$ScheduleDayCopyWithImpl<$Res>
    implements $ScheduleDayCopyWith<$Res> {
  _$ScheduleDayCopyWithImpl(this._self, this._then);

  final ScheduleDay _self;
  final $Res Function(ScheduleDay) _then;

/// Create a copy of ScheduleDay
/// with the given fields replaced by the non-null parameter values.
@pragma('vm:prefer-inline') @override $Res call({Object? day = null,Object? startTime = null,Object? endTime = null,Object? room = freezed,Object? roomId = freezed,}) {
  return _then(ScheduleDay(
day: null == day ? _self.day : day // ignore: cast_nullable_to_non_nullable
as DayOfWeek,startTime: null == startTime ? _self.startTime : startTime // ignore: cast_nullable_to_non_nullable
as String,endTime: null == endTime ? _self.endTime : endTime // ignore: cast_nullable_to_non_nullable
as String,room: freezed == room ? _self.room : room // ignore: cast_nullable_to_non_nullable
as String?,roomId: freezed == roomId ? _self.roomId : roomId // ignore: cast_nullable_to_non_nullable
as String?,
  ));
}

}


/// Adds pattern-matching-related methods to [ScheduleDay].
extension ScheduleDayPatterns on ScheduleDay {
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

@optionalTypeArgs TResult maybeMap<TResult extends Object?>(TResult Function( _ScheduleDay value)?  $default,{required TResult orElse(),}){
final _that = this;
switch (_that) {
case _ScheduleDay() when $default != null:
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

@optionalTypeArgs TResult map<TResult extends Object?>(TResult Function( _ScheduleDay value)  $default,){
final _that = this;
switch (_that) {
case _ScheduleDay():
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

@optionalTypeArgs TResult? mapOrNull<TResult extends Object?>(TResult? Function( _ScheduleDay value)?  $default,){
final _that = this;
switch (_that) {
case _ScheduleDay() when $default != null:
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

@optionalTypeArgs TResult maybeWhen<TResult extends Object?>(TResult Function( DayOfWeek day,  String startTime,  String endTime,  String? room,  String? roomId)?  $default,{required TResult orElse(),}) {final _that = this;
switch (_that) {
case _ScheduleDay() when $default != null:
return $default(_that.day,_that.startTime,_that.endTime,_that.room,_that.roomId);case _:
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

@optionalTypeArgs TResult when<TResult extends Object?>(TResult Function( DayOfWeek day,  String startTime,  String endTime,  String? room,  String? roomId)  $default,) {final _that = this;
switch (_that) {
case _ScheduleDay():
return $default(_that.day,_that.startTime,_that.endTime,_that.room,_that.roomId);case _:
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

@optionalTypeArgs TResult? whenOrNull<TResult extends Object?>(TResult? Function( DayOfWeek day,  String startTime,  String endTime,  String? room,  String? roomId)?  $default,) {final _that = this;
switch (_that) {
case _ScheduleDay() when $default != null:
return $default(_that.day,_that.startTime,_that.endTime,_that.room,_that.roomId);case _:
  return null;

}
}

}

/// @nodoc

@JsonSerializable(fieldRename: FieldRename.none, explicitToJson: true, converters: [DayOfWeekConverter()])
class _ScheduleDay implements ScheduleDay {
  const _ScheduleDay({required this.day, required this.startTime, required this.endTime, this.room, this.roomId});
  factory _ScheduleDay.fromJson(Map<String, dynamic> json) => _$ScheduleDayFromJson(json);

@override final  DayOfWeek day;
@override final  String startTime;
@override final  String endTime;
@override final  String? room;
/// Catalog room link (per-meeting override); `room` stays the snapshot.
@override final  String? roomId;

/// Create a copy of ScheduleDay
/// with the given fields replaced by the non-null parameter values.
@override @JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
_$ScheduleDayCopyWith<_ScheduleDay> get copyWith => __$ScheduleDayCopyWithImpl<_ScheduleDay>(this, _$identity);

@override
Map<String, dynamic> toJson() {
  return _$ScheduleDayToJson(this, );
}

@override
bool operator ==(Object other) {
  return identical(this, other) || (other.runtimeType == runtimeType&&other is _ScheduleDay&&(identical(other.day, day) || other.day == day)&&(identical(other.startTime, startTime) || other.startTime == startTime)&&(identical(other.endTime, endTime) || other.endTime == endTime)&&(identical(other.room, room) || other.room == room)&&(identical(other.roomId, roomId) || other.roomId == roomId));
}

@JsonKey(includeFromJson: false, includeToJson: false)
@override
int get hashCode => Object.hash(runtimeType,day,startTime,endTime,room,roomId);

@override
String toString() {
  return 'ScheduleDay(day: $day, startTime: $startTime, endTime: $endTime, room: $room, roomId: $roomId)';
}


}

/// @nodoc
abstract mixin class _$ScheduleDayCopyWith<$Res> implements $ScheduleDayCopyWith<$Res> {
  factory _$ScheduleDayCopyWith(_ScheduleDay value, $Res Function(_ScheduleDay) _then) = __$ScheduleDayCopyWithImpl;
@override @useResult
$Res call({
 DayOfWeek day, String startTime, String endTime, String? room, String? roomId
});




}
/// @nodoc
class __$ScheduleDayCopyWithImpl<$Res>
    implements _$ScheduleDayCopyWith<$Res> {
  __$ScheduleDayCopyWithImpl(this._self, this._then);

  final _ScheduleDay _self;
  final $Res Function(_ScheduleDay) _then;

/// Create a copy of ScheduleDay
/// with the given fields replaced by the non-null parameter values.
@override @pragma('vm:prefer-inline') $Res call({Object? day = null,Object? startTime = null,Object? endTime = null,Object? room = freezed,Object? roomId = freezed,}) {
  return _then(_ScheduleDay(
day: null == day ? _self.day : day // ignore: cast_nullable_to_non_nullable
as DayOfWeek,startTime: null == startTime ? _self.startTime : startTime // ignore: cast_nullable_to_non_nullable
as String,endTime: null == endTime ? _self.endTime : endTime // ignore: cast_nullable_to_non_nullable
as String,room: freezed == room ? _self.room : room // ignore: cast_nullable_to_non_nullable
as String?,roomId: freezed == roomId ? _self.roomId : roomId // ignore: cast_nullable_to_non_nullable
as String?,
  ));
}


}


/// @nodoc
mixin _$SubjectCreatedBy {

 String get id; String get fullName;
/// Create a copy of SubjectCreatedBy
/// with the given fields replaced by the non-null parameter values.
@JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
$SubjectCreatedByCopyWith<SubjectCreatedBy> get copyWith => _$SubjectCreatedByCopyWithImpl<SubjectCreatedBy>(this as SubjectCreatedBy, _$identity);

  /// Serializes this SubjectCreatedBy to a JSON map.
  Map<String, dynamic> toJson();


@override
bool operator ==(Object other) {
  return identical(this, other) || (other.runtimeType == runtimeType&&other is SubjectCreatedBy&&(identical(other.id, id) || other.id == id)&&(identical(other.fullName, fullName) || other.fullName == fullName));
}

@JsonKey(includeFromJson: false, includeToJson: false)
@override
int get hashCode => Object.hash(runtimeType,id,fullName);

@override
String toString() {
  return 'SubjectCreatedBy(id: $id, fullName: $fullName)';
}


}

/// @nodoc
abstract mixin class $SubjectCreatedByCopyWith<$Res>  {
  factory $SubjectCreatedByCopyWith(SubjectCreatedBy value, $Res Function(SubjectCreatedBy) _then) = _$SubjectCreatedByCopyWithImpl;
@useResult
$Res call({
 String id, String fullName
});




}
/// @nodoc
class _$SubjectCreatedByCopyWithImpl<$Res>
    implements $SubjectCreatedByCopyWith<$Res> {
  _$SubjectCreatedByCopyWithImpl(this._self, this._then);

  final SubjectCreatedBy _self;
  final $Res Function(SubjectCreatedBy) _then;

/// Create a copy of SubjectCreatedBy
/// with the given fields replaced by the non-null parameter values.
@pragma('vm:prefer-inline') @override $Res call({Object? id = null,Object? fullName = null,}) {
  return _then(SubjectCreatedBy(
id: null == id ? _self.id : id // ignore: cast_nullable_to_non_nullable
as String,fullName: null == fullName ? _self.fullName : fullName // ignore: cast_nullable_to_non_nullable
as String,
  ));
}

}


/// Adds pattern-matching-related methods to [SubjectCreatedBy].
extension SubjectCreatedByPatterns on SubjectCreatedBy {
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

@optionalTypeArgs TResult maybeMap<TResult extends Object?>(TResult Function( _SubjectCreatedBy value)?  $default,{required TResult orElse(),}){
final _that = this;
switch (_that) {
case _SubjectCreatedBy() when $default != null:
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

@optionalTypeArgs TResult map<TResult extends Object?>(TResult Function( _SubjectCreatedBy value)  $default,){
final _that = this;
switch (_that) {
case _SubjectCreatedBy():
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

@optionalTypeArgs TResult? mapOrNull<TResult extends Object?>(TResult? Function( _SubjectCreatedBy value)?  $default,){
final _that = this;
switch (_that) {
case _SubjectCreatedBy() when $default != null:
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

@optionalTypeArgs TResult maybeWhen<TResult extends Object?>(TResult Function( String id,  String fullName)?  $default,{required TResult orElse(),}) {final _that = this;
switch (_that) {
case _SubjectCreatedBy() when $default != null:
return $default(_that.id,_that.fullName);case _:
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

@optionalTypeArgs TResult when<TResult extends Object?>(TResult Function( String id,  String fullName)  $default,) {final _that = this;
switch (_that) {
case _SubjectCreatedBy():
return $default(_that.id,_that.fullName);case _:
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

@optionalTypeArgs TResult? whenOrNull<TResult extends Object?>(TResult? Function( String id,  String fullName)?  $default,) {final _that = this;
switch (_that) {
case _SubjectCreatedBy() when $default != null:
return $default(_that.id,_that.fullName);case _:
  return null;

}
}

}

/// @nodoc

@JsonSerializable(fieldRename: FieldRename.none, explicitToJson: true)
class _SubjectCreatedBy implements SubjectCreatedBy {
  const _SubjectCreatedBy({required this.id, this.fullName = ''});
  factory _SubjectCreatedBy.fromJson(Map<String, dynamic> json) => _$SubjectCreatedByFromJson(json);

@override final  String id;
@override@JsonKey() final  String fullName;

/// Create a copy of SubjectCreatedBy
/// with the given fields replaced by the non-null parameter values.
@override @JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
_$SubjectCreatedByCopyWith<_SubjectCreatedBy> get copyWith => __$SubjectCreatedByCopyWithImpl<_SubjectCreatedBy>(this, _$identity);

@override
Map<String, dynamic> toJson() {
  return _$SubjectCreatedByToJson(this, );
}

@override
bool operator ==(Object other) {
  return identical(this, other) || (other.runtimeType == runtimeType&&other is _SubjectCreatedBy&&(identical(other.id, id) || other.id == id)&&(identical(other.fullName, fullName) || other.fullName == fullName));
}

@JsonKey(includeFromJson: false, includeToJson: false)
@override
int get hashCode => Object.hash(runtimeType,id,fullName);

@override
String toString() {
  return 'SubjectCreatedBy(id: $id, fullName: $fullName)';
}


}

/// @nodoc
abstract mixin class _$SubjectCreatedByCopyWith<$Res> implements $SubjectCreatedByCopyWith<$Res> {
  factory _$SubjectCreatedByCopyWith(_SubjectCreatedBy value, $Res Function(_SubjectCreatedBy) _then) = __$SubjectCreatedByCopyWithImpl;
@override @useResult
$Res call({
 String id, String fullName
});




}
/// @nodoc
class __$SubjectCreatedByCopyWithImpl<$Res>
    implements _$SubjectCreatedByCopyWith<$Res> {
  __$SubjectCreatedByCopyWithImpl(this._self, this._then);

  final _SubjectCreatedBy _self;
  final $Res Function(_SubjectCreatedBy) _then;

/// Create a copy of SubjectCreatedBy
/// with the given fields replaced by the non-null parameter values.
@override @pragma('vm:prefer-inline') $Res call({Object? id = null,Object? fullName = null,}) {
  return _then(_SubjectCreatedBy(
id: null == id ? _self.id : id // ignore: cast_nullable_to_non_nullable
as String,fullName: null == fullName ? _self.fullName : fullName // ignore: cast_nullable_to_non_nullable
as String,
  ));
}


}


/// @nodoc
mixin _$Subject {

 String get id; String get name; String get code; String? get description; String get createdAt; String get updatedAt;/// Set while the subject is archived (hidden at the end of a semester).
 String? get archivedAt;/// When an archived subject's evidence was erased.
 String? get evidencePurgedAt;/// Present on super-admin rows: the account that created the subject.
 SubjectCreatedBy? get createdBy;/// A professor's subject that the administrator has not approved yet; only
/// its creator can use it until then.
@JsonKey(readValue: _readAwaitingApproval) bool get awaitingApproval;/// Catalog replies only: the professor added it or already teaches it.
 bool get mine;
/// Create a copy of Subject
/// with the given fields replaced by the non-null parameter values.
@JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
$SubjectCopyWith<Subject> get copyWith => _$SubjectCopyWithImpl<Subject>(this as Subject, _$identity);

  /// Serializes this Subject to a JSON map.
  Map<String, dynamic> toJson();


@override
bool operator ==(Object other) {
  return identical(this, other) || (other.runtimeType == runtimeType&&other is Subject&&(identical(other.id, id) || other.id == id)&&(identical(other.name, name) || other.name == name)&&(identical(other.code, code) || other.code == code)&&(identical(other.description, description) || other.description == description)&&(identical(other.createdAt, createdAt) || other.createdAt == createdAt)&&(identical(other.updatedAt, updatedAt) || other.updatedAt == updatedAt)&&(identical(other.archivedAt, archivedAt) || other.archivedAt == archivedAt)&&(identical(other.evidencePurgedAt, evidencePurgedAt) || other.evidencePurgedAt == evidencePurgedAt)&&(identical(other.createdBy, createdBy) || other.createdBy == createdBy)&&(identical(other.awaitingApproval, awaitingApproval) || other.awaitingApproval == awaitingApproval)&&(identical(other.mine, mine) || other.mine == mine));
}

@JsonKey(includeFromJson: false, includeToJson: false)
@override
int get hashCode => Object.hash(runtimeType,id,name,code,description,createdAt,updatedAt,archivedAt,evidencePurgedAt,createdBy,awaitingApproval,mine);

@override
String toString() {
  return 'Subject(id: $id, name: $name, code: $code, description: $description, createdAt: $createdAt, updatedAt: $updatedAt, archivedAt: $archivedAt, evidencePurgedAt: $evidencePurgedAt, createdBy: $createdBy, awaitingApproval: $awaitingApproval, mine: $mine)';
}


}

/// @nodoc
abstract mixin class $SubjectCopyWith<$Res>  {
  factory $SubjectCopyWith(Subject value, $Res Function(Subject) _then) = _$SubjectCopyWithImpl;
@useResult
$Res call({
 String id, String name, String code, String? description, String createdAt, String updatedAt, String? archivedAt, String? evidencePurgedAt, SubjectCreatedBy? createdBy,@JsonKey(readValue: _readAwaitingApproval) bool awaitingApproval, bool mine
});


$SubjectCreatedByCopyWith<$Res>? get createdBy;

}
/// @nodoc
class _$SubjectCopyWithImpl<$Res>
    implements $SubjectCopyWith<$Res> {
  _$SubjectCopyWithImpl(this._self, this._then);

  final Subject _self;
  final $Res Function(Subject) _then;

/// Create a copy of Subject
/// with the given fields replaced by the non-null parameter values.
@pragma('vm:prefer-inline') @override $Res call({Object? id = null,Object? name = null,Object? code = null,Object? description = freezed,Object? createdAt = null,Object? updatedAt = null,Object? archivedAt = freezed,Object? evidencePurgedAt = freezed,Object? createdBy = freezed,Object? awaitingApproval = null,Object? mine = null,}) {
  return _then(Subject(
id: null == id ? _self.id : id // ignore: cast_nullable_to_non_nullable
as String,name: null == name ? _self.name : name // ignore: cast_nullable_to_non_nullable
as String,code: null == code ? _self.code : code // ignore: cast_nullable_to_non_nullable
as String,description: freezed == description ? _self.description : description // ignore: cast_nullable_to_non_nullable
as String?,createdAt: null == createdAt ? _self.createdAt : createdAt // ignore: cast_nullable_to_non_nullable
as String,updatedAt: null == updatedAt ? _self.updatedAt : updatedAt // ignore: cast_nullable_to_non_nullable
as String,archivedAt: freezed == archivedAt ? _self.archivedAt : archivedAt // ignore: cast_nullable_to_non_nullable
as String?,evidencePurgedAt: freezed == evidencePurgedAt ? _self.evidencePurgedAt : evidencePurgedAt // ignore: cast_nullable_to_non_nullable
as String?,createdBy: freezed == createdBy ? _self.createdBy : createdBy // ignore: cast_nullable_to_non_nullable
as SubjectCreatedBy?,awaitingApproval: null == awaitingApproval ? _self.awaitingApproval : awaitingApproval // ignore: cast_nullable_to_non_nullable
as bool,mine: null == mine ? _self.mine : mine // ignore: cast_nullable_to_non_nullable
as bool,
  ));
}
/// Create a copy of Subject
/// with the given fields replaced by the non-null parameter values.
@override
@pragma('vm:prefer-inline')
$SubjectCreatedByCopyWith<$Res>? get createdBy {
    if (_self.createdBy == null) {
    return null;
  }

  return $SubjectCreatedByCopyWith<$Res>(_self.createdBy!, (value) {
    return _then(_self.copyWith(createdBy: value));
  });
}
}


/// Adds pattern-matching-related methods to [Subject].
extension SubjectPatterns on Subject {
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

@optionalTypeArgs TResult maybeMap<TResult extends Object?>(TResult Function( _Subject value)?  $default,{required TResult orElse(),}){
final _that = this;
switch (_that) {
case _Subject() when $default != null:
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

@optionalTypeArgs TResult map<TResult extends Object?>(TResult Function( _Subject value)  $default,){
final _that = this;
switch (_that) {
case _Subject():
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

@optionalTypeArgs TResult? mapOrNull<TResult extends Object?>(TResult? Function( _Subject value)?  $default,){
final _that = this;
switch (_that) {
case _Subject() when $default != null:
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

@optionalTypeArgs TResult maybeWhen<TResult extends Object?>(TResult Function( String id,  String name,  String code,  String? description,  String createdAt,  String updatedAt,  String? archivedAt,  String? evidencePurgedAt,  SubjectCreatedBy? createdBy, @JsonKey(readValue: _readAwaitingApproval)  bool awaitingApproval,  bool mine)?  $default,{required TResult orElse(),}) {final _that = this;
switch (_that) {
case _Subject() when $default != null:
return $default(_that.id,_that.name,_that.code,_that.description,_that.createdAt,_that.updatedAt,_that.archivedAt,_that.evidencePurgedAt,_that.createdBy,_that.awaitingApproval,_that.mine);case _:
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

@optionalTypeArgs TResult when<TResult extends Object?>(TResult Function( String id,  String name,  String code,  String? description,  String createdAt,  String updatedAt,  String? archivedAt,  String? evidencePurgedAt,  SubjectCreatedBy? createdBy, @JsonKey(readValue: _readAwaitingApproval)  bool awaitingApproval,  bool mine)  $default,) {final _that = this;
switch (_that) {
case _Subject():
return $default(_that.id,_that.name,_that.code,_that.description,_that.createdAt,_that.updatedAt,_that.archivedAt,_that.evidencePurgedAt,_that.createdBy,_that.awaitingApproval,_that.mine);case _:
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

@optionalTypeArgs TResult? whenOrNull<TResult extends Object?>(TResult? Function( String id,  String name,  String code,  String? description,  String createdAt,  String updatedAt,  String? archivedAt,  String? evidencePurgedAt,  SubjectCreatedBy? createdBy, @JsonKey(readValue: _readAwaitingApproval)  bool awaitingApproval,  bool mine)?  $default,) {final _that = this;
switch (_that) {
case _Subject() when $default != null:
return $default(_that.id,_that.name,_that.code,_that.description,_that.createdAt,_that.updatedAt,_that.archivedAt,_that.evidencePurgedAt,_that.createdBy,_that.awaitingApproval,_that.mine);case _:
  return null;

}
}

}

/// @nodoc

@JsonSerializable(fieldRename: FieldRename.none, explicitToJson: true)
class _Subject implements Subject {
  const _Subject({required this.id, required this.name, required this.code, this.description, this.createdAt = '', this.updatedAt = '', this.archivedAt, this.evidencePurgedAt, this.createdBy, @JsonKey(readValue: _readAwaitingApproval) this.awaitingApproval = false, this.mine = false});
  factory _Subject.fromJson(Map<String, dynamic> json) => _$SubjectFromJson(json);

@override final  String id;
@override final  String name;
@override final  String code;
@override final  String? description;
@override@JsonKey() final  String createdAt;
@override@JsonKey() final  String updatedAt;
/// Set while the subject is archived (hidden at the end of a semester).
@override final  String? archivedAt;
/// When an archived subject's evidence was erased.
@override final  String? evidencePurgedAt;
/// Present on super-admin rows: the account that created the subject.
@override final  SubjectCreatedBy? createdBy;
/// A professor's subject that the administrator has not approved yet; only
/// its creator can use it until then.
@override@JsonKey(readValue: _readAwaitingApproval) final  bool awaitingApproval;
/// Catalog replies only: the professor added it or already teaches it.
@override@JsonKey() final  bool mine;

/// Create a copy of Subject
/// with the given fields replaced by the non-null parameter values.
@override @JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
_$SubjectCopyWith<_Subject> get copyWith => __$SubjectCopyWithImpl<_Subject>(this, _$identity);

@override
Map<String, dynamic> toJson() {
  return _$SubjectToJson(this, );
}

@override
bool operator ==(Object other) {
  return identical(this, other) || (other.runtimeType == runtimeType&&other is _Subject&&(identical(other.id, id) || other.id == id)&&(identical(other.name, name) || other.name == name)&&(identical(other.code, code) || other.code == code)&&(identical(other.description, description) || other.description == description)&&(identical(other.createdAt, createdAt) || other.createdAt == createdAt)&&(identical(other.updatedAt, updatedAt) || other.updatedAt == updatedAt)&&(identical(other.archivedAt, archivedAt) || other.archivedAt == archivedAt)&&(identical(other.evidencePurgedAt, evidencePurgedAt) || other.evidencePurgedAt == evidencePurgedAt)&&(identical(other.createdBy, createdBy) || other.createdBy == createdBy)&&(identical(other.awaitingApproval, awaitingApproval) || other.awaitingApproval == awaitingApproval)&&(identical(other.mine, mine) || other.mine == mine));
}

@JsonKey(includeFromJson: false, includeToJson: false)
@override
int get hashCode => Object.hash(runtimeType,id,name,code,description,createdAt,updatedAt,archivedAt,evidencePurgedAt,createdBy,awaitingApproval,mine);

@override
String toString() {
  return 'Subject(id: $id, name: $name, code: $code, description: $description, createdAt: $createdAt, updatedAt: $updatedAt, archivedAt: $archivedAt, evidencePurgedAt: $evidencePurgedAt, createdBy: $createdBy, awaitingApproval: $awaitingApproval, mine: $mine)';
}


}

/// @nodoc
abstract mixin class _$SubjectCopyWith<$Res> implements $SubjectCopyWith<$Res> {
  factory _$SubjectCopyWith(_Subject value, $Res Function(_Subject) _then) = __$SubjectCopyWithImpl;
@override @useResult
$Res call({
 String id, String name, String code, String? description, String createdAt, String updatedAt, String? archivedAt, String? evidencePurgedAt, SubjectCreatedBy? createdBy,@JsonKey(readValue: _readAwaitingApproval) bool awaitingApproval, bool mine
});


@override $SubjectCreatedByCopyWith<$Res>? get createdBy;

}
/// @nodoc
class __$SubjectCopyWithImpl<$Res>
    implements _$SubjectCopyWith<$Res> {
  __$SubjectCopyWithImpl(this._self, this._then);

  final _Subject _self;
  final $Res Function(_Subject) _then;

/// Create a copy of Subject
/// with the given fields replaced by the non-null parameter values.
@override @pragma('vm:prefer-inline') $Res call({Object? id = null,Object? name = null,Object? code = null,Object? description = freezed,Object? createdAt = null,Object? updatedAt = null,Object? archivedAt = freezed,Object? evidencePurgedAt = freezed,Object? createdBy = freezed,Object? awaitingApproval = null,Object? mine = null,}) {
  return _then(_Subject(
id: null == id ? _self.id : id // ignore: cast_nullable_to_non_nullable
as String,name: null == name ? _self.name : name // ignore: cast_nullable_to_non_nullable
as String,code: null == code ? _self.code : code // ignore: cast_nullable_to_non_nullable
as String,description: freezed == description ? _self.description : description // ignore: cast_nullable_to_non_nullable
as String?,createdAt: null == createdAt ? _self.createdAt : createdAt // ignore: cast_nullable_to_non_nullable
as String,updatedAt: null == updatedAt ? _self.updatedAt : updatedAt // ignore: cast_nullable_to_non_nullable
as String,archivedAt: freezed == archivedAt ? _self.archivedAt : archivedAt // ignore: cast_nullable_to_non_nullable
as String?,evidencePurgedAt: freezed == evidencePurgedAt ? _self.evidencePurgedAt : evidencePurgedAt // ignore: cast_nullable_to_non_nullable
as String?,createdBy: freezed == createdBy ? _self.createdBy : createdBy // ignore: cast_nullable_to_non_nullable
as SubjectCreatedBy?,awaitingApproval: null == awaitingApproval ? _self.awaitingApproval : awaitingApproval // ignore: cast_nullable_to_non_nullable
as bool,mine: null == mine ? _self.mine : mine // ignore: cast_nullable_to_non_nullable
as bool,
  ));
}

/// Create a copy of Subject
/// with the given fields replaced by the non-null parameter values.
@override
@pragma('vm:prefer-inline')
$SubjectCreatedByCopyWith<$Res>? get createdBy {
    if (_self.createdBy == null) {
    return null;
  }

  return $SubjectCreatedByCopyWith<$Res>(_self.createdBy!, (value) {
    return _then(_self.copyWith(createdBy: value));
  });
}
}


/// @nodoc
mixin _$Section {

 String get id; String get subjectId;/// Present when the section belongs to an archived subject.
 String? get subjectArchivedAt; String get section; String? get course; String get room;/// Catalog room link for the default room; `room` stays the snapshot.
 String? get roomId; List<ScheduleDay> get schedule; String get semester; String get teacherId; String get teacherName;/// Administrative inspector only: who teaches this section, with contact
/// details. Teachers and students never receive another account's email.
 String? get teacherEmail; String? get teacherDepartment; String? get enrollmentCode; String? get enrollmentCodeExpiry; int get studentCount; String get createdAt; String get updatedAt;
/// Create a copy of Section
/// with the given fields replaced by the non-null parameter values.
@JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
$SectionCopyWith<Section> get copyWith => _$SectionCopyWithImpl<Section>(this as Section, _$identity);

  /// Serializes this Section to a JSON map.
  Map<String, dynamic> toJson();


@override
bool operator ==(Object other) {
  return identical(this, other) || (other.runtimeType == runtimeType&&other is Section&&(identical(other.id, id) || other.id == id)&&(identical(other.subjectId, subjectId) || other.subjectId == subjectId)&&(identical(other.subjectArchivedAt, subjectArchivedAt) || other.subjectArchivedAt == subjectArchivedAt)&&(identical(other.section, section) || other.section == section)&&(identical(other.course, course) || other.course == course)&&(identical(other.room, room) || other.room == room)&&(identical(other.roomId, roomId) || other.roomId == roomId)&&const DeepCollectionEquality().equals(other.schedule, schedule)&&(identical(other.semester, semester) || other.semester == semester)&&(identical(other.teacherId, teacherId) || other.teacherId == teacherId)&&(identical(other.teacherName, teacherName) || other.teacherName == teacherName)&&(identical(other.teacherEmail, teacherEmail) || other.teacherEmail == teacherEmail)&&(identical(other.teacherDepartment, teacherDepartment) || other.teacherDepartment == teacherDepartment)&&(identical(other.enrollmentCode, enrollmentCode) || other.enrollmentCode == enrollmentCode)&&(identical(other.enrollmentCodeExpiry, enrollmentCodeExpiry) || other.enrollmentCodeExpiry == enrollmentCodeExpiry)&&(identical(other.studentCount, studentCount) || other.studentCount == studentCount)&&(identical(other.createdAt, createdAt) || other.createdAt == createdAt)&&(identical(other.updatedAt, updatedAt) || other.updatedAt == updatedAt));
}

@JsonKey(includeFromJson: false, includeToJson: false)
@override
int get hashCode => Object.hash(runtimeType,id,subjectId,subjectArchivedAt,section,course,room,roomId,const DeepCollectionEquality().hash(schedule),semester,teacherId,teacherName,teacherEmail,teacherDepartment,enrollmentCode,enrollmentCodeExpiry,studentCount,createdAt,updatedAt);

@override
String toString() {
  return 'Section(id: $id, subjectId: $subjectId, subjectArchivedAt: $subjectArchivedAt, section: $section, course: $course, room: $room, roomId: $roomId, schedule: $schedule, semester: $semester, teacherId: $teacherId, teacherName: $teacherName, teacherEmail: $teacherEmail, teacherDepartment: $teacherDepartment, enrollmentCode: $enrollmentCode, enrollmentCodeExpiry: $enrollmentCodeExpiry, studentCount: $studentCount, createdAt: $createdAt, updatedAt: $updatedAt)';
}


}

/// @nodoc
abstract mixin class $SectionCopyWith<$Res>  {
  factory $SectionCopyWith(Section value, $Res Function(Section) _then) = _$SectionCopyWithImpl;
@useResult
$Res call({
 String id, String subjectId, String? subjectArchivedAt, String section, String? course, String room, String? roomId, List<ScheduleDay> schedule, String semester, String teacherId, String teacherName, String? teacherEmail, String? teacherDepartment, String? enrollmentCode, String? enrollmentCodeExpiry, int studentCount, String createdAt, String updatedAt
});




}
/// @nodoc
class _$SectionCopyWithImpl<$Res>
    implements $SectionCopyWith<$Res> {
  _$SectionCopyWithImpl(this._self, this._then);

  final Section _self;
  final $Res Function(Section) _then;

/// Create a copy of Section
/// with the given fields replaced by the non-null parameter values.
@pragma('vm:prefer-inline') @override $Res call({Object? id = null,Object? subjectId = null,Object? subjectArchivedAt = freezed,Object? section = null,Object? course = freezed,Object? room = null,Object? roomId = freezed,Object? schedule = null,Object? semester = null,Object? teacherId = null,Object? teacherName = null,Object? teacherEmail = freezed,Object? teacherDepartment = freezed,Object? enrollmentCode = freezed,Object? enrollmentCodeExpiry = freezed,Object? studentCount = null,Object? createdAt = null,Object? updatedAt = null,}) {
  return _then(Section(
id: null == id ? _self.id : id // ignore: cast_nullable_to_non_nullable
as String,subjectId: null == subjectId ? _self.subjectId : subjectId // ignore: cast_nullable_to_non_nullable
as String,subjectArchivedAt: freezed == subjectArchivedAt ? _self.subjectArchivedAt : subjectArchivedAt // ignore: cast_nullable_to_non_nullable
as String?,section: null == section ? _self.section : section // ignore: cast_nullable_to_non_nullable
as String,course: freezed == course ? _self.course : course // ignore: cast_nullable_to_non_nullable
as String?,room: null == room ? _self.room : room // ignore: cast_nullable_to_non_nullable
as String,roomId: freezed == roomId ? _self.roomId : roomId // ignore: cast_nullable_to_non_nullable
as String?,schedule: null == schedule ? _self.schedule : schedule // ignore: cast_nullable_to_non_nullable
as List<ScheduleDay>,semester: null == semester ? _self.semester : semester // ignore: cast_nullable_to_non_nullable
as String,teacherId: null == teacherId ? _self.teacherId : teacherId // ignore: cast_nullable_to_non_nullable
as String,teacherName: null == teacherName ? _self.teacherName : teacherName // ignore: cast_nullable_to_non_nullable
as String,teacherEmail: freezed == teacherEmail ? _self.teacherEmail : teacherEmail // ignore: cast_nullable_to_non_nullable
as String?,teacherDepartment: freezed == teacherDepartment ? _self.teacherDepartment : teacherDepartment // ignore: cast_nullable_to_non_nullable
as String?,enrollmentCode: freezed == enrollmentCode ? _self.enrollmentCode : enrollmentCode // ignore: cast_nullable_to_non_nullable
as String?,enrollmentCodeExpiry: freezed == enrollmentCodeExpiry ? _self.enrollmentCodeExpiry : enrollmentCodeExpiry // ignore: cast_nullable_to_non_nullable
as String?,studentCount: null == studentCount ? _self.studentCount : studentCount // ignore: cast_nullable_to_non_nullable
as int,createdAt: null == createdAt ? _self.createdAt : createdAt // ignore: cast_nullable_to_non_nullable
as String,updatedAt: null == updatedAt ? _self.updatedAt : updatedAt // ignore: cast_nullable_to_non_nullable
as String,
  ));
}

}


/// Adds pattern-matching-related methods to [Section].
extension SectionPatterns on Section {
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

@optionalTypeArgs TResult maybeMap<TResult extends Object?>(TResult Function( _Section value)?  $default,{required TResult orElse(),}){
final _that = this;
switch (_that) {
case _Section() when $default != null:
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

@optionalTypeArgs TResult map<TResult extends Object?>(TResult Function( _Section value)  $default,){
final _that = this;
switch (_that) {
case _Section():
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

@optionalTypeArgs TResult? mapOrNull<TResult extends Object?>(TResult? Function( _Section value)?  $default,){
final _that = this;
switch (_that) {
case _Section() when $default != null:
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

@optionalTypeArgs TResult maybeWhen<TResult extends Object?>(TResult Function( String id,  String subjectId,  String? subjectArchivedAt,  String section,  String? course,  String room,  String? roomId,  List<ScheduleDay> schedule,  String semester,  String teacherId,  String teacherName,  String? teacherEmail,  String? teacherDepartment,  String? enrollmentCode,  String? enrollmentCodeExpiry,  int studentCount,  String createdAt,  String updatedAt)?  $default,{required TResult orElse(),}) {final _that = this;
switch (_that) {
case _Section() when $default != null:
return $default(_that.id,_that.subjectId,_that.subjectArchivedAt,_that.section,_that.course,_that.room,_that.roomId,_that.schedule,_that.semester,_that.teacherId,_that.teacherName,_that.teacherEmail,_that.teacherDepartment,_that.enrollmentCode,_that.enrollmentCodeExpiry,_that.studentCount,_that.createdAt,_that.updatedAt);case _:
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

@optionalTypeArgs TResult when<TResult extends Object?>(TResult Function( String id,  String subjectId,  String? subjectArchivedAt,  String section,  String? course,  String room,  String? roomId,  List<ScheduleDay> schedule,  String semester,  String teacherId,  String teacherName,  String? teacherEmail,  String? teacherDepartment,  String? enrollmentCode,  String? enrollmentCodeExpiry,  int studentCount,  String createdAt,  String updatedAt)  $default,) {final _that = this;
switch (_that) {
case _Section():
return $default(_that.id,_that.subjectId,_that.subjectArchivedAt,_that.section,_that.course,_that.room,_that.roomId,_that.schedule,_that.semester,_that.teacherId,_that.teacherName,_that.teacherEmail,_that.teacherDepartment,_that.enrollmentCode,_that.enrollmentCodeExpiry,_that.studentCount,_that.createdAt,_that.updatedAt);case _:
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

@optionalTypeArgs TResult? whenOrNull<TResult extends Object?>(TResult? Function( String id,  String subjectId,  String? subjectArchivedAt,  String section,  String? course,  String room,  String? roomId,  List<ScheduleDay> schedule,  String semester,  String teacherId,  String teacherName,  String? teacherEmail,  String? teacherDepartment,  String? enrollmentCode,  String? enrollmentCodeExpiry,  int studentCount,  String createdAt,  String updatedAt)?  $default,) {final _that = this;
switch (_that) {
case _Section() when $default != null:
return $default(_that.id,_that.subjectId,_that.subjectArchivedAt,_that.section,_that.course,_that.room,_that.roomId,_that.schedule,_that.semester,_that.teacherId,_that.teacherName,_that.teacherEmail,_that.teacherDepartment,_that.enrollmentCode,_that.enrollmentCodeExpiry,_that.studentCount,_that.createdAt,_that.updatedAt);case _:
  return null;

}
}

}

/// @nodoc

@JsonSerializable(fieldRename: FieldRename.none, explicitToJson: true, converters: [DayOfWeekConverter()])
class _Section implements Section {
  const _Section({required this.id, required this.subjectId, this.subjectArchivedAt, required this.section, this.course, this.room = '', this.roomId,  List<ScheduleDay> schedule = const <ScheduleDay>[], this.semester = '', required this.teacherId, this.teacherName = '', this.teacherEmail, this.teacherDepartment, this.enrollmentCode, this.enrollmentCodeExpiry, this.studentCount = 0, this.createdAt = '', this.updatedAt = ''}): _schedule = schedule;
  factory _Section.fromJson(Map<String, dynamic> json) => _$SectionFromJson(json);

@override final  String id;
@override final  String subjectId;
/// Present when the section belongs to an archived subject.
@override final  String? subjectArchivedAt;
@override final  String section;
@override final  String? course;
@override@JsonKey() final  String room;
/// Catalog room link for the default room; `room` stays the snapshot.
@override final  String? roomId;
 final  List<ScheduleDay> _schedule;
@override@JsonKey() List<ScheduleDay> get schedule {
  if (_schedule is EqualUnmodifiableListView) return _schedule;
  // ignore: implicit_dynamic_type
  return EqualUnmodifiableListView(_schedule);
}

@override@JsonKey() final  String semester;
@override final  String teacherId;
@override@JsonKey() final  String teacherName;
/// Administrative inspector only: who teaches this section, with contact
/// details. Teachers and students never receive another account's email.
@override final  String? teacherEmail;
@override final  String? teacherDepartment;
@override final  String? enrollmentCode;
@override final  String? enrollmentCodeExpiry;
@override@JsonKey() final  int studentCount;
@override@JsonKey() final  String createdAt;
@override@JsonKey() final  String updatedAt;

/// Create a copy of Section
/// with the given fields replaced by the non-null parameter values.
@override @JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
_$SectionCopyWith<_Section> get copyWith => __$SectionCopyWithImpl<_Section>(this, _$identity);

@override
Map<String, dynamic> toJson() {
  return _$SectionToJson(this, );
}

@override
bool operator ==(Object other) {
  return identical(this, other) || (other.runtimeType == runtimeType&&other is _Section&&(identical(other.id, id) || other.id == id)&&(identical(other.subjectId, subjectId) || other.subjectId == subjectId)&&(identical(other.subjectArchivedAt, subjectArchivedAt) || other.subjectArchivedAt == subjectArchivedAt)&&(identical(other.section, section) || other.section == section)&&(identical(other.course, course) || other.course == course)&&(identical(other.room, room) || other.room == room)&&(identical(other.roomId, roomId) || other.roomId == roomId)&&const DeepCollectionEquality().equals(other._schedule, _schedule)&&(identical(other.semester, semester) || other.semester == semester)&&(identical(other.teacherId, teacherId) || other.teacherId == teacherId)&&(identical(other.teacherName, teacherName) || other.teacherName == teacherName)&&(identical(other.teacherEmail, teacherEmail) || other.teacherEmail == teacherEmail)&&(identical(other.teacherDepartment, teacherDepartment) || other.teacherDepartment == teacherDepartment)&&(identical(other.enrollmentCode, enrollmentCode) || other.enrollmentCode == enrollmentCode)&&(identical(other.enrollmentCodeExpiry, enrollmentCodeExpiry) || other.enrollmentCodeExpiry == enrollmentCodeExpiry)&&(identical(other.studentCount, studentCount) || other.studentCount == studentCount)&&(identical(other.createdAt, createdAt) || other.createdAt == createdAt)&&(identical(other.updatedAt, updatedAt) || other.updatedAt == updatedAt));
}

@JsonKey(includeFromJson: false, includeToJson: false)
@override
int get hashCode => Object.hash(runtimeType,id,subjectId,subjectArchivedAt,section,course,room,roomId,const DeepCollectionEquality().hash(_schedule),semester,teacherId,teacherName,teacherEmail,teacherDepartment,enrollmentCode,enrollmentCodeExpiry,studentCount,createdAt,updatedAt);

@override
String toString() {
  return 'Section(id: $id, subjectId: $subjectId, subjectArchivedAt: $subjectArchivedAt, section: $section, course: $course, room: $room, roomId: $roomId, schedule: $schedule, semester: $semester, teacherId: $teacherId, teacherName: $teacherName, teacherEmail: $teacherEmail, teacherDepartment: $teacherDepartment, enrollmentCode: $enrollmentCode, enrollmentCodeExpiry: $enrollmentCodeExpiry, studentCount: $studentCount, createdAt: $createdAt, updatedAt: $updatedAt)';
}


}

/// @nodoc
abstract mixin class _$SectionCopyWith<$Res> implements $SectionCopyWith<$Res> {
  factory _$SectionCopyWith(_Section value, $Res Function(_Section) _then) = __$SectionCopyWithImpl;
@override @useResult
$Res call({
 String id, String subjectId, String? subjectArchivedAt, String section, String? course, String room, String? roomId, List<ScheduleDay> schedule, String semester, String teacherId, String teacherName, String? teacherEmail, String? teacherDepartment, String? enrollmentCode, String? enrollmentCodeExpiry, int studentCount, String createdAt, String updatedAt
});




}
/// @nodoc
class __$SectionCopyWithImpl<$Res>
    implements _$SectionCopyWith<$Res> {
  __$SectionCopyWithImpl(this._self, this._then);

  final _Section _self;
  final $Res Function(_Section) _then;

/// Create a copy of Section
/// with the given fields replaced by the non-null parameter values.
@override @pragma('vm:prefer-inline') $Res call({Object? id = null,Object? subjectId = null,Object? subjectArchivedAt = freezed,Object? section = null,Object? course = freezed,Object? room = null,Object? roomId = freezed,Object? schedule = null,Object? semester = null,Object? teacherId = null,Object? teacherName = null,Object? teacherEmail = freezed,Object? teacherDepartment = freezed,Object? enrollmentCode = freezed,Object? enrollmentCodeExpiry = freezed,Object? studentCount = null,Object? createdAt = null,Object? updatedAt = null,}) {
  return _then(_Section(
id: null == id ? _self.id : id // ignore: cast_nullable_to_non_nullable
as String,subjectId: null == subjectId ? _self.subjectId : subjectId // ignore: cast_nullable_to_non_nullable
as String,subjectArchivedAt: freezed == subjectArchivedAt ? _self.subjectArchivedAt : subjectArchivedAt // ignore: cast_nullable_to_non_nullable
as String?,section: null == section ? _self.section : section // ignore: cast_nullable_to_non_nullable
as String,course: freezed == course ? _self.course : course // ignore: cast_nullable_to_non_nullable
as String?,room: null == room ? _self.room : room // ignore: cast_nullable_to_non_nullable
as String,roomId: freezed == roomId ? _self.roomId : roomId // ignore: cast_nullable_to_non_nullable
as String?,schedule: null == schedule ? _self._schedule : schedule // ignore: cast_nullable_to_non_nullable
as List<ScheduleDay>,semester: null == semester ? _self.semester : semester // ignore: cast_nullable_to_non_nullable
as String,teacherId: null == teacherId ? _self.teacherId : teacherId // ignore: cast_nullable_to_non_nullable
as String,teacherName: null == teacherName ? _self.teacherName : teacherName // ignore: cast_nullable_to_non_nullable
as String,teacherEmail: freezed == teacherEmail ? _self.teacherEmail : teacherEmail // ignore: cast_nullable_to_non_nullable
as String?,teacherDepartment: freezed == teacherDepartment ? _self.teacherDepartment : teacherDepartment // ignore: cast_nullable_to_non_nullable
as String?,enrollmentCode: freezed == enrollmentCode ? _self.enrollmentCode : enrollmentCode // ignore: cast_nullable_to_non_nullable
as String?,enrollmentCodeExpiry: freezed == enrollmentCodeExpiry ? _self.enrollmentCodeExpiry : enrollmentCodeExpiry // ignore: cast_nullable_to_non_nullable
as String?,studentCount: null == studentCount ? _self.studentCount : studentCount // ignore: cast_nullable_to_non_nullable
as int,createdAt: null == createdAt ? _self.createdAt : createdAt // ignore: cast_nullable_to_non_nullable
as String,updatedAt: null == updatedAt ? _self.updatedAt : updatedAt // ignore: cast_nullable_to_non_nullable
as String,
  ));
}


}


/// @nodoc
mixin _$Enrollment {

 String get id; String get studentId; String get sectionId; String get enrolledAt;
/// Create a copy of Enrollment
/// with the given fields replaced by the non-null parameter values.
@JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
$EnrollmentCopyWith<Enrollment> get copyWith => _$EnrollmentCopyWithImpl<Enrollment>(this as Enrollment, _$identity);

  /// Serializes this Enrollment to a JSON map.
  Map<String, dynamic> toJson();


@override
bool operator ==(Object other) {
  return identical(this, other) || (other.runtimeType == runtimeType&&other is Enrollment&&(identical(other.id, id) || other.id == id)&&(identical(other.studentId, studentId) || other.studentId == studentId)&&(identical(other.sectionId, sectionId) || other.sectionId == sectionId)&&(identical(other.enrolledAt, enrolledAt) || other.enrolledAt == enrolledAt));
}

@JsonKey(includeFromJson: false, includeToJson: false)
@override
int get hashCode => Object.hash(runtimeType,id,studentId,sectionId,enrolledAt);

@override
String toString() {
  return 'Enrollment(id: $id, studentId: $studentId, sectionId: $sectionId, enrolledAt: $enrolledAt)';
}


}

/// @nodoc
abstract mixin class $EnrollmentCopyWith<$Res>  {
  factory $EnrollmentCopyWith(Enrollment value, $Res Function(Enrollment) _then) = _$EnrollmentCopyWithImpl;
@useResult
$Res call({
 String id, String studentId, String sectionId, String enrolledAt
});




}
/// @nodoc
class _$EnrollmentCopyWithImpl<$Res>
    implements $EnrollmentCopyWith<$Res> {
  _$EnrollmentCopyWithImpl(this._self, this._then);

  final Enrollment _self;
  final $Res Function(Enrollment) _then;

/// Create a copy of Enrollment
/// with the given fields replaced by the non-null parameter values.
@pragma('vm:prefer-inline') @override $Res call({Object? id = null,Object? studentId = null,Object? sectionId = null,Object? enrolledAt = null,}) {
  return _then(Enrollment(
id: null == id ? _self.id : id // ignore: cast_nullable_to_non_nullable
as String,studentId: null == studentId ? _self.studentId : studentId // ignore: cast_nullable_to_non_nullable
as String,sectionId: null == sectionId ? _self.sectionId : sectionId // ignore: cast_nullable_to_non_nullable
as String,enrolledAt: null == enrolledAt ? _self.enrolledAt : enrolledAt // ignore: cast_nullable_to_non_nullable
as String,
  ));
}

}


/// Adds pattern-matching-related methods to [Enrollment].
extension EnrollmentPatterns on Enrollment {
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

@optionalTypeArgs TResult maybeMap<TResult extends Object?>(TResult Function( _Enrollment value)?  $default,{required TResult orElse(),}){
final _that = this;
switch (_that) {
case _Enrollment() when $default != null:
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

@optionalTypeArgs TResult map<TResult extends Object?>(TResult Function( _Enrollment value)  $default,){
final _that = this;
switch (_that) {
case _Enrollment():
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

@optionalTypeArgs TResult? mapOrNull<TResult extends Object?>(TResult? Function( _Enrollment value)?  $default,){
final _that = this;
switch (_that) {
case _Enrollment() when $default != null:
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

@optionalTypeArgs TResult maybeWhen<TResult extends Object?>(TResult Function( String id,  String studentId,  String sectionId,  String enrolledAt)?  $default,{required TResult orElse(),}) {final _that = this;
switch (_that) {
case _Enrollment() when $default != null:
return $default(_that.id,_that.studentId,_that.sectionId,_that.enrolledAt);case _:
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

@optionalTypeArgs TResult when<TResult extends Object?>(TResult Function( String id,  String studentId,  String sectionId,  String enrolledAt)  $default,) {final _that = this;
switch (_that) {
case _Enrollment():
return $default(_that.id,_that.studentId,_that.sectionId,_that.enrolledAt);case _:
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

@optionalTypeArgs TResult? whenOrNull<TResult extends Object?>(TResult? Function( String id,  String studentId,  String sectionId,  String enrolledAt)?  $default,) {final _that = this;
switch (_that) {
case _Enrollment() when $default != null:
return $default(_that.id,_that.studentId,_that.sectionId,_that.enrolledAt);case _:
  return null;

}
}

}

/// @nodoc

@JsonSerializable(fieldRename: FieldRename.none, explicitToJson: true)
class _Enrollment implements Enrollment {
  const _Enrollment({required this.id, required this.studentId, required this.sectionId, this.enrolledAt = ''});
  factory _Enrollment.fromJson(Map<String, dynamic> json) => _$EnrollmentFromJson(json);

@override final  String id;
@override final  String studentId;
@override final  String sectionId;
@override@JsonKey() final  String enrolledAt;

/// Create a copy of Enrollment
/// with the given fields replaced by the non-null parameter values.
@override @JsonKey(includeFromJson: false, includeToJson: false)
@pragma('vm:prefer-inline')
_$EnrollmentCopyWith<_Enrollment> get copyWith => __$EnrollmentCopyWithImpl<_Enrollment>(this, _$identity);

@override
Map<String, dynamic> toJson() {
  return _$EnrollmentToJson(this, );
}

@override
bool operator ==(Object other) {
  return identical(this, other) || (other.runtimeType == runtimeType&&other is _Enrollment&&(identical(other.id, id) || other.id == id)&&(identical(other.studentId, studentId) || other.studentId == studentId)&&(identical(other.sectionId, sectionId) || other.sectionId == sectionId)&&(identical(other.enrolledAt, enrolledAt) || other.enrolledAt == enrolledAt));
}

@JsonKey(includeFromJson: false, includeToJson: false)
@override
int get hashCode => Object.hash(runtimeType,id,studentId,sectionId,enrolledAt);

@override
String toString() {
  return 'Enrollment(id: $id, studentId: $studentId, sectionId: $sectionId, enrolledAt: $enrolledAt)';
}


}

/// @nodoc
abstract mixin class _$EnrollmentCopyWith<$Res> implements $EnrollmentCopyWith<$Res> {
  factory _$EnrollmentCopyWith(_Enrollment value, $Res Function(_Enrollment) _then) = __$EnrollmentCopyWithImpl;
@override @useResult
$Res call({
 String id, String studentId, String sectionId, String enrolledAt
});




}
/// @nodoc
class __$EnrollmentCopyWithImpl<$Res>
    implements _$EnrollmentCopyWith<$Res> {
  __$EnrollmentCopyWithImpl(this._self, this._then);

  final _Enrollment _self;
  final $Res Function(_Enrollment) _then;

/// Create a copy of Enrollment
/// with the given fields replaced by the non-null parameter values.
@override @pragma('vm:prefer-inline') $Res call({Object? id = null,Object? studentId = null,Object? sectionId = null,Object? enrolledAt = null,}) {
  return _then(_Enrollment(
id: null == id ? _self.id : id // ignore: cast_nullable_to_non_nullable
as String,studentId: null == studentId ? _self.studentId : studentId // ignore: cast_nullable_to_non_nullable
as String,sectionId: null == sectionId ? _self.sectionId : sectionId // ignore: cast_nullable_to_non_nullable
as String,enrolledAt: null == enrolledAt ? _self.enrolledAt : enrolledAt // ignore: cast_nullable_to_non_nullable
as String,
  ));
}


}

// dart format on
