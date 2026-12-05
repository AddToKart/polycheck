import 'package:flutter/material.dart';

import '../../../../core/polycheck_core.dart';
import '../../data/teacher_signing_key.dart';
import 'faculty_shell.dart';

class InPersonQrSettings {
  const InPersonQrSettings({
    required this.validityMinutes,
    required this.gracePeriodMinutes,
    this.allowCodeEntry = false,
  });

  final int validityMinutes;
  final int gracePeriodMinutes;

  /// Students may type or upload the code instead of scanning it live.
  final bool allowCodeEntry;
}

Future<InPersonQrSettings?> showInPersonQrDialog(
  BuildContext context, {
  required int initialValidity,
  required int initialGrace,
  required bool regenerating,

  /// False when the school switched typed and uploaded codes off for everyone.
  bool codeEntryAvailable = true,

  /// The school's handbook timing; when locked, only its values are offered.
  SchoolQrTiming school = const SchoolQrTiming(),
}) {
  return showDialog<InPersonQrSettings>(
    context: context,
    builder: (dialogContext) => _InPersonQrDialog(
      initialValidity: school.locked ? school.validityMinutes : initialValidity,
      initialGrace: school.locked ? school.graceMinutes : initialGrace,
      regenerating: regenerating,
      codeEntryAvailable: codeEntryAvailable,
      school: school,
    ),
  );
}

class _InPersonQrDialog extends StatefulWidget {
  const _InPersonQrDialog({
    required this.initialValidity,
    required this.initialGrace,
    required this.regenerating,
    required this.codeEntryAvailable,
    required this.school,
  });

  final int initialValidity;
  final int initialGrace;
  final bool regenerating;
  final bool codeEntryAvailable;
  final SchoolQrTiming school;

  @override
  State<_InPersonQrDialog> createState() => _InPersonQrDialogState();
}

class _InPersonQrDialogState extends State<_InPersonQrDialog> {
  late final List<int> _validityChoices = widget.school.locked
      ? [widget.school.validityMinutes]
      : withMinuteChoice(
          qrValidityMinuteChoices,
          widget.school.validityMinutes,
        );
  late final List<int> _graceChoices = widget.school.locked
      ? [widget.school.graceMinutes]
      : withMinuteChoice(qrGraceMinuteChoices, widget.school.graceMinutes);
  late int _validity = nearestMinuteChoice(
    widget.initialValidity,
    _validityChoices,
  );
  late int _grace = nearestMinuteChoice(widget.initialGrace, _graceChoices);
  bool _allowCodeEntry = false;

  void _submit() {
    Navigator.of(context).pop(
      InPersonQrSettings(
        validityMinutes: _validity,
        gracePeriodMinutes: _grace,
        allowCodeEntry: _allowCodeEntry && widget.codeEntryAvailable,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return CampusDialog(
      title: widget.regenerating ? 'Regenerate QR' : 'Start class',
      description:
          'Within the grace period students are present. After it, scans '
          'count as late until the absent time; then the rest are absent.',
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        TextButton(
          onPressed: _submit,
          child: Text(widget.regenerating ? 'Regenerate' : 'Start class'),
        ),
      ],
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (widget.school.locked) ...[
            const Text(schoolTimingNote),
            const SizedBox(height: 10),
          ],
          MinuteChoices(
            label: 'Grace period',
            keyPrefix: 'qr-validity',
            hint:
                'Counted from when you start the QR. Students who scan within '
                'this time are present.',
            choices: _validityChoices,
            value: _validity,
            onChanged: (minutes) => setState(() => _validity = minutes),
          ),
          const SizedBox(height: 14),
          MinuteChoices(
            label: 'Considered absent after',
            keyPrefix: 'qr-grace',
            hint:
                'Counted after the grace period. Scans until then are late; '
                'after it students are absent.',
            choices: _graceChoices,
            value: _grace,
            onChanged: (minutes) => setState(() => _grace = minutes),
          ),
          if (widget.codeEntryAvailable) ...[
            const SizedBox(height: 12),
            SwitchListTile(
              key: const ValueKey<String>('allow-code-entry'),
              contentPadding: EdgeInsets.zero,
              title: const Text('Let students type or upload the code'),
              subtitle: const Text(
                'Off: students must scan the QR on the screen with the '
                'camera. On: they can also paste the class code or upload a '
                'QR photo (they still need to be in the class area).',
              ),
              value: _allowCodeEntry,
              onChanged: (value) => setState(() => _allowCodeEntry = value),
            ),
          ],
        ],
      ),
    );
  }
}

