import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/polycheck_core.dart';

/// Asks another professor to exchange rooms. Lists their classes held at an
/// overlapping time in a different room; the request is only a question, and
/// both rooms change together when they accept. Resolves true once the request
/// was sent.
Future<bool> showSwapRoomSheet(
  BuildContext context, {
  required Session session,
  required String label,
}) async {
  final sent = await showCampusBottomSheet<bool>(
    context,
    title: 'Swap rooms',
    maxHeight: MediaQuery.sizeOf(context).height * 0.8,
    child: _SwapForm(session: session, label: label),
  );
  return sent ?? false;
}

class _SwapForm extends ConsumerStatefulWidget {
  const _SwapForm({required this.session, required this.label});

  final Session session;
  final String label;

  @override
  ConsumerState<_SwapForm> createState() => _SwapFormState();
}

class _SwapFormState extends ConsumerState<_SwapForm> {
  List<RoomSwapSide>? _candidates;
  String? _chosen;
  bool _saving = false;
  String? _failure;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final list = await ref
          .read(roomsApiProvider)
          .getRoomSwapCandidates(widget.session.id);
      if (mounted) setState(() => _candidates = list);
    } on ApiRequestError catch (error) {
      if (mounted) {
        setState(() {
          _candidates = const <RoomSwapSide>[];
          _failure = error.message;
        });
      }
    } on Object {
      if (mounted) {
        setState(() {
          _candidates = const <RoomSwapSide>[];
          _failure = 'The classes you could swap with could not be loaded.';
        });
      }
    }
  }

  Future<void> _send() async {
    final chosen = _chosen;
    if (chosen == null || _saving) return;
    setState(() {
      _saving = true;
      _failure = null;
    });
    try {
      await ref
          .read(roomsApiProvider)
          .requestRoomSwap(widget.session.id, chosen);
      if (mounted) Navigator.of(context).pop(true);
    } on ApiRequestError catch (error) {
      if (mounted) {
        setState(() {
          _saving = false;
          _failure = error.message;
        });
      }
    } on Object {
      if (mounted) {
        setState(() {
          _saving = false;
          _failure = 'The request could not be sent.';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final candidates = _candidates;
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          '${widget.label} is in ${widget.session.room ?? 'its room'} on '
          '${formatDisplayDate(widget.session.date)}, '
          '${formatTimeRange(widget.session.startTime, widget.session.endTime)}. '
          'Pick the class you would swap rooms with. The other professor is '
          'asked first; nothing changes until they accept, and then both '
          'rooms change together.',
          style: text.bodySmall?.copyWith(color: tokens.muted),
        ),
        const SizedBox(height: 12),
        if (candidates == null)
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 20),
            child: Center(child: CircularProgressIndicator()),
          )
        else if (candidates.isEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 16),
            child: Text(
              _failure == null
                  ? 'No other professor has a class in a different room at an '
                        'overlapping time.'
                  : '',
              textAlign: TextAlign.center,
              style: text.bodySmall?.copyWith(color: tokens.muted),
            ),
          )
        else
          Flexible(
            child: SingleChildScrollView(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  for (final candidate in candidates)
                    _CandidateTile(
                      candidate: candidate,
                      selected: _chosen == candidate.sessionId,
                      onTap: _saving
                          ? null
                          : () => setState(() => _chosen = candidate.sessionId),
                    ),
                ],
              ),
            ),
          ),
        const SizedBox(height: 12),
        FormProblems(problems: [?_failure]),
        CampusButton(
          key: const ValueKey<String>('swap-send'),
          label: 'Ask to swap',
          icon: Icons.swap_horiz,
          loading: _saving,
          onPressed: _chosen == null || _saving ? null : _send,
        ),
        const SizedBox(height: 8),
        CampusButton(
          label: 'Close',
          variant: CampusButtonVariant.outline,
          onPressed: _saving ? null : () => Navigator.of(context).pop(false),
        ),
      ],
    );
  }
}

class _CandidateTile extends StatelessWidget {
  const _CandidateTile({
    required this.candidate,
    required this.selected,
    required this.onTap,
  });

  final RoomSwapSide candidate;
  final bool selected;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final accent = tokens.isDark ? tokens.gold : tokens.maroon;
    return InkWell(
      key: ValueKey<String>('swap-candidate-${candidate.sessionId}'),
      onTap: onTap,
      child: Container(
        margin: const EdgeInsets.only(bottom: 8),
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(
          border: Border.all(color: selected ? accent : tokens.borderSubtle),
          color: selected ? accent.withValues(alpha: 0.08) : null,
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(
              selected ? Icons.radio_button_checked : Icons.radio_button_off,
              size: 20,
              color: accent,
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    '${candidate.subjectName} · ${candidate.sectionLabel}',
                    style: text.bodyMedium?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  Text(
                    '${candidate.teacherName} · '
                    '${formatTimeRange(candidate.startTime, candidate.endTime)}',
                    style: text.bodySmall?.copyWith(color: tokens.muted),
                  ),
                  Text(
                    'IN ${candidate.room.toUpperCase()}',
                    style: text.labelSmall?.copyWith(
                      color: accent,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 0.6,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
