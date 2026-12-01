import 'package:flutter/material.dart';

import '../../../../core/polycheck_core.dart';

/// Why the link cannot be saved, or null. An empty link can be added later.
String? meetingLinkIssue(String link) {
  final value = link.trim();
  if (value.isEmpty || isWebLink(value)) return null;
  return 'Paste the whole meeting link, starting with https://';
}

/// The meeting link and platform of an online class.
class MeetingFields extends StatefulWidget {
  const MeetingFields({
    super.key,
    required this.link,
    required this.platform,
    this.onChanged,
    this.hint,
    this.keyPrefix = 'meeting',
  });

  final TextEditingController link;
  final TextEditingController platform;
  final VoidCallback? onChanged;
  final String? hint;

  /// Tells the fields apart when a list shows several.
  final String keyPrefix;

  @override
  State<MeetingFields> createState() => _MeetingFieldsState();
}

class _MeetingFieldsState extends State<MeetingFields> {
  /// The platform filled in for the link as it is now, if it is recognised.
  late String _suggested = platformFromLink(widget.link.text) ?? '';

  void _linkChanged(String value) {
    // A platform the professor typed is kept: only an empty one, or the name
    // filled in for the previous link, is replaced.
    final typed = widget.platform.text.trim();
    final next = platformFromLink(value) ?? '';
    if (typed.isEmpty || typed == _suggested) widget.platform.text = next;
    _suggested = next;
    setState(() {});
    widget.onChanged?.call();
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        CampusTextField(
          key: ValueKey<String>('${widget.keyPrefix}-link'),
          controller: widget.link,
          label: 'Meeting link',
          hint: 'https://…',
          keyboardType: TextInputType.url,
          maxLength: MonitoringFormLimits.meetingLink,
          errorText: meetingLinkIssue(widget.link.text),
          onChanged: _linkChanged,
        ),
        const SizedBox(height: 10),
        CampusTextField(
          key: ValueKey<String>('${widget.keyPrefix}-platform'),
          controller: widget.platform,
          label: 'Platform',
          hint: 'Filled in from the link',
          maxLength: MonitoringFormLimits.platform,
          onChanged: (_) => widget.onChanged?.call(),
        ),
        if (widget.hint != null) ...[
          const SizedBox(height: 6),
          Text(
            widget.hint!,
            style: Theme.of(
              context,
            ).textTheme.bodySmall?.copyWith(color: tokens.muted),
          ),
        ],
      ],
    );
  }
}
