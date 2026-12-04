import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:share_plus/share_plus.dart';

import '../../../../core/api/api_models.dart';
import '../../../../core/api/api_providers.dart';
import '../../../../core/network/api_error.dart';
import '../../../../core/providers/session_provider.dart';
import '../../../../core/theme/brand_theme.dart';
import '../../../../core/utils/display_format.dart';
import '../../../../core/utils/tamper_check.dart';
import '../../../../core/widgets/campus_button.dart';
import '../../../../core/widgets/page_parts.dart';

/// The attendance tamper check ("ledger verify" in code), in plain words:
/// what it does, when it last ran and by whom, and for a failure which class
/// and student, what to do, and a report to pass on. Same wording as the
/// website (`shared/src/constants/tamper-check.ts`).
class TamperCheckCard extends ConsumerStatefulWidget {
  const TamperCheckCard({super.key, this.onChecked});

  /// Called after a check finishes, so the list can show the new entry.
  final VoidCallback? onChecked;

  @override
  ConsumerState<TamperCheckCard> createState() => _TamperCheckCardState();
}

class _TamperCheckCardState extends ConsumerState<TamperCheckCard> {
  LedgerLastCheck? _last;
  bool _lastLoaded = false;
  bool _running = false;
  bool _fresh = false;
  bool _howOpen = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadLast();
  }

  Future<void> _loadLast() async {
    try {
      final last = await ref.read(auditApiProvider).getLastLedgerCheck();
      if (mounted) setState(() => _last = last);
    } catch (_) {
      // The card still works without it; the line says it is unknown.
    } finally {
      if (mounted) setState(() => _lastLoaded = true);
    }
  }

  Future<void> _run() async {
    setState(() {
      _running = true;
      _error = null;
    });
    try {
      final result = await ref.read(auditApiProvider).verifyLedger();
      if (!mounted) return;
      final name = ref.read(sessionProvider).user?.fullName;
      setState(() {
        _last = LedgerLastCheck(
          checkedAt:
              result.checkedAt ?? DateTime.now().toUtc().toIso8601String(),
          checkedByName: name,
          result: result,
        );
        _fresh = true;
      });
      widget.onChecked?.call();
    } catch (error) {
      if (!mounted) return;
      setState(
        () => _error = error is ApiRequestError ? error.message : '$error',
      );
    } finally {
      if (mounted) setState(() => _running = false);
    }
  }

  Future<void> _share() async {
    final last = _last;
    if (last == null) return;
    final result = last.result;
    final report = tamperCheckReport(
      result.checkedAt == null
          ? LedgerVerifyResult(
              verified: result.verified,
              status: result.status,
              recordsChecked: result.recordsChecked,
              sessionsChecked: result.sessionsChecked,
              unhashedRecords: result.unhashedRecords,
              lastAnchorDate: result.lastAnchorDate,
              brokenAt: result.brokenAt,
              checkedAt: last.checkedAt,
              durationMs: result.durationMs,
            )
          : result,
      checkedBy: last.checkedByName,
    );
    await SharePlus.instance.share(
      ShareParams(text: report, subject: 'PolyCheck tamper check'),
    );
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final last = _last;
    final result = last?.result;
    final status = result == null ? null : tamperStatusOf(result);
    final checkedAt = last == null ? null : DateTime.tryParse(last.checkedAt);
    final stale =
        checkedAt != null &&
        DateTime.now().toUtc().difference(checkedAt.toUtc()).inHours >=
            tamperCheckStaleHours;
    // A stored failure stays on screen: it is evidence until someone checks
    // again.
    final showResult = result != null && (_fresh || status == 'broken');

    return TitledPanel(
      key: const ValueKey('tamper-check-card'),
      title: tamperCheckTitle,
      description: tamperCheckSummary,
      icon: Icons.shield_outlined,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Text(
            !_lastLoaded
                ? 'Looking up the last check…'
                : last == null
                ? 'The records have never been checked. Run the check once to start a record of it.'
                : 'Last checked ${formatDateTime(last.checkedAt)}'
                      '${last.checkedByName == null ? '' : ' by ${last.checkedByName}'}'
                      '${result == null ? '' : ' · ${_verdictLine(result)}'}',
            key: const ValueKey('tamper-last-check'),
            style: text.bodyMedium,
          ),
          if (stale && !_running)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                'The last check was more than a day ago. Run it again to be sure nothing changed since.',
                style: text.bodySmall?.copyWith(
                  color: Colors.orange.shade800,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          const SizedBox(height: 10),
          CampusButton(
            key: const ValueKey('tamper-check-run'),
            label: _running ? 'Checking…' : tamperCheckButton,
            icon: Icons.shield_outlined,
            loading: _running,
            onPressed: _running ? null : _run,
          ),
          if (_running) ...<Widget>[
            const SizedBox(height: 8),
            Text(
              'Opening every attendance record and testing its seal. With many classes this can take a minute; nothing is changed.',
              style: text.bodySmall?.copyWith(color: tokens.muted),
            ),
            const SizedBox(height: 6),
            LinearProgressIndicator(
              minHeight: 3,
              color: tokens.maroon,
              backgroundColor: tokens.borderSubtle,
            ),
          ],
          if (!_running && showResult) ...<Widget>[
            const SizedBox(height: 10),
            _ResultBox(result: result, onShare: _share),
          ],
          if (_error != null) ...<Widget>[
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: const Color(0xFFB91C1C).withValues(alpha: 0.08),
                border: Border.all(color: const Color(0xFFB91C1C)),
              ),
              child: Text(
                'The check could not finish: $_error',
                style: text.bodySmall?.copyWith(color: const Color(0xFFB91C1C)),
              ),
            ),
          ],
          const SizedBox(height: 6),
          InkWell(
            key: const ValueKey('tamper-how'),
            onTap: () => setState(() => _howOpen = !_howOpen),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: Row(
                children: <Widget>[
                  Expanded(
                    child: Text(
                      'How does this work?',
                      style: text.bodyMedium?.copyWith(
                        color: tokens.isDark ? tokens.gold : tokens.maroon,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  Icon(
                    _howOpen ? Icons.expand_less : Icons.expand_more,
                    color: tokens.isDark ? tokens.gold : tokens.maroon,
                  ),
                ],
              ),
            ),
          ),
          if (_howOpen)
            for (final paragraph in tamperCheckHow)
              Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: Text(paragraph, style: text.bodySmall),
              ),
        ],
      ),
    );
  }
}

