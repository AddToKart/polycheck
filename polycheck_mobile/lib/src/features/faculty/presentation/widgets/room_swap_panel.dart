import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/polycheck_core.dart';

/// Room swaps waiting for an answer (asked and received), and the ones
/// answered lately. Accepting changes both rooms at once, so the professor sees
/// exactly which rooms trade places before choosing.
///
/// [reloadToken] changes when a swap was just asked, so the panel reads again.
/// [onSwapped] fires after an accept, so the page can refresh its classes.
class RoomSwapPanel extends ConsumerStatefulWidget {
  const RoomSwapPanel({super.key, this.reloadToken = 0, this.onSwapped});

  final int reloadToken;
  final VoidCallback? onSwapped;

  @override
  ConsumerState<RoomSwapPanel> createState() => _RoomSwapPanelState();
}

class _RoomSwapPanelState extends ConsumerState<RoomSwapPanel> {
  List<RoomSwapRequest> _requests = const <RoomSwapRequest>[];
  String? _busy;
  String? _failure;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(RoomSwapPanel oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.reloadToken != widget.reloadToken) _load();
  }

  Future<void> _load() async {
    try {
      final list = await ref.read(roomsApiProvider).getRoomSwaps();
      if (mounted) setState(() => _requests = list);
    } on Object {
      // A convenience: if it cannot load, it stays hidden and the page works.
    }
  }

  Future<void> _answer(RoomSwapRequest request, String action) async {
    if (_busy != null) return;
    setState(() {
      _busy = request.id;
      _failure = null;
    });
    try {
      await ref.read(roomsApiProvider).answerRoomSwap(request.id, action);
      if (action == 'accept') widget.onSwapped?.call();
    } on ApiRequestError catch (error) {
      if (mounted) setState(() => _failure = error.message);
    } on Object {
      if (mounted) setState(() => _failure = 'That could not be done.');
    } finally {
      if (mounted) setState(() => _busy = null);
      await _load();
    }
  }

  static const _answered = <RoomSwapStatus, String>{
    RoomSwapStatus.accepted: 'Swapped',
    RoomSwapStatus.declined: 'Declined',
    RoomSwapStatus.cancelled: 'Withdrawn',
    RoomSwapStatus.expired: 'Expired',
  };

  @override
  Widget build(BuildContext context) {
    final open = _requests
        .where((request) => request.status == RoomSwapStatus.pending)
        .toList(growable: false);
    final recent = _requests
        .where((request) => request.status != RoomSwapStatus.pending)
        .take(3)
        .toList(growable: false);
    if (open.isEmpty && recent.isEmpty && _failure == null) {
      return const SizedBox.shrink();
    }
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final accent = tokens.isDark ? tokens.gold : tokens.maroon;
    return Container(
      key: const ValueKey<String>('room-swap-panel'),
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        border: Border.all(color: accent.withValues(alpha: 0.4)),
        color: accent.withValues(alpha: 0.05),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Icon(Icons.swap_horiz, size: 18, color: accent),
              const SizedBox(width: 6),
              Text(
                'ROOM SWAPS',
                style: text.labelSmall?.copyWith(
                  color: accent,
                  fontWeight: FontWeight.w800,
                  letterSpacing: 0.8,
                ),
              ),
            ],
          ),
          if (_failure != null) ...[
            const SizedBox(height: 8),
            FormProblems(problems: [_failure!]),
          ],
          for (final request in open) ...[
            const SizedBox(height: 8),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                border: Border.all(color: tokens.borderSubtle),
                color: tokens.surface,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    request.incoming
                        ? '${request.theirs.teacherName} asks to swap rooms'
                        : 'You asked ${request.theirs.teacherName} to swap rooms',
                    style: text.bodyMedium?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    '${formatDisplayDate(request.mine.date)}, '
                    '${formatTimeRange(request.mine.startTime, request.mine.endTime)}',
                    style: text.bodySmall?.copyWith(color: tokens.muted),
                  ),
                  Text(
                    'Your class: ${request.mine.summary} → ${request.theirs.room}',
                    style: text.bodySmall,
                  ),
                  Text(
                    'Their class: ${request.theirs.summary} → ${request.mine.room}',
                    style: text.bodySmall,
                  ),
                  const SizedBox(height: 8),
                  if (request.incoming) ...[
                    CampusButton(
                      key: ValueKey<String>('swap-accept-${request.id}'),
                      label: 'Accept swap',
                      loading: _busy == request.id,
                      onPressed: _busy != null
                          ? null
                          : () => _answer(request, 'accept'),
                    ),
                    const SizedBox(height: 6),
                    CampusButton(
                      key: ValueKey<String>('swap-decline-${request.id}'),
                      label: 'Decline',
                      variant: CampusButtonVariant.outline,
                      onPressed: _busy != null
                          ? null
                          : () => _answer(request, 'decline'),
                    ),
                  ] else
                    CampusButton(
                      key: ValueKey<String>('swap-cancel-${request.id}'),
                      label: 'Withdraw request',
                      variant: CampusButtonVariant.outline,
                      onPressed: _busy != null
                          ? null
                          : () => _answer(request, 'cancel'),
                    ),
                ],
              ),
            ),
          ],
          for (final request in recent) ...[
            const SizedBox(height: 6),
            Text(
              '${(_answered[request.status] ?? request.status.name).toUpperCase()}'
              ' · ${request.mine.subjectName} with ${request.theirs.teacherName}, '
              '${formatDisplayDate(request.mine.date)}',
              style: text.bodySmall?.copyWith(color: tokens.muted),
            ),
          ],
        ],
      ),
    );
  }
}
