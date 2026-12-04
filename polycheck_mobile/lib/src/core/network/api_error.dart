import 'dart:convert';

import 'package:dio/dio.dart';

import '../models/device_integrity.dart';
import '../models/room.dart';

/// Typed failure returned by every API class.
///
/// Mirrors the Android `ApiRequestError` fields plus the complete
/// `AllExceptionsFilter` surface (device-integrity, maintenance, and teacher
/// activation geofence payloads). No API method swallows an error: transport
/// failures become `ApiRequestError` with status `0`, so callers branch on the
/// same classifiers the RN clients use.
class ApiRequestError implements Exception {
  const ApiRequestError({
    required this.message,
    required this.status,
    this.code,
    this.remainingMinutes,
    this.remainingSeconds,
    this.activeDeviceKind,
    this.activeSessionLastActiveAt,
    this.estimatedEnd,
    this.distanceMeters,
    this.allowedDistanceMeters,
    this.canRequestOverride,
    this.conflicts,
    this.mfaToken,
    this.mfaMethods,
    this.emailHint,
    this.method,
    this.path,
    this.cause,
  });

  factory ApiRequestError.fromDio(DioException error) {
    final response = error.response;
    final status = response?.statusCode ?? 0;
    var data = response?.data;
    // A failed download is requested as bytes; the server still answers in JSON.
    if (data is List<int>) data = utf8.decode(data, allowMalformed: true);
    Map<String, dynamic>? body;
    if (data is Map<String, dynamic>) {
      body = data;
    } else if (data is Map) {
      body = data.cast<String, dynamic>();
    } else if (data is String && data.trim().isNotEmpty) {
      try {
        final decoded = jsonDecode(data);
        if (decoded is Map) body = decoded.cast<String, dynamic>();
      } on FormatException {
        body = <String, dynamic>{'message': data};
      }
    }

    final rawMessage = body?['message'];
    final message = switch (rawMessage) {
      List<Object?> list => list.map((part) => '$part').join('. '),
      String value when value.isNotEmpty => value,
      _ => _transportMessage(error, status),
    };

    return ApiRequestError(
      message: message,
      status: status,
      code: body?['code'] is String ? body!['code'] as String : null,
      remainingMinutes: _asInt(body?['remainingMinutes']),
      remainingSeconds: _asInt(body?['remainingSeconds']),
      activeDeviceKind: _asDeviceKind(body?['activeDeviceKind']),
      activeSessionLastActiveAt: body?['activeSessionLastActiveAt'] is String
          ? body!['activeSessionLastActiveAt'] as String
          : null,
      estimatedEnd: body?['estimatedEnd'] is String
          ? body!['estimatedEnd'] as String
          : null,
      distanceMeters: _asDouble(body?['distanceMeters']),
      allowedDistanceMeters: _asDouble(body?['allowedDistanceMeters']),
      canRequestOverride: body?['canRequestOverride'] is bool
          ? body!['canRequestOverride'] as bool
          : null,
      conflicts: _asConflicts(body?['conflicts']),
      mfaToken: body?['mfaToken'] is String
          ? body!['mfaToken'] as String
          : null,
      mfaMethods: body?['mfaMethods'] is List
          ? (body!['mfaMethods'] as List).whereType<String>().toList()
          : null,
      emailHint: body?['emailHint'] is String
          ? body!['emailHint'] as String
          : null,
      method: error.requestOptions.method,
      path: error.requestOptions.path,
      cause: error,
    );
  }

  final String message;
  final int status;
  final String? code;
  final int? remainingMinutes;
  final int? remainingSeconds;
  final ActiveDeviceKind? activeDeviceKind;
  final String? activeSessionLastActiveAt;
  final String? estimatedEnd;
  final double? distanceMeters;
  final double? allowedDistanceMeters;
  final bool? canRequestOverride;

  /// Parsed `409 room_conflict` body (W5/W6); absent on every other error.
  /// Each entry is one occupied occurrence the teacher is about to overlap.
  final List<RoomOverlapConflict>? conflicts;

