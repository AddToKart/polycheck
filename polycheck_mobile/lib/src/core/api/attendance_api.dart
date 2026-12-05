import '../models/at_risk.dart';
import '../models/attendance.dart';
import '../models/fake_gps.dart';
import '../models/list_filters.dart';
import '../models/report_insights.dart';
import '../models/standing.dart';
import '../network/api_error.dart';
import '../utils/calendar_utils.dart';
import 'api_base.dart';
import 'api_models.dart';

/// Attendance, scanning, reports, excuses, at-risk, and referrals.
///
/// Mirrors the Android endpoints. The RN client's offline fallbacks
/// (`submitScan`/`checkAttendance` cache verification) are intentionally not
/// duplicated here; the sync slice owns the encrypted queue and re-validation.
class AttendanceApi extends ApiBase {
  AttendanceApi(super.dio);

  Future<List<AttendanceRecord>> getAttendanceRecords({
    String? sessionId,
    String? startDate,
    String? endDate,
  }) async {
    final range = getRecentCampusDateRange(31);
    final query = sessionId != null
        ? <String, dynamic>{'sessionId': sessionId, 'limit': 1000}
        : <String, dynamic>{
            'startDate': startDate ?? range.startDate,
            'endDate': endDate ?? range.endDate,
            'limit': 1000,
          };
    final data = await getJson('/attendance', query: query);
    return _records(data);
  }

  Future<List<AttendanceSummary>> getAttendanceSummaries({
    String? teacherId,
  }) async {
    final range = getRecentCampusDateRange(30);
    final data = await getJson(
      '/attendance/summaries',
      query: <String, dynamic>{
        'startDate': range.startDate,
        'endDate': range.endDate,
        'teacherId': ?teacherId,
      },
    );
    return asList(data)
        .whereType<Map>()
        .map((item) => AttendanceSummary.fromJson(asMap(item)))
        .toList(growable: false);
  }

  Future<AttendanceReport> getAttendanceReport([
    AttendanceReportFilters filters = const AttendanceReportFilters(),
  ]) async {
    final range = getRecentCampusDateRange(30);
    final data = await getJson(
      '/attendance/report',
      query: filters.toRangedQuery((
        startDate: range.startDate,
        endDate: range.endDate,
      )),
    );
    return AttendanceReport.fromJson(asMap(data));
  }

  Map<String, dynamic> _reportQuery(AttendanceReportFilters filters) {
    final range = getRecentCampusDateRange(30);
    return filters.toRangedQuery((
      startDate: range.startDate,
      endDate: range.endDate,
    ));
  }

  Future<ReportOverview> getReportOverview(
    AttendanceReportFilters filters,
  ) async {
    final data = await getJson(
      '/attendance/report/overview',
      query: _reportQuery(filters),
    );
    return ReportOverview.fromJson(asMap(data));
  }

  /// Class meetings in the report. [sort] is `newest`, `oldest` or `lowest_rate`.
  Future<ReportRows<ReportClassRow>> getReportClasses(
    AttendanceReportFilters filters, {
    String search = '',
    String sort = 'newest',
    String state = '',
    int page = 1,
    int pageSize = 15,
  }) async {
    final data = await getJson(
      '/attendance/report/classes',
      query: <String, dynamic>{
        ..._reportQuery(filters),
        if (search.isNotEmpty) 'search': search,
        if (state.isNotEmpty) 'state': state,
        'sort': sort,
        'page': page,
        'pageSize': pageSize,
      },
    );
    return ReportRows<ReportClassRow>.fromJson(asMap(data), ReportClassRow.new);
  }

  /// Students in the report. [sort] is `lowest_rate`, `most_absences`, `most_late` or `name`.
  Future<ReportRows<ReportStudentRow>> getReportStudents(
    AttendanceReportFilters filters, {
    String search = '',
    String sort = 'lowest_rate',
    bool belowOnly = false,
    int page = 1,
    int pageSize = 15,
  }) async {
    final data = await getJson(
      '/attendance/report/students',
      query: <String, dynamic>{
        ..._reportQuery(filters),
        if (search.isNotEmpty) 'search': search,
        if (belowOnly) 'belowOnly': 'true',
        'sort': sort,
        'page': page,
        'pageSize': pageSize,
      },
    );
    return ReportRows<ReportStudentRow>.fromJson(
      asMap(data),
      ReportStudentRow.new,
    );
  }