class CheckpointQrSettings {
  const CheckpointQrSettings({
    required this.validitySeconds,
    required this.graceMinutes,
    required this.pinRequired,
    this.pin,
  });

  final int validitySeconds;
  final int graceMinutes;
  final bool pinRequired;
  final String? pin;
}

Future<CheckpointQrSettings?> showCheckpointQrDialog(
  BuildContext context, {
  required bool isStart,
  required bool regenerating,
  required int initialValiditySeconds,
  required int initialGraceMinutes,
  String? rememberedPin,
  SchoolQrTiming school = const SchoolQrTiming(),
}) {
  return showDialog<CheckpointQrSettings>(
    context: context,
    builder: (dialogContext) => _CheckpointQrDialog(
      isStart: isStart,
      regenerating: regenerating,
      initialValiditySeconds: school.locked
          ? school.onlineMinutes * 60
          : initialValiditySeconds,
      initialGraceMinutes: school.locked
          ? school.onlineGraceMinutes
          : initialGraceMinutes,
      rememberedPin: rememberedPin,
      school: school,
    ),
  );
}

class _CheckpointQrDialog extends StatefulWidget {
  const _CheckpointQrDialog({
    required this.isStart,
    required this.regenerating,
    required this.initialValiditySeconds,
    required this.initialGraceMinutes,
    required this.school,
    this.rememberedPin,
  });

  final bool isStart;
  final bool regenerating;
  final int initialValiditySeconds;
  final int initialGraceMinutes;
  final String? rememberedPin;
  final SchoolQrTiming school;

  @override
  State<_CheckpointQrDialog> createState() => _CheckpointQrDialogState();
}

