import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/polycheck_core.dart';
import '../../data/session_wizard.dart';
import 'room_overlap_confirm.dart';
import 'room_picker.dart';

/// Moves a class that has not started to another date, time or room. Returns the
/// saved session, or null when cancelled.
///
/// The room field is the catalog picker (W6) with a live availability chip for
/// the candidate window; an occupied room opens the D-B confirm before saving,
/// and a raced 409 `room_conflict` opens the same dialog before resubmitting
/// with `allowRoomOverlap: true`.
Future<Session?> showRescheduleSheet(
  BuildContext context, {
  required Session session,
  required String label,
}) {
  return showCampusBottomSheet<Session>(
    context,
    title: 'Reschedule class',
    maxHeight: MediaQuery.sizeOf(context).height * 0.75,
    child: _RescheduleForm(session: session, label: label),
  );
}

class _RescheduleForm extends ConsumerStatefulWidget {
  const _RescheduleForm({required this.session, required this.label});

  final Session session;
  final String label;

  @override
  ConsumerState<_RescheduleForm> createState() => _RescheduleFormState();
}

class _RescheduleFormState extends ConsumerState<_RescheduleForm> {
  late final TextEditingController _date = TextEditingController(
    text: widget.session.date,
  );
  late final TextEditingController _start = TextEditingController(
    text: widget.session.startTime,
  );
  late final TextEditingController _end = TextEditingController(
    text: widget.session.endTime,
  );
  RoomValue _roomValue = const RoomValue();
  RoomAvailabilityInfo _roomAvailability = const RoomAvailabilityInfo.idle();
  bool _saving = false;
  String? _failure;

  @override
  void initState() {
    super.initState();
    _roomValue = RoomValue(
      roomId: widget.session.roomId,
      room: widget.session.room ?? '',
    );
  }

  @override
  void dispose() {
    _date.dispose();
    _start.dispose();
    _end.dispose();
    super.dispose();
  }

  bool get _moved =>
      _date.text != widget.session.date ||
      _start.text.trim() != widget.session.startTime ||
      _end.text.trim() != widget.session.endTime;

  bool get _changed =>
      _moved || _roomValue.room.trim() != (widget.session.room ?? '').trim();

  String? get _problem {
    if (parseCampusDate(_date.text) == null) return 'Choose a date.';
    final time = sessionTimeIssue(_start.text.trim(), _end.text.trim());
    if (time != null) return time;
    if (_moved && _date.text.compareTo(formatCampusDate()) < 0) {
      return 'A class cannot be moved to a past date.';
    }
    return null;
  }

  void _edited([String? _]) => setState(() => _failure = null);

  Future<void> _pickDate() async {
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    final current = parseCampusDate(_date.text);
    final picked = await showDatePicker(
      context: context,
      initialDate: current == null || current.isBefore(today) ? today : current,
      firstDate: today,
      lastDate: DateTime(2035),
    );
    if (picked == null || !mounted) return;
    _date.text = formatDate(picked);
    _edited();
  }

  /// D-B gate: an occupied room is never silently overlapped.
  Future<void> _save({bool allowOverlap = false}) async {
    if (_saving || !_changed || _problem != null) return;
    if (!allowOverlap && _roomAvailability.isOccupied) {
      final confirmed = await showRoomOverlapConfirm(
        context,
        roomCode: _roomAvailability.room?.code ?? _roomValue.room,
        conflicts: occupantConflicts(
          occupants: _roomAvailability.result?.occupants ?? const [],
          roomId: _roomAvailability.room?.id ?? '',
          roomCode: _roomAvailability.room?.code ?? _roomValue.room,
          date: _date.text,
          startTime: _start.text.trim(),
          endTime: _end.text.trim(),
        ),
      );
      if (!confirmed || !mounted) return;
      await _save(allowOverlap: true);
      return;
    }
    setState(() {
      _saving = true;
      _failure = null;
    });
    try {
      final saved = await ref
          .read(sessionsApiProvider)
          .rescheduleSession(
            widget.session.id,
            date: _date.text,
            startTime: _start.text.trim(),
            endTime: _end.text.trim(),
            room: _roomValue.room.trim(),
            roomId: _roomValue.roomId,
            allowRoomOverlap: allowOverlap ? true : null,
          );
      if (mounted) Navigator.of(context).pop(saved);
    } on ApiRequestError catch (error) {
      if (error.isRoomConflict && !allowOverlap && mounted) {
        // The request is finished; release the busy state so the acknowledged
        // resubmit can re-enter through the `_saving` guard.
        setState(() => _saving = false);
        final confirmed = await showRoomOverlapConfirm(
          context,
          roomCode: _roomAvailability.room?.code ?? _roomValue.room,
          conflicts: error.conflicts ?? const <RoomOverlapConflict>[],
        );
        if (!confirmed || !mounted) return;
        await _save(allowOverlap: true);
        return;
      }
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
          _failure = 'The class could not be moved: $error';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final problem = _changed ? _problem : null;
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          '${widget.label}. It will be labelled Rescheduled, with the original '
          'date kept.',
          style: Theme.of(
            context,
          ).textTheme.bodySmall?.copyWith(color: tokens.muted),
        ),
        const SizedBox(height: 14),
        CampusTextField(
          controller: _date,
          label: 'New date',
          readOnly: true,
          suffix: IconButton(
            tooltip: 'Pick new date',
            onPressed: _pickDate,
            icon: const Icon(Icons.calendar_today_outlined, size: 18),
          ),
        ),
        const SizedBox(height: 10),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: CampusTimeField(
                controller: _start,
                label: 'Start time',
                onChanged: _edited,
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: CampusTimeField(
                controller: _end,
                label: 'End time',
                onChanged: _edited,
              ),
            ),
          ],
        ),
        const SizedBox(height: 10),
        RoomPickerField(
          key: const ValueKey('reschedule-room'),
          label: 'Room',
          value: _roomValue,
          onChanged: (value) => setState(() {
            _roomValue = value;
            _failure = null;
          }),
          onAvailabilityChange: (info) =>
              setState(() => _roomAvailability = info),
          date: _date.text,
          startTime: _start.text,
          endTime: _end.text,
          excludeSectionId: widget.session.sectionId,
        ),
        const SizedBox(height: 14),
        FormProblems(problems: [?(_failure ?? problem)]),
        CampusButton(
          key: const ValueKey<String>('reschedule-save'),
          label: 'Reschedule',
          icon: Icons.edit_calendar_outlined,
          loading: _saving,
          onPressed: _saving || !_changed || _problem != null ? null : _save,
        ),
        const SizedBox(height: 8),
        CampusButton(
          label: 'Cancel',
          variant: CampusButtonVariant.outline,
          onPressed: _saving ? null : () => Navigator.of(context).pop(),
        ),
      ],
    );
  }
}