  Future<List<AttendanceRecord>> getAttendanceForStudent(
    String studentId,
  ) async {
    final data = await getJson(
      '/attendance/student/${Uri.encodeComponent(studentId)}',
    );
    return _records(data);
  }

  /// Same endpoint as [getAttendanceForStudent] with the section filter.
  Future<List<AttendanceRecord>> getStudentAttendanceForSection(
    String studentId,
    String sectionId,
  ) async {
    final data = await getJson(
      '/attendance/student/${Uri.encodeComponent(studentId)}',
      query: <String, dynamic>{'sectionId': sectionId},
    );
    return _records(data);
  }

  Future<List<AttendanceRecord>> getMyAttendance(String studentId) {
    return getAttendanceForStudent(studentId);
  }

  Future<AttendanceRecord> addAttendanceRecord(AttendanceRecord record) async {
    final data = await postJson(
      '/attendance',
      body: <String, dynamic>{
        'sessionId': record.sessionId,
        'sectionId': record.sectionId,
        'studentId': record.studentId,
        'status': record.status.wire,
      },
    );
    return AttendanceRecord.fromJson(asMap(data));
  }

  Future<AttendanceRecord> updateAttendanceStatus(
    String recordId,
    AttendanceStatus status,
  ) async {
    final data = await patchJson(
      '/attendance/${Uri.encodeComponent(recordId)}/status',
      body: <String, dynamic>{'status': status.wire},
    );
    return AttendanceRecord.fromJson(asMap(data));
  }

  /// `POST /attendance/scan` — camera/offline submission payload.
  Future<AttendanceRecord> submitScan({
    required String sessionId,
    required String studentId,
    required String studentName,
    required double? lat,
    required double? lon,
    required String deviceId,
    required String qrToken,
    String? scannedAt,
    ScanEvidenceInput? evidence,
    String? pin,
  }) async {
    final data = await postJson(
      '/attendance/scan',
      body: <String, dynamic>{
        'sessionId': sessionId,
        'lat': ?lat,
        'lon': ?lon,
        'deviceId': deviceId,
        'qrToken': qrToken,
        'scannedAt': scannedAt ?? DateTime.now().toUtc().toIso8601String(),
        ...?evidence?.toJson(),
        if (pin != null && pin.isNotEmpty) 'pin': pin,
      },
    );
    final reply = asMap(data);
    // A refused scan is answered with `{ "error": reason }`, not a record.
    final refusal = reply['error'];
    if (refusal is String) {
      throw ApiRequestError(
        message: refusal,
        status: 422,
        code: 'attendance_rejected',
        method: 'POST',
        path: '/attendance/scan',
      );
    }
    return AttendanceRecord.fromJson(reply);
  }

  /// `POST /attendance/check` — validation probe (no attendance record).
  Future<SubmitAttendanceResult> checkAttendance({
    required String sessionId,
    required double? lat,
    required double? lon,
    String? qrToken,
    String? scannedAt,
    String? pin,
  }) async {
    final data = await postJson(
      '/attendance/check',
      body: <String, dynamic>{
        'sessionId': sessionId,
        'lat': ?lat,
        'lon': ?lon,
        'qrToken': ?qrToken,
        'scannedAt': ?scannedAt,
        if (pin != null && pin.isNotEmpty) 'pin': pin,
      },
    );
    return SubmitAttendanceResult.fromJson(asMap(data));
  }

  /// Refused check-ins from phones faking their location, across the professor's classes.
  Future<List<FakeGpsAttempt>> getFakeGpsAttempts() async {
    final data = await getJson('/attendance/fake-gps');
    return asList(data)
        .whereType<Map>()
        .map((item) => FakeGpsAttempt.fromJson(asMap(item)))
        .toList(growable: false);
  }

  /// The short class code a student typed (`K7MQ-2XPA`), turned back into the
  /// class's QR text by the server. Needs internet.
  Future<String> resolveClassCode(String code) async {
    final data = await postJson(
      '/attendance/code',
      body: <String, dynamic>{'code': code},
    );
    return asMap(data)['token'] as String;
  }

  Future<List<ScanAttemptView>> getScanAttempts({String? sessionId}) async {
    final data = await getJson(
      '/attendance/attempts',
      query: <String, dynamic>{'sessionId': sessionId},
    );
    return asList(data)
        .whereType<Map>()
        .map((item) => ScanAttemptView.fromJson(asMap(item)))
        .toList(growable: false);
  }

