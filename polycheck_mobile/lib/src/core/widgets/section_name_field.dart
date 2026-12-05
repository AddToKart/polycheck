import 'package:flutter/material.dart';

import '../theme/brand_theme.dart';
import 'campus_text_field.dart';

/// Year levels offered by the pickers.
const List<int> yearLevelChoices = <int>[1, 2, 3, 4, 5];

/// Section numbers within a year, as the campus numbers them (4-1 to 4-7).
const List<int> sectionNumberChoices = <int>[1, 2, 3, 4, 5, 6, 7];

/// "4-1" → (year: '4', number: '1'); anything else is a typed name.
({String year, String number})? splitSectionName(String value) {
  final match = RegExp(r'^\s*(\d)\s*-\s*(\d)\s*$').firstMatch(value);
  if (match == null) return null;
  return (year: match.group(1)!, number: match.group(2)!);
}

class _FieldLabel extends StatelessWidget {
  const _FieldLabel(this.text);

  final String text;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    return Text(
      text,
      style: Theme.of(context).textTheme.labelLarge?.copyWith(
        color: tokens.onSurface,
        fontWeight: FontWeight.w600,
      ),
    );
  }
}

/// The section name picked from two lists, year (1-5) and section (1-7),
/// written into [controller] in the campus form "4-1". A name in another form
/// (e.g. "A") can still be typed after choosing "Type another name".
class SectionNameField extends StatefulWidget {
  const SectionNameField({
    super.key,
    required this.controller,
    this.errorText,
    this.maxLength,
  });

  final TextEditingController controller;
  final String? errorText;
  final int? maxLength;

  @override
  State<SectionNameField> createState() => _SectionNameFieldState();
}

class _SectionNameFieldState extends State<SectionNameField> {
  late bool _typing;
  String? _year;
  String? _number;

  @override
  void initState() {
    super.initState();
    final text = widget.controller.text;
    final parts = splitSectionName(text);
    _typing = text.trim().isNotEmpty && parts == null;
    _year = parts?.year;
    _number = parts?.number;
  }

  void _choose(String? year, String? number) {
    setState(() {
      _year = year;
      _number = number;
    });
    widget.controller.text = year != null && number != null
        ? '$year-$number'
        : '';
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final link = TextButton(
      key: const ValueKey<String>('section-name-switch'),
      style: TextButton.styleFrom(
        padding: EdgeInsets.zero,
        alignment: Alignment.centerLeft,
      ),
      onPressed: () {
        setState(() => _typing = !_typing);
        _choose(null, null);
      },
      child: Text(
        _typing ? 'Pick year and section instead' : 'Type another name',
      ),
    );

    if (_typing) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          CampusTextField(
            key: const ValueKey<String>('section-name-text'),
            controller: widget.controller,
            label: 'Section',
            hint: 'e.g. A',
            errorText: widget.errorText,
            maxLength: widget.maxLength,
          ),
          Align(alignment: Alignment.centerLeft, child: link),
        ],
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        const _FieldLabel('Section'),
        const SizedBox(height: 6),
        Row(
          children: <Widget>[
            Expanded(
              child: DropdownButtonFormField<String>(
                key: const ValueKey<String>('section-year'),
                initialValue: _year,
                isExpanded: true,
                hint: const Text('Year'),
                items: <DropdownMenuItem<String>>[
                  for (final year in yearLevelChoices)
                    DropdownMenuItem<String>(
                      value: '$year',
                      child: Text('Year $year'),
                    ),
                ],
                onChanged: (value) => _choose(value, _number),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: DropdownButtonFormField<String>(
                key: const ValueKey<String>('section-number'),
                initialValue: _number,
                isExpanded: true,
                hint: const Text('Section'),
                items: <DropdownMenuItem<String>>[
                  for (final number in sectionNumberChoices)
                    DropdownMenuItem<String>(
                      value: '$number',
                      child: Text('Section $number'),
                    ),
                ],
                onChanged: (value) => _choose(_year, value),
              ),
            ),
          ],
        ),
        const SizedBox(height: 4),
        Text(
          widget.controller.text.isNotEmpty
              ? 'Saved as ${widget.controller.text}.'
              : 'For example Year 4, Section 1 is saved as 4-1.',
          style: Theme.of(
            context,
          ).textTheme.bodySmall?.copyWith(color: tokens.muted),
        ),
        if (widget.errorText != null) ...<Widget>[
          const SizedBox(height: 4),
          Text(
            widget.errorText!,
            style: Theme.of(context).textTheme.bodySmall?.copyWith(
              color: Theme.of(context).colorScheme.error,
            ),
          ),
        ],
        Align(alignment: Alignment.centerLeft, child: link),
      ],
    );
  }
}

/// A year level (1-5) picked from a list and written into [controller]. An
/// older value outside the list stays as an extra choice.
class YearLevelDropdown extends StatelessWidget {
  const YearLevelDropdown({
    super.key,
    required this.controller,
    this.enabled = true,
  });

  final TextEditingController controller;
  final bool enabled;

  @override
  Widget build(BuildContext context) {
    final selected = controller.text.trim();
    final choices = <String>[
      for (final year in yearLevelChoices) '$year',
      if (selected.isNotEmpty &&
          !yearLevelChoices.map((year) => '$year').contains(selected))
        selected,
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        const _FieldLabel('Year level'),
        const SizedBox(height: 6),
        DropdownButtonFormField<String>(
          key: const ValueKey<String>('year-level'),
          initialValue: selected.isEmpty ? null : selected,
          isExpanded: true,
          hint: const Text('Choose a year'),
          items: <DropdownMenuItem<String>>[
            for (final choice in choices)
              DropdownMenuItem<String>(
                value: choice,
                child: Text('Year $choice'),
              ),
          ],
          onChanged: enabled
              ? (value) {
                  if (value != null) controller.text = value;
                }
              : null,
        ),
      ],
    );
  }
}