class _CheckpointQrDialogState extends State<_CheckpointQrDialog> {
  late final List<int> _timerChoices = widget.school.locked
      ? [widget.school.onlineMinutes]
      : withMinuteChoice(
          onlineCheckpointMinuteChoices,
          widget.school.onlineMinutes,
        );
  late final List<int> _graceChoices = widget.school.locked
      ? [widget.school.onlineGraceMinutes]
      : withMinuteChoice(
          onlineStartGraceMinuteChoices,
          widget.school.onlineGraceMinutes,
        );
  late int _timerMinutes = nearestMinuteChoice(
    widget.initialValiditySeconds / 60,
    _timerChoices,
  );
  late int _grace = nearestMinuteChoice(
    widget.initialGraceMinutes,
    _graceChoices,
  );
  late final TextEditingController _pin = TextEditingController(
    text: (widget.regenerating ? widget.rememberedPin : null) ?? '',
  );
  bool _pinRequired = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _pinRequired =
        widget.regenerating && (widget.rememberedPin ?? '').isNotEmpty;
  }

  @override
  void dispose() {
    _pin.dispose();
    super.dispose();
  }

  void _submit() {
    final pin = _pin.text.trim();
    if (_pinRequired && !isValidPinFormat(pin)) {
      setState(() => _error = 'The meeting PIN must be 2–4 digits.');
      return;
    }
    Navigator.of(context).pop(
      CheckpointQrSettings(
        validitySeconds: _timerMinutes * 60,
        graceMinutes: widget.isStart ? _grace : 0,
        pinRequired: _pinRequired,
        pin: _pinRequired ? pin : null,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    return CampusDialog(
      title: widget.regenerating
          ? 'Regenerate ${widget.isStart ? 'start' : 'end'} QR'
          : widget.isStart
          ? 'Start class'
          : 'Generate end QR',
      description: widget.isStart
          ? 'Students scan this when the online class starts. It stays open '
                'for the time you pick, with an optional late window.'
          : 'Students scan this when you finish teaching. Anyone who misses '
                'either QR code is marked absent.',
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        TextButton(
          onPressed: _submit,
          child: Text(
            widget.regenerating
                ? 'Regenerate'
                : widget.isStart
                ? 'Start class'
                : 'Generate',
          ),
        ),
      ],
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (widget.school.locked) ...[
            const Text(schoolTimingNote),
            const SizedBox(height: 10),
          ],
          MinuteChoices(
            label: 'QR timer',
            keyPrefix: 'checkpoint-timer',
            hint: 'The QR code stays open this long, counting down on screen.',
            choices: _timerChoices,
            value: _timerMinutes,
            onChanged: (minutes) => setState(() => _timerMinutes = minutes),
          ),
          if (widget.isStart) ...[
            const SizedBox(height: 14),
            MinuteChoices(
              label: 'Considered absent after',
              keyPrefix: 'checkpoint-grace',
              hint:
                  'Optional, counted after the QR timer. Scans until then are '
                  'late; after it students are absent.',
              choices: _graceChoices,
              value: _grace,
              onChanged: (minutes) => setState(() => _grace = minutes),
            ),
          ],
          const SizedBox(height: 8),
          CheckboxListTile(
            contentPadding: EdgeInsets.zero,
            dense: true,
            controlAffinity: ListTileControlAffinity.leading,
            value: _pinRequired,
            onChanged: (value) => setState(() {
              _pinRequired = value ?? false;
              if (!_pinRequired) _pin.clear();
            }),
            title: const Text('Require a meeting PIN'),
          ),
          if (_pinRequired) ...[
            Row(
              children: [
                Expanded(
                  child: CampusTextField(
                    controller: _pin,
                    label: 'PIN (2–4 digits)',
                    keyboardType: TextInputType.number,
                    inputFormatters: wholeNumberFormatters(4),
                    onChanged: (_) => setState(() {}),
                  ),
                ),
                const SizedBox(width: 8),
                OutlinedButton(
                  onPressed: () => setState(() {
                    _pin.text = generateMeetingPin(3);
                  }),
                  style: OutlinedButton.styleFrom(
                    minimumSize: const Size(0, 46),
                  ),
                  child: const Text('Random'),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              'Announce the PIN aloud in the meeting. Screenshots cannot carry '
              'audio, so forwarded QR images stay unusable.',
              style: Theme.of(
                context,
              ).textTheme.bodySmall?.copyWith(color: tokens.muted),
            ),
          ],
          if (_error != null) ...[
            const SizedBox(height: 10),
            Text(
              _error!,
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: Theme.of(context).colorScheme.error,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// End-session confirmation with the authoritative roster summary.
Future<bool> confirmEndSession(
  BuildContext context, {
  required bool online,
  required int present,
  required int late,
  required int absent,
  required int pendingCount,
}) async {
  return showFacultyConfirm(
    context,
    title: 'End this session?',
    message: online
        ? 'Attendance closes now. Students who scanned both QR codes keep '
              'present or late; anyone who missed one becomes Absent. (If you '
              'never opened the end-of-class QR, the start scan alone counts.) '
              '($present present · $late late · $absent absent · '
              '$pendingCount pending)'
        : 'Attendance closes now. Pending scans become Absent and no further '
              'QR is valid. ($present present · $late late · $absent absent · '
              '$pendingCount pending)',
    confirmLabel: 'End session',
    destructive: true,
  );
}