  Future<RecordTimeline> getRecordTimeline(String recordId) async {
    final data = await getJson(
      '/attendance/records/${Uri.encodeComponent(recordId)}/timeline',
    );
    return RecordTimeline.fromJson(asMap(data));
  }

  Future<List<StudentAtRisk>> getAtRiskStudents({
    String? sectionId,
    int? limit,
  }) async {
    final data = await getJson(
      '/attendance/at-risk',
      query: <String, dynamic>{'sectionId': sectionId, 'limit': limit},
    );
    return asList(data)
        .whereType<Map>()
        .map((item) => StudentAtRisk.fromJson(asMap(item)))
        .toList(growable: false);
  }

  /// The searched, filtered and paged at-risk list, so older matches are never lost.
  Future<FilteredPage<StudentAtRisk>> getAtRiskPage(ListPageQuery query) async {
    final data = await getJson(
      '/attendance/at-risk/page',
      query: query.toQuery(),
    );
    return FilteredPage.fromJson(asMap(data), StudentAtRisk.fromJson);
  }

  /// The excuse review queue, filtered and paged by the server.
  Future<FilteredPage<AttendanceRecord>> getExcusePage(
    ListPageQuery query,
  ) async {
    final data = await getJson(
      '/attendance/excuses/page',
      query: query.toQuery(),
    );
    return FilteredPage.fromJson(asMap(data), AttendanceRecord.fromJson);
  }

  Future<AtRiskReferral> generateAtRiskReferral({
    required String studentId,
    required String sectionId,
    String? note,
  }) async {
    final data = await postJson(
      '/attendance/at-risk/referrals',
      body: <String, dynamic>{
        'studentId': studentId,
        'sectionId': sectionId,
        'note': ?note,
      },
    );
    return AtRiskReferral.fromJson(asMap(data));
  }

  Future<List<AtRiskReferral>> getAtRiskReferrals({
    ReferralStatus? status,
    String? sectionId,
  }) async {
    final data = await getJson(
      '/attendance/at-risk/referrals',
      query: <String, dynamic>{'status': status?.wire, 'sectionId': sectionId},
    );
    return asList(data)
        .whereType<Map>()
        .map((item) => AtRiskReferral.fromJson(asMap(item)))
        .toList(growable: false);
  }

  Future<AtRiskReferral> updateAtRiskReferral(
    String id, {
    required ReferralStatus status,
    String? note,
  }) async {
    final data = await patchJson(
      '/attendance/at-risk/referrals/${Uri.encodeComponent(id)}',
      body: <String, dynamic>{'status': status.wire, 'note': ?note},
    );
    return AtRiskReferral.fromJson(asMap(data));
  }

  // ── Excuses ──

  Future<AttendanceRecord> requestExcuse(
    String recordId, {
    required ExcuseReason reason,
    required String description,
    String? evidenceData,
  }) async {
    final data = await postJson(
      '/attendance/records/${Uri.encodeComponent(recordId)}/excuse',
      body: <String, dynamic>{
        'reason': reason.wire,
        'description': description,
        'evidenceData': ?evidenceData,
      },
    );
    return AttendanceRecord.fromJson(asMap(data));
  }

  Future<List<AttendanceRecord>> listExcuses({
    String? status,
    String? sectionId,
    String? startDate,
    String? endDate,
  }) async {
    final data = await getJson(
      '/attendance/excuses',
      query: <String, dynamic>{
        'status': status,
        'sectionId': sectionId,
        'startDate': startDate,
        'endDate': endDate,
      },
    );
    return _records(data);
  }

  Future<AttendanceRecord> decideExcuse(
    String recordId, {
    required ExcuseDecision decision,
    String? note,
  }) async {
    final data = await postJson(
      '/attendance/records/${Uri.encodeComponent(recordId)}/excuse/decision',
      body: <String, dynamic>{'decision': decision.wire, 'note': ?note},
    );
    return AttendanceRecord.fromJson(asMap(data));
  }

  /// Deterministic standing evaluation (`GET /me/standing`, student only).
  Future<List<AttendanceStanding>> getMyStanding() async {
    final data = await getJson('/me/standing');
    return asList(data)
        .whereType<Map>()
        .map((item) => AttendanceStanding.fromJson(asMap(item)))
        .toList(growable: false);
  }

  List<AttendanceRecord> _records(Object? data) {
    return asList(data)
        .whereType<Map>()
        .map((item) => AttendanceRecord.fromJson(asMap(item)))
        .toList(growable: false);
  }
}
