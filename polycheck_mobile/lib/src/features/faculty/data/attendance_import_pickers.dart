import 'dart:typed_data';

import 'package:file_selector/file_selector.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';

import '../../../core/models/attendance_import.dart';
import 'import_page_image.dart';

class PickedImportFile {
  const PickedImportFile({required this.name, required this.bytes});

  final String name;
  final Uint8List bytes;
}

/// The system pickers, behind one seam so screens can be tested without them.
class AttendanceImportPickers {
  const AttendanceImportPickers();

  /// Android's own file chooser: no storage permission is needed.
  Future<PickedImportFile?> pickSheetFile() async {
    const sheets = XTypeGroup(
      label: 'Attendance sheets',
      extensions: <String>['xlsx', 'xls', 'csv', 'tsv', 'txt', 'pdf'],
      mimeTypes: <String>[
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.ms-excel',
        'text/csv',
        'text/comma-separated-values',
        'text/tab-separated-values',
        'text/plain',
        'application/pdf',
      ],
    );
    final file = await openFile(acceptedTypeGroups: <XTypeGroup>[sheets]);
    if (file == null) return null;
    if (await file.length() > AttendanceImportLimits.fileBytes) {
      throw const ImportPageException('That file is larger than 8 MB.');
    }
    return PickedImportFile(name: file.name, bytes: await file.readAsBytes());
  }

  Future<List<PickedImportFile>> takePhoto() async {
    final photo = await ImagePicker().pickImage(source: ImageSource.camera);
    return photo == null
        ? const <PickedImportFile>[]
        : <PickedImportFile>[
            PickedImportFile(
              name: photo.name,
              bytes: await photo.readAsBytes(),
            ),
          ];
  }

  Future<List<PickedImportFile>> choosePhotos() async {
    final photos = await ImagePicker().pickMultiImage();
    return <PickedImportFile>[
      for (final photo in photos.take(AttendanceImportLimits.aiPages))
        PickedImportFile(name: photo.name, bytes: await photo.readAsBytes()),
    ];
  }
}

final attendanceImportPickersProvider = Provider<AttendanceImportPickers>(
  (ref) => const AttendanceImportPickers(),
);
