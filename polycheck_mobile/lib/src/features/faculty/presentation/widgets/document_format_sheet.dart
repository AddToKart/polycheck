import 'package:flutter/material.dart';

import '../../../../core/models/attendance_export.dart';
import '../../../../core/polycheck_core.dart';

/// A chosen file type (`pdf`, `docx` or `csv`) and, for the class record, how
/// its attendance columns are headed.
class DocumentFormatChoice {
  const DocumentFormatChoice(this.format, this.layout);

  final String format;
  final ClassRecordLayout layout;
}

const List<(String, String, IconData)> _formats = <(String, String, IconData)>[
  ('pdf', 'PDF', Icons.picture_as_pdf_outlined),
  ('docx', 'Word', Icons.description_outlined),
  ('csv', 'Excel (CSV)', Icons.table_view_outlined),
];

/// Asks which file to make, with the column headings too when [chooseColumns].
Future<DocumentFormatChoice?> showDocumentFormatSheet(
  BuildContext context, {
  required String title,
  required String description,
  bool chooseColumns = false,
}) {
  return showCampusBottomSheet<DocumentFormatChoice>(
    context,
    title: title,
    maxHeight: MediaQuery.sizeOf(context).height * 0.8,
    child: _FormatChoices(
      description: description,
      chooseColumns: chooseColumns,
    ),
  );
}

class _FormatChoices extends StatefulWidget {
  const _FormatChoices({
    required this.description,
    required this.chooseColumns,
  });

  final String description;
  final bool chooseColumns;

  @override
  State<_FormatChoices> createState() => _FormatChoicesState();
}

class _FormatChoicesState extends State<_FormatChoices> {
  ClassRecordLayout _layout = ClassRecordLayout.week;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Text(
          widget.description,
          style: text.bodySmall?.copyWith(color: tokens.muted),
        ),
        if (widget.chooseColumns) ...<Widget>[
          const SizedBox(height: 12),
          Text(
            'COLUMNS',
            style: text.labelSmall?.copyWith(
              color: tokens.muted,
              fontWeight: FontWeight.w800,
              letterSpacing: 0.8,
            ),
          ),
          const SizedBox(height: 6),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: <Widget>[
              for (final layout in ClassRecordLayout.values)
                ChoiceChip(
                  key: ValueKey<String>('class-record-${layout.wire}'),
                  label: Text(layout.label),
                  selected: _layout == layout,
                  onSelected: (_) => setState(() => _layout = layout),
                  shape: const RoundedRectangleBorder(
                    borderRadius: BorderRadius.zero,
                  ),
                  visualDensity: VisualDensity.compact,
                ),
            ],
          ),
        ],
        const SizedBox(height: 14),
        for (final (format, label, icon) in _formats) ...<Widget>[
          CampusButton(
            key: ValueKey<String>('document-format-$format'),
            label: label,
            icon: icon,
            variant: format == 'pdf'
                ? CampusButtonVariant.primary
                : CampusButtonVariant.outline,
            onPressed: () => Navigator.of(
              context,
            ).pop(DocumentFormatChoice(format, _layout)),
          ),
          const SizedBox(height: 8),
        ],
      ],
    );
  }
}