  /// Two-step sign-in (401 `mfa_required`): handle for asking an email code,
  /// the methods offered (`totp`, `backup_code`, `email`) and the masked
  /// address an email code would go to.
  final String? mfaToken;
  final List<String>? mfaMethods;
  final String? emailHint;
  final String? method;
  final String? path;
  final Object? cause;

  /// Transport failure or server-side failure; both activate the offline
  /// fallbacks in the RN clients (`status >= 500` counts as unavailable).
  bool get isNetworkFailure => status == 0 || status >= 500;

  bool get isUnauthorized => status == 401;

  bool get isMaintenance => status == 503 && code == 'system_maintenance';

  bool get isActiveSessionElsewhere =>
      status == 403 && code == 'active_session_elsewhere';

  bool get isDeviceCooldown =>
      status == 403 && code == 'device_cooldown_active';

  bool get isPasswordChangeRequired =>
      status == 403 && code == 'password_change_required';

  /// Password accepted; the account needs a code before a session is made.
  bool get isMfaRequired => status == 401 && code == 'mfa_required';

  /// The account must set up two-step sign-in before anything else.
  bool get isMfaSetupRequired => status == 403 && code == 'mfa_setup_required';

  bool get isTeacherLocationRejected =>
      status == 409 && code == 'teacher_location_outside_geofence';

  /// The server refused the write because the room is already booked (D-B);
  /// [conflicts] carries the occupying classes for the confirm dialog.
  bool get isRoomConflict => status == 409 && code == 'room_conflict';

  /// Cooldown countdown from the server-supplied seconds (preferred) or
  /// minutes. Returns null when the payload carried neither.
  Duration? get remainingCooldown {
    final seconds = remainingSeconds;
    if (seconds != null) return Duration(seconds: seconds);
    final minutes = remainingMinutes;
    if (minutes != null) return Duration(minutes: minutes);
    return null;
  }

  /// Device-integrity payload in the shared contract shape (null for other
  /// errors or an unrecognised device kind).
  DeviceIntegrityErrorPayload? get deviceIntegrityPayload {
    final deviceCode = switch (code) {
      'device_cooldown_active' => DeviceIntegrityErrorCode.deviceCooldownActive,
      'active_session_elsewhere' =>
        DeviceIntegrityErrorCode.activeSessionElsewhere,
      _ => null,
    };
    if (deviceCode == null) return null;
    return DeviceIntegrityErrorPayload(
      code: deviceCode,
      message: message,
      remainingMinutes: remainingMinutes,
      remainingSeconds: remainingSeconds,
      activeDeviceKind: activeDeviceKind,
      activeSessionLastActiveAt: activeSessionLastActiveAt,
    );
  }

  @override
  String toString() => 'ApiRequestError($status$code): $message';

  static String _transportMessage(DioException error, int status) {
    if (status > 0) return error.response?.statusMessage ?? 'Request failed';
    return switch (error.type) {
      DioExceptionType.connectionTimeout ||
      DioExceptionType.sendTimeout ||
      DioExceptionType.receiveTimeout => 'The server took too long to respond.',
      DioExceptionType.connectionError =>
        'Cannot reach the PolyCheck server. Check your connection.',
      DioExceptionType.cancel => 'The request was cancelled.',
      _ => 'Request failed',
    };
  }

  static int? _asInt(Object? value) {
    if (value is int) return value;
    if (value is num) return value.toInt();
    return null;
  }

  static double? _asDouble(Object? value) {
    if (value is num) return value.toDouble();
    return null;
  }

  static ActiveDeviceKind? _asDeviceKind(Object? value) {
    if (value is! String) return null;
    return ActiveDeviceKind.tryParse(value);
  }

  /// Tolerant parse of the `conflicts` array: a malformed entry is skipped
  /// rather than failing the whole error, because the dialog only needs the
  /// well-formed rows to describe the overlap.
  static List<RoomOverlapConflict>? _asConflicts(Object? value) {
    if (value is! List) return null;
    final parsed = <RoomOverlapConflict>[
      for (final entry in value)
        if (entry is Map)
          RoomOverlapConflict.fromJson(entry.cast<String, dynamic>()),
    ];
    return parsed.isEmpty ? null : parsed;
  }
}
