import 'package:dio/dio.dart';

import '../models/monitoring_form.dart';
import '../network/api_error.dart';
import 'api_base.dart';
import 'api_models.dart';

/// Class and faculty monitoring forms
/// (`backend/src/monitoring-form/monitoring-form.controller.ts`).
class MonitoringFormApi extends ApiBase {
  MonitoringFormApi(super.dio);

  static String _section(String id) =>
      '/monitoring-form/sections/${Uri.encodeComponent(id)}';

  static String _session(String id) =>
      '/monitoring-form/sessions/${Uri.encodeComponent(id)}';

  Future<MonitoringFormPreview> preview(
    String sectionId, {
    String? month,
  }) async => MonitoringFormPreview.fromJson(
    asMap(
      await getJson(
        _section(sectionId),
        query: <String, dynamic>{'month': month},
      ),
    ),
  );

  /// Saves the professor's printed name; an empty one clears it. Fields left out
  /// are not changed.
  Future<void> saveSettings(String sectionId, {required String printedName}) =>
      _patch(_section(sectionId), <String, dynamic>{
        'printedName': printedName,
      });

  /// Removes the section-wide meeting that older versions could save.
  Future<void> removeSectionMeeting(String sectionId) => _patch(
    _section(sectionId),
    <String, dynamic>{'onlinePlatform': '', 'meetingLink': ''},
  );

  Future<ClassDetailsView> classDetails(String sessionId) async =>
      ClassDetailsView.fromJson(asMap(await getJson(_session(sessionId))));

  /// Fields left out are not changed. A face-to-face class has no meeting, so
  /// its meeting fields are left out.
  Future<void> saveClassDetails(
    String sessionId, {
    String? onlinePlatform,
    String? meetingLink,
    bool? heldOnline,
    String? activities,
    String? teachingStrategy,
  }) => _patch(_session(sessionId), <String, dynamic>{
    'onlinePlatform': ?onlinePlatform,
    'meetingLink': ?meetingLink,
    'heldOnline': ?heldOnline,
    'activities': ?activities,
    'teachingStrategy': ?teachingStrategy,
  });

  /// One class's Class Monitoring Form.
  Future<DocumentDownload> classForm(String sessionId) => _download(
    '${_session(sessionId)}/pdf',
    const <String, dynamic>{},
    'class-monitoring-form-$sessionId.pdf',
  );

  /// The section's monthly Faculty Attendance Monitoring Form.
  Future<DocumentDownload> monthlyForm(
    String sectionId, {
    required String month,
    required String dateSubmitted,
    required bool attachSheets,
  }) => _download('${_section(sectionId)}/pdf', <String, dynamic>{
    'month': month,
    'submitted': dateSubmitted,
    'sheets': '$attachSheets',
  }, 'monitoring-form-$month.pdf');

  /// The month's classes as a spreadsheet.
  Future<DocumentDownload> monthlyCsv(
    String sectionId, {
    required String month,
  }) => _download('${_section(sectionId)}/csv', <String, dynamic>{
    'month': month,
  }, 'monitoring-form-$month.csv');

  Future<void> _patch(String path, Map<String, dynamic> body) async {
    try {
      await dio.patch<dynamic>(path, data: body);
    } on DioException catch (error) {
      throw ApiRequestError.fromDio(error);
    }
  }

  Future<DocumentDownload> _download(
    String path,
    Map<String, dynamic> query,
    String fallbackName,
  ) async {
    // A month of classes with photos takes longer than the usual quick call.
    final response = await getBytes(
      path,
      query: query,
      receiveTimeout: const Duration(seconds: 90),
    );
    return DocumentDownload(
      bytes: response.bytes,
      filename: response.filename ?? fallbackName,
      contentType: response.contentType,
    );
  }
}
