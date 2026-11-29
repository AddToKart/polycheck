import 'dart:typed_data';

import 'package:dio/dio.dart';

import '../models/attendance_import.dart';
import '../network/api_error.dart';
import 'api_base.dart';

/// Importing a professor's own attendance sheet
/// (`backend/src/attendance-import/attendance-import.controller.ts`).
class AttendanceImportApi extends ApiBase {
  AttendanceImportApi(super.dio);

  static String _path(String sectionId, String action) =>
      '/attendance-import/${Uri.encodeComponent(sectionId)}/$action';

  /// For requests that legitimately take long: reading a file, AI reading,
  /// saving. The shared timeouts are tuned for quick calls.
  Future<Map<String, dynamic>> _postSlow(
    String path,
    Object body,
    Duration wait,
  ) async {
    try {
      final response = await dio.post<dynamic>(
        path,
        data: body,
        options: Options(sendTimeout: wait, receiveTimeout: wait),
      );
      return asMap(response.data);
    } on DioException catch (error) {
      throw ApiRequestError.fromDio(error);
    }
  }

  Future<ImportCapabilities> capabilities(String sectionId) async =>
      ImportCapabilities.fromJson(
        asMap(await getJson(_path(sectionId, 'capabilities'))),
      );

  Future<ImportFileResult> readFile(
    String sectionId,
    Uint8List bytes,
    String fileName,
  ) async => ImportFileResult.fromJson(
    await _postSlow(
      _path(sectionId, 'file'),
      FormData.fromMap(<String, dynamic>{
        'file': MultipartFile.fromBytes(bytes, filename: fileName),
      }),
      const Duration(seconds: 90),
    ),
  );

  Future<ImportPageReading> readPage(
    String sectionId, {
    required String imageDataUrl,
    required int pageNumber,
    required String noticeVersion,
  }) async => ImportPageReading.fromJson(
    await _postSlow(_path(sectionId, 'read-page'), <String, dynamic>{
      'imageDataUrl': imageDataUrl,
      'pageNumber': pageNumber,
      'noticeVersion': noticeVersion,
    }, const Duration(seconds: 100)),
  );

  Future<ImportAnalysis> analyze(
    String sectionId,
    Map<String, dynamic> input,
  ) async => ImportAnalysis.fromJson(
    await _postSlow(
      _path(sectionId, 'analyze'),
      input,
      const Duration(seconds: 45),
    ),
  );

  Future<ImportPreview> preview(
    String sectionId,
    Map<String, dynamic> plan,
  ) async => ImportPreview.fromJson(
    await _postSlow(
      _path(sectionId, 'preview'),
      plan,
      const Duration(seconds: 45),
    ),
  );

  Future<ImportSaveResult> save(
    String sectionId,
    Map<String, dynamic> plan,
    String checksum,
  ) async => ImportSaveResult.fromJson(
    await _postSlow(_path(sectionId, 'save'), <String, dynamic>{
      'plan': plan,
      'checksum': checksum,
    }, const Duration(seconds: 90)),
  );

  Future<List<ImportHistoryEntry>> history(String sectionId) async => asList(
    await getJson(_path(sectionId, 'history')),
  ).map((entry) => ImportHistoryEntry.fromJson(asMap(entry))).toList();

  Future<ImportUndoResult> undo(String sectionId, String importId) async =>
      ImportUndoResult.fromJson(
        await _postSlow(
          _path(sectionId, '${Uri.encodeComponent(importId)}/undo'),
          <String, dynamic>{},
          const Duration(seconds: 90),
        ),
      );
}
