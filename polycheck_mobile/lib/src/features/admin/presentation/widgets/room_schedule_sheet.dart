import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/polycheck_core.dart';

/// One room's classes on a chosen day. The administrator can cancel a wrong or
/// unused reservation here. Resolves true when one was cancelled.
Future<bool> showRoomScheduleSheet(
  BuildContext context, {
  required PolyRoom room,
}) async {
  var changed = false;
  await showCampusBottomSheet<void>(
    context,
    title: '${room.code} schedule',
    maxHeight: MediaQuery.sizeOf(context).height * 0.8,
    child: _RoomSchedule(room: room, onChanged: () => changed = true),
  );
  return changed;
}

String roomBookingTime(RoomBooking booking) =>
    '${formatTime(booking.startTime)} – ${formatTime(booking.endTime)}';

String _bookingState(RoomBooking booking) {
  if (booking.released) return 'Released';
  final reserved = booking.reserved ? 'Reserved' : 'Not reserved';
  if (booking.live) return '$reserved · running';
  return booking.started ? '$reserved · started' : reserved;
}

class _RoomSchedule extends ConsumerStatefulWidget {
  const _RoomSchedule({required this.room, required this.onChanged});

  final PolyRoom room;
  final VoidCallback onChanged;

  @override
  ConsumerState<_RoomSchedule> createState() => _RoomScheduleState();
}

class _RoomScheduleState extends ConsumerState<_RoomSchedule> {
  String _date = formatCampusDate();
  List<RoomBooking>? _bookings;
  String? _failure;
  String? _confirming;
  bool _cancelling = false;

  /// A slower answer for a date chosen earlier must not replace a newer one.
  int _request = 0;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final mine = ++_request;
    setState(() {
      _bookings = null;
      _failure = null;
    });
    try {
      final bookings = await ref
          .read(roomsApiProvider)
          .getRoomSchedule(widget.room.id, _date);
      if (!mounted || mine != _request) return;
      setState(() => _bookings = bookings);
    } on ApiRequestError catch (error) {
      if (!mounted || mine != _request) return;
      setState(() {
        _bookings = const <RoomBooking>[];
        _failure = error.message;
      });
    }
  }

  Future<void> _pickDate() async {
    final current = parseCampusDate(_date) ?? DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: current,
      firstDate: DateTime(current.year - 1),
      lastDate: DateTime(current.year + 2),
    );
    if (picked == null || !mounted) return;
    _date = formatDate(picked);
    _confirming = null;
    await _load();
  }

  Future<void> _cancel(RoomBooking booking) async {
    if (_cancelling) return;
    setState(() {
      _cancelling = true;
      _failure = null;
    });
    try {
      await ref
          .read(sessionsApiProvider)
          .setRoomReservation(booking.sessionId, reserved: false);
      if (!mounted) return;
      widget.onChanged();
      _confirming = null;
      await _load();
    } on ApiRequestError catch (error) {
      if (mounted) setState(() => _failure = error.message);
    } finally {
      if (mounted) setState(() => _cancelling = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final muted = text.bodySmall?.copyWith(color: tokens.muted);
    final bookings = _bookings;
    final now = ref
        .watch(trustedClockProvider)
        .now(deviceNow: ref.watch(deviceNowProvider));
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Text('Face-to-face classes listed in this room.', style: muted),
        const SizedBox(height: 10),
        CampusButton(
          key: const ValueKey<String>('room-schedule-date'),
          label: 'Date: $_date',
          icon: Icons.event_outlined,
          variant: CampusButtonVariant.outline,
          onPressed: _pickDate,
        ),
        if (_failure != null) ...<Widget>[
          const SizedBox(height: 8),
          Text(
            _failure!,
            style: text.bodySmall?.copyWith(
              color: Theme.of(context).colorScheme.error,
            ),
          ),
        ],
        const SizedBox(height: 10),
        if (bookings == null)
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 24),
            child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
          )
        else if (bookings.isEmpty && _failure == null)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 20),
            child: Text(
              'No classes are listed on this date.',
              textAlign: TextAlign.center,
              style: muted,
            ),
          )
        else
          for (final booking in bookings)
            Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                border: Border.all(color: tokens.borderSubtle),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  Text(
                    roomBookingTime(booking),
                    style: text.bodyMedium?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  Text(
                    _bookingState(booking).toUpperCase(),
                    style: text.labelSmall?.copyWith(
                      color: tokens.muted,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 0.5,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(booking.who, style: text.bodySmall),
                  if (booking.reserved &&
                      !isClassTimeOver(
                        date: booking.date,
                        endTime: booking.endTime,
                        now: now,
                      )) ...<Widget>[
                    const SizedBox(height: 8),
                    if (_confirming != booking.sessionId)
                      CampusButton(
                        key: ValueKey<String>(
                          'room-cancel-${booking.sessionId}',
                        ),
                        label: 'Cancel reservation',
                        variant: CampusButtonVariant.outline,
                        onPressed: () =>
                            setState(() => _confirming = booking.sessionId),
                      )
                    else ...<Widget>[
                      Text(
                        'The class stays on the schedule, other professors can '
                        'book this time, and ${booking.teacherName} is told.',
                        style: muted,
                      ),
                      const SizedBox(height: 6),
                      CampusButton(
                        key: ValueKey<String>(
                          'room-cancel-confirm-${booking.sessionId}',
                        ),
                        label: 'Yes, cancel it',
                        variant: CampusButtonVariant.destructive,
                        loading: _cancelling,
                        onPressed: _cancelling ? null : () => _cancel(booking),
                      ),
                      TextButton(
                        onPressed: _cancelling
                            ? null
                            : () => setState(() => _confirming = null),
                        child: const Text('Keep it'),
                      ),
                    ],
                  ],
                ],
              ),
            ),
      ],
    );
  }
}
