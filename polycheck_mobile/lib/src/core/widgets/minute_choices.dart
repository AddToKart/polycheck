import 'package:flutter/material.dart';

import '../theme/brand_theme.dart';
import '../utils/qr_timing.dart';

/// A row of minute choices (QR validity, grace, online timer) picked with one
/// tap instead of typed. Square chips, matching the rest of the app.
class MinuteChoices extends StatelessWidget {
  const MinuteChoices({
    super.key,
    required this.label,
    required this.choices,
    required this.value,
    required this.onChanged,
    this.hint,
    this.keyPrefix = 'minutes',
  });

  final String label;
  final String? hint;
  final List<int> choices;
  final int value;
  final ValueChanged<int> onChanged;
  final String keyPrefix;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final theme = Theme.of(context);
    return Semantics(
      container: true,
      label: label,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            label.toUpperCase(),
            style: theme.textTheme.labelSmall?.copyWith(
              color: tokens.onSurface,
              fontWeight: FontWeight.w800,
              letterSpacing: 0.8,
            ),
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final minutes in choices)
                ChoiceChip(
                  key: ValueKey<String>('$keyPrefix-$minutes'),
                  label: Text(minuteChoiceLabel(minutes)),
                  selected: minutes == value,
                  onSelected: (selected) {
                    if (selected) onChanged(minutes);
                  },
                  shape: const RoundedRectangleBorder(
                    borderRadius: BorderRadius.zero,
                  ),
                ),
            ],
          ),
          if (hint != null) ...[
            const SizedBox(height: 6),
            Text(
              hint!,
              style: theme.textTheme.bodySmall?.copyWith(color: tokens.muted),
            ),
          ],
        ],
      ),
    );
  }
}