String _verdictLine(LedgerVerifyResult result) {
  switch (tamperStatusOf(result)) {
    case 'verified':
      return '${tamperCount(result.recordsChecked)} records intact';
    case 'broken':
      return 'a changed or deleted record was found';
    default:
      return result.unhashedRecords > 0
          ? 'no protected records yet'
          : 'nothing to check yet';
  }
}

class _ResultBox extends StatelessWidget {
  const _ResultBox({required this.result, required this.onShare});

  final LedgerVerifyResult result;
  final VoidCallback onShare;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final status = tamperStatusOf(result);
    const alarm = Color(0xFFB91C1C);
    final good = Colors.green.shade800;

    final (
      Color border,
      Color background,
      Color foreground,
      IconData icon,
    ) = switch (status) {
      'verified' => (
        good,
        good.withValues(alpha: 0.08),
        good,
        Icons.check_circle_outline,
      ),
      'broken' => (
        alarm,
        alarm.withValues(alpha: 0.08),
        alarm,
        Icons.warning_amber_rounded,
      ),
      _ => (
        tokens.borderSubtle,
        tokens.campus,
        tokens.onSurface,
        Icons.info_outline,
      ),
    };

    final body = <Widget>[
      Text(
        tamperResultTitle(result),
        style: text.bodyMedium?.copyWith(
          color: foreground,
          fontWeight: FontWeight.w700,
        ),
      ),
    ];

