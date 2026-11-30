import 'package:freezed_annotation/freezed_annotation.dart';

import 'support/wire_enum.dart';

part 'subject.freezed.dart';
part 'subject.g.dart';

/// Mirrors `shared/src/types/subject.ts`.
enum DayOfWeek {
  mon('Mon'),
  tue('Tue'),
  wed('Wed'),
  thu('Thu'),
  fri('Fri'),
  sat('Sat'),
  sun('Sun');

  const DayOfWeek(this.wire);

  final String wire;

  static final Map<String, DayOfWeek> byWire = wireLookup(
    values,
    (v) => v.wire,
  );

  static DayOfWeek fromWire(String value) =>
      decodeWireEnum('DayOfWeek', value, byWire);

  static DayOfWeek? tryParse(String value) => byWire[value];
}

class DayOfWeekConverter extends JsonConverter<DayOfWeek, String> {
  const DayOfWeekConverter();

  @override
  DayOfWeek fromJson(String json) => DayOfWeek.fromWire(json);

  @override
  String toJson(DayOfWeek object) => object.wire;
}

@freezed
abstract class ScheduleDay with _$ScheduleDay {
  @JsonSerializable(
    fieldRename: FieldRename.none,
    explicitToJson: true,
    converters: [DayOfWeekConverter()],
  )
  const factory ScheduleDay({
    required DayOfWeek day,
    required String startTime,
    required String endTime,
    String? room,

    /// Catalog room link (per-meeting override); `room` stays the snapshot.
    String? roomId,
  }) = _ScheduleDay;

  factory ScheduleDay.fromJson(Map<String, dynamic> json) =>
      _$ScheduleDayFromJson(json);
}

Object? _readAwaitingApproval(Map<dynamic, dynamic> json, String key) =>
    json.containsKey('approvedAt') ? json['approvedAt'] == null : json[key];

/// Audit creator of a subject row (`shared/src/types/subject.ts` W4 payload).
///
/// Only super-admin subject lists carry `createdBy`; teachers and students
/// never receive the key, so the field stays optional and null-safe.
@freezed
abstract class SubjectCreatedBy with _$SubjectCreatedBy {
  @JsonSerializable(fieldRename: FieldRename.none, explicitToJson: true)
  const factory SubjectCreatedBy({
    required String id,
    @Default('') String fullName,
  }) = _SubjectCreatedBy;

  factory SubjectCreatedBy.fromJson(Map<String, dynamic> json) =>
      _$SubjectCreatedByFromJson(json);
}

@freezed
abstract class Subject with _$Subject {
  @JsonSerializable(fieldRename: FieldRename.none, explicitToJson: true)
  const factory Subject({
    required String id,
    required String name,
    required String code,
    String? description,
    @Default('') String createdAt,
    @Default('') String updatedAt,

    /// Set while the subject is archived (hidden at the end of a semester).
    String? archivedAt,

    /// When an archived subject's evidence was erased.
    String? evidencePurgedAt,

    /// Present on super-admin rows: the account that created the subject.
    SubjectCreatedBy? createdBy,

    /// A professor's subject that the administrator has not approved yet; only
    /// its creator can use it until then.
    // The server sends `approvedAt: null` for these. An older server sends no
    // such key at all, which must not read as "waiting".
    @JsonKey(readValue: _readAwaitingApproval)
    @Default(false)
    bool awaitingApproval,

    /// Catalog replies only: the professor added it or already teaches it.
    @Default(false) bool mine,
  }) = _Subject;

  factory Subject.fromJson(Map<String, dynamic> json) =>
      _$SubjectFromJson(json);
}

/// A section is the class instance of a [Subject] (course + section + roster).
@freezed
abstract class Section with _$Section {
  @JsonSerializable(
    fieldRename: FieldRename.none,
    explicitToJson: true,
    converters: [DayOfWeekConverter()],
  )
  const factory Section({
    required String id,
    required String subjectId,

    /// Present when the section belongs to an archived subject.
    String? subjectArchivedAt,
    required String section,
    String? course,
    @Default('') String room,

    /// Catalog room link for the default room; `room` stays the snapshot.
    String? roomId,
    @Default(<ScheduleDay>[]) List<ScheduleDay> schedule,
    @Default('') String semester,
    required String teacherId,
    @Default('') String teacherName,

    /// Administrative inspector only: who teaches this section, with contact
    /// details. Teachers and students never receive another account's email.
    String? teacherEmail,
    String? teacherDepartment,
    String? enrollmentCode,
    String? enrollmentCodeExpiry,
    @Default(0) int studentCount,
    @Default('') String createdAt,
    @Default('') String updatedAt,
  }) = _Section;

  factory Section.fromJson(Map<String, dynamic> json) =>
      _$SectionFromJson(json);
}

@freezed
abstract class Enrollment with _$Enrollment {
  @JsonSerializable(fieldRename: FieldRename.none, explicitToJson: true)
  const factory Enrollment({
    required String id,
    required String studentId,
    required String sectionId,
    @Default('') String enrolledAt,
  }) = _Enrollment;

  factory Enrollment.fromJson(Map<String, dynamic> json) =>
      _$EnrollmentFromJson(json);
}
