import '../models/attendance_export.dart';
import '../models/photo_session.dart';
import 'api_base.dart';
import 'api_models.dart';

/// Document exports (`backend/src/docs/docs.controller.ts`).
///
/// Every method returns the raw bytes plus the server filename/content type so
/// the UI can hand them to the platform share sheet (share_plus lands with the
/// presentation wave; A2 deliberately adds no new dependency).
class DocsApi extends ApiBase {
  DocsApi(super.dio);

  Future<DocumentDownload> masterList(
    String sectionId, {
    String format = 'pdf',
  }) {
    return _download(
      '/docs/master-list/${Uri.encodeComponent(sectionId)}',
      query: <String, dynamic>{'format': format},
      fallbackName: 'master-list-$sectionId.$format',
    );
  }

  Future<DocumentDownload> sessionAttendance(
    String sessionId, {
    String format = 'csv',
  }) {
    return _download(
      '/docs/session-attendance/${Uri.encodeComponent(sessionId)}',
      query: <String, dynamic>{'format': format},
      fallbackName: 'session-attendance-$sessionId.$format',
    );
  }

  /// Section attendance report: per-date rows plus each student's attendance
  /// calculations over the chosen range (`7` or `30` days, or `all` for the
  /// whole semester). No timestamps.
  Future<DocumentDownload> sectionAttendance(
    String sectionId, {
    String format = 'pdf',
    String range = 'all',
    AttendanceExportOptions? options,
  }) {
    return _download(
      '/docs/section-attendance/${Uri.encodeComponent(sectionId)}',
      query: <String, dynamic>{
        'format': format,
        'range': range,
        ...?options?.toQuery(),
      },
      fallbackName: 'attendance-$sectionId-$range.$format',
    );
  }

  Future<AttendanceExportPreview> sectionAttendancePreview(
    String sectionId, {
    required String range,
    required AttendanceExportOptions options,
  }) async => AttendanceExportPreview.fromJson(
    asMap(
      await getJson(
        '/docs/section-attendance/${Uri.encodeComponent(sectionId)}/preview',
        query: <String, dynamic>{'range': range, ...options.toQuery()},
      ),
    ),
  );

  Future<DocumentDownload> classRecord(
    String sectionId, {
    String format = 'pdf',
    String? from,
    ClassRecordLayout layout = ClassRecordLayout.week,
  }) {
    return _download(
      '/docs/class-record/${Uri.encodeComponent(sectionId)}',
      query: <String, dynamic>{
        'format': format,
        'from': from,
        if (layout != ClassRecordLayout.week) 'layout': layout.wire,
      },
      fallbackName: 'class-record-$sectionId.$format',
    );
  }

  Future<DocumentDownload> atRiskNotice(
    String referralId, {
    String format = 'pdf',
  }) {
    return _download(
      '/docs/at-risk-notice/${Uri.encodeComponent(referralId)}',
      query: <String, dynamic>{'format': format},
      fallbackName: 'at-risk-notice-$referralId.$format',
    );
  }

  /// A section's held classes with their photo counts, for choosing what goes
  /// in the photo PDF.
  Future<List<PhotoSession>> photoSessions(String sectionId) async => asList(
    await getJson(
      '/docs/proof-photos/sessions',
      query: <String, dynamic>{'sectionId': sectionId},
    ),
  ).whereType<Map>().map((item) => PhotoSession.fromJson(asMap(item))).toList();

  /// Class photos with their time stamps as one PDF, for a session, a section
  /// or a whole subject. [sessionIds] picks classes of one section.
  Future<DocumentDownload> proofPhotos({
    String? sessionId,
    String? sectionId,
    String? subjectId,
    String? from,
    String? to,
    List<String>? sessionIds,
  }) {
    return _download(
      '/docs/proof-photos',
      query: <String, dynamic>{
        'sessionId': sessionId,
        'sectionId': sectionId,
        'subjectId': subjectId,
        'from': from,
        'to': to,
        'sessionIds': sessionIds?.join(','),
      },
      fallbackName: 'class-photos.pdf',
    );
  }

  /// Every attendance record of a subject, as a spreadsheet.
  Future<DocumentDownload> subjectAttendance(String subjectId) {
    return _download(
      '/docs/subject-attendance/${Uri.encodeComponent(subjectId)}',
      query: const <String, dynamic>{},
      fallbackName: 'attendance-$subjectId-all-records.csv',
    );
  }

  Future<DocumentDownload> dpoSummary({String format = 'pdf'}) {
    return _download(
      '/docs/dpo-summary',
      query: <String, dynamic>{'format': format},
      fallbackName: 'dpo-summary.$format',
    );
  }

  Future<DocumentDownload> _download(
    String path, {
    required Map<String, dynamic> query,
    required String fallbackName,
  }) async {
    final response = await getBytes(path, query: query);
    return DocumentDownload(
      bytes: response.bytes,
      filename: response.filename ?? fallbackName,
      contentType: response.contentType,
    );
  }
}