    if (status == 'verified') {
      final took = result.durationMs == null
          ? ''
          : ' Took ${(result.durationMs! / 1000).toStringAsFixed(1)} s.';
      body.add(
        Text(
          '${tamperCount(result.recordsChecked)} records in '
          '${tamperCount(result.sessionsChecked)} classes were checked, and none was changed or deleted after it was saved.$took',
          style: text.bodySmall,
        ),
      );
      if (result.unhashedRecords > 0) {
        body.add(
          Text(
            '${tamperCount(result.unhashedRecords)} older '
            '${result.unhashedRecords == 1 ? 'record was' : 'records were'} saved before tamper protection began and could not be checked.',
            style: text.bodySmall?.copyWith(color: tokens.muted),
          ),
        );
      }
    } else if (status == 'broken') {
      final broken = result.brokenAt;
      final details = broken?.details;
      body.add(Text(tamperBreakReason(broken?.reason), style: text.bodySmall));
      final subject = <String?>[
        details?.subjectCode,
        details?.subjectName,
      ].whereType<String>().join(' ');
      final facts = <(String, String)>[
        if (subject.isNotEmpty) ('Subject', subject),
        if (details?.sectionName != null) ('Section', details!.sectionName!),
        if (details?.sessionDate != null)
          (
            'Class',
            '${formatDisplayDate(details!.sessionDate)}'
                '${details.startTime == null ? '' : ', ${formatClockTime(details.startTime)}'}',
          ),
        if (details?.studentName != null)
          (
            'Student',
            '${details!.studentName}'
                '${details.studentNumber == null ? '' : ' (${details.studentNumber})'}',
          ),
      ];
      if (facts.isNotEmpty) {
        body.add(const SizedBox(height: 6));
        for (final (label, value) in facts) {
          body.add(
            Text.rich(
              TextSpan(
                children: <InlineSpan>[
                  TextSpan(
                    text: '$label  ',
                    style: TextStyle(color: foreground),
                  ),
                  TextSpan(
                    text: value,
                    style: const TextStyle(fontWeight: FontWeight.w600),
                  ),
                ],
              ),
              style: text.bodySmall,
            ),
          );
        }
      }
      body
        ..add(const SizedBox(height: 6))
        ..add(
          Text(
            tamperBrokenGuidance,
            style: text.bodySmall?.copyWith(fontWeight: FontWeight.w600),
          ),
        )
        ..add(
          Text(
            'The check stops at the first problem, so there may be more. '
            '${tamperCount(result.recordsChecked)} records were fine before it.',
            style: text.labelSmall?.copyWith(color: tokens.muted),
          ),
        )
        ..add(const SizedBox(height: 8))
        ..add(
          CampusButton(
            key: const ValueKey('tamper-share-report'),
            label: 'Share report',
            icon: Icons.ios_share,
            variant: CampusButtonVariant.destructive,
            height: 42,
            onPressed: onShare,
          ),
        );
      if (broken != null) {
        body.add(
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: SelectableText(
              'Record ${broken.recordId.isEmpty ? 'unknown' : broken.recordId} · '
              'Class ${broken.sessionId.isEmpty ? 'unknown' : broken.sessionId}',
              style: text.labelSmall?.copyWith(color: tokens.muted),
            ),
          ),
        );
      }
    } else {
      body.add(
        Text(
          result.unhashedRecords > 0
              ? '${tamperCount(result.unhashedRecords)} '
                    '${result.unhashedRecords == 1 ? 'record' : 'records'}: $tamperUnprotected'
              : tamperNothingYet,
          style: text.bodySmall,
        ),
      );
    }

    return Container(
      key: const ValueKey('ledger-verify-result'),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: background,
        border: Border.all(color: border),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Icon(icon, size: 20, color: foreground),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: body,
            ),
          ),
        ],
      ),
    );
  }
}
