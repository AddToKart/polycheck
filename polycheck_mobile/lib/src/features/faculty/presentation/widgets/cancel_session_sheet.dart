import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/polycheck_core.dart';

/// Backend `CancelSessionDto`: the reason is trimmed, 5 to 300 characters.
const int cancelReasonMinLength = 5;
const int cancelReasonMaxLength = 300;

/// What is wrong with a cancellation reason, or null when it can be sent.
String? cancelReasonIssue(String value) {
  final trimmed = value.trim();
  if (trimmed.length < cancelReasonMinLength) {
    return 'Say why the class is cancelled (at least $cancelReasonMinLength characters).';
  }
  if (trimmed.length > cancelReasonMaxLength) {
    return 'Keep the reason under $cancelReasonMaxLength characters.';
  }
  return null;
}

/// Cancels a class that has not started. The reason is told to the students
/// and written to the audit log the administrator reads. Resolves true once
/// the class is cancelled.
Future<bool> showCancelSessionSheet(
  BuildContext context, {
  required Session session,
  required String label,
}) async {
  final cancelled = await showCampusBottomSheet<bool>(
    context,
    title: 'Cancel class',
    maxHeight: MediaQuery.sizeOf(context).height * 0.75,
    child: _CancelForm(session: session, label: label),
  );
  return cancelled ?? false;
}

class _CancelForm extends ConsumerStatefulWidget {
  const _CancelForm({required this.session, required this.label});

  final Session session;
  final String label;

  @override
  ConsumerState<_CancelForm> createState() => _CancelFormState();
}

class _CancelFormState extends ConsumerState<_CancelForm> {
  final TextEditingController _reason = TextEditingController();
  bool _saving = false;
  bool _attempted = false;
  String? _failure;

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  Future<void> _cancel() async {
    if (_saving) return;
    setState(() => _attempted = true);
    if (cancelReasonIssue(_reason.text) != null) return;
    setState(() {
      _saving = true;
      _failure = null;
    });
    try {
      await ref
          .read(sessionsApiProvider)
          .cancelSession(widget.session.id, reason: _reason.text.trim());
      if (mounted) Navigator.of(context).pop(true);
    } on ApiRequestError catch (error) {
      if (mounted) {
        setState(() {
          _saving = false;
          _failure = error.message;
        });
      }
    } catch (error) {
      if (mounted) {
        setState(() {
          _saving = false;
          _failure = 'The class could not be cancelled: $error';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final issue = _attempted ? cancelReasonIssue(_reason.text) : null;
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          '${widget.label} on ${formatDisplayDate(widget.session.date)}, '
          '${formatTimeRange(widget.session.startTime, widget.session.endTime)}. '
          'The class is removed from the schedule, your students are told why, '
          'and the cancellation is recorded in the audit log where the '
          'administrator can see it. A class that has started cannot be '
          'cancelled.',
          style: Theme.of(
            context,
          ).textTheme.bodySmall?.copyWith(color: tokens.muted),
        ),
        const SizedBox(height: 12),
        CampusTextField(
          key: const ValueKey<String>('cancel-reason'),
          controller: _reason,
          label: 'Reason',
          helperText: 'Students will see this.',
          errorText: issue,
          maxLines: 3,
          minLines: 3,
          maxLength: cancelReasonMaxLength,
          textCapitalization: TextCapitalization.sentences,
          enabled: !_saving,
          onChanged: (_) => setState(() => _failure = null),
        ),
        const SizedBox(height: 14),
        FormProblems(problems: [?_failure]),
        CampusButton(
          key: const ValueKey<String>('cancel-save'),
          label: 'Cancel class',
          icon: Icons.event_busy_outlined,
          variant: CampusButtonVariant.destructive,
          loading: _saving,
          onPressed: _saving ? null : _cancel,
        ),
        const SizedBox(height: 8),
        CampusButton(
          label: 'Keep the class',
          variant: CampusButtonVariant.outline,
          onPressed: _saving ? null : () => Navigator.of(context).pop(false),
        ),
      ],
    );
  }
}
