/// The "right now" card: the class that is running, or the one that comes next, with the one
/// button that matters. The same rules as the website's card.
library;

import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../theme/brand_theme.dart';
import '../utils/display_format.dart';
import 'lively.dart';

enum SpotlightState { running, waiting, done }

class SpotlightClass {
  const SpotlightClass({
    required this.id,
    required this.title,
    required this.detail,
    required this.startTime,
    required this.endTime,
    required this.state,
    this.room,
    this.settled,
  });

  final String id;
  final String title;
  final String detail;
  final String? room;

  /// `HH:mm`.
  final String startTime;
  final String endTime;
  final SpotlightState state;

  /// What is already settled for the reader, such as "You are marked Present".
  final String? settled;
}

int _minutesOf(String time) {
  final parts = time.split(':');
  final hours = int.tryParse(parts.first) ?? 0;
  final minutes = parts.length > 1 ? int.tryParse(parts[1]) ?? 0 : 0;
  return hours * 60 + minutes;
}

/// Minutes since midnight on campus (UTC+8), from a trusted instant.
int campusMinutesOf(DateTime instant) {
  final campus = instant.toUtc().add(const Duration(hours: 8));
  return campus.hour * 60 + campus.minute;
}

String spanWords(int minutes) {
  if (minutes < 60) return '$minutes min';
  final hours = minutes ~/ 60;
  final rest = minutes % 60;
  return rest == 0 ? '$hours hr' : '$hours hr $rest min';
}

class Spotlight {
  const Spotlight._(this.item, this.running, this.note, this.progress);

  /// Null when nothing is left today.
  final SpotlightClass? item;
  final bool running;
  final String note;

  /// 0 to 1, for a running class.
  final double progress;
}

/// The one class worth looking at right now.
Spotlight pickSpotlight(List<SpotlightClass> classes, int now) {
  final ordered = [...classes]
    ..sort((a, b) => a.startTime.compareTo(b.startTime));
  for (final item in ordered) {
    if (item.state != SpotlightState.running) continue;
    final start = _minutesOf(item.startTime);
    final length = math.max(1, _minutesOf(item.endTime) - start);
    final left = start + length - now;
    return Spotlight._(
      item,
      true,
      left > 0
          ? '${spanWords(left)} left of class time'
          : 'Class time is over and attendance is still open',
      ((now - start) / length).clamp(0, 1).toDouble(),
    );
  }
  for (final item in ordered) {
    // A class whose time has passed without starting is no longer "next".
    if (item.state != SpotlightState.waiting ||
        _minutesOf(item.endTime) <= now) {
      continue;
    }
    final wait = _minutesOf(item.startTime) - now;
    return Spotlight._(
      item,
      false,
      wait > 0 ? 'Starts in ${spanWords(wait)}' : 'Class time has begun',
      0,
    );
  }
  return const Spotlight._(null, false, '', 0);
}

class NowCard extends StatefulWidget {
  const NowCard({
    super.key,
    required this.classes,
    required this.nowMinutes,
    required this.runningAction,
    required this.nextAction,
    required this.onOpen,
  });

  final List<SpotlightClass> classes;

  /// Campus minutes since midnight, read from the trusted clock.
  final int Function() nowMinutes;
  final String runningAction;
  final String nextAction;
  final void Function(SpotlightClass item) onOpen;

  @override
  State<NowCard> createState() => _NowCardState();
}

class _NowCardState extends State<NowCard> {
  Timer? _tick;

  @override
  void initState() {
    super.initState();
    _tick = Timer.periodic(const Duration(seconds: 30), (_) {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    // A day with no classes already has its own empty state below.
    if (widget.classes.isEmpty) return const SizedBox.shrink();
    final spot = pickSpotlight(widget.classes, widget.nowMinutes());
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final item = spot.item;

    if (item == null) {
      return Container(
        key: const ValueKey<String>('now-card-done'),
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: tokens.surface,
          border: Border.all(color: tokens.borderSubtle),
        ),
        child: Row(
          children: [
            Container(
              width: 42,
              height: 42,
              color: tokens.maroon,
              child: Icon(Icons.done_all, color: tokens.gold, size: 22),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                'No more classes today',
                style: text.titleSmall?.copyWith(fontWeight: FontWeight.w700),
              ),
            ),
          ],
        ),
      );
    }

    final soft = Colors.white.withValues(alpha: 0.85);
    return DecoratedBox(
      key: const ValueKey<String>('now-card'),
      position: DecorationPosition.foreground,
      decoration: BoxDecoration(
        border: Border(bottom: BorderSide(color: tokens.gold, width: 3)),
      ),
      child: DecoratedBox(
        decoration: BoxDecoration(
          gradient: LinearGradient(
            colors: [tokens.deepMaroon, tokens.maroon],
            stops: const [0.25, 1],
          ),
        ),
        child: ClipRect(
          child: Stack(
            children: [
              const Positioned(
                right: -50,
                top: -60,
                child: FinderMark(size: 190),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(14, 12, 14, 15),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        if (spot.running)
                          LiveDot(color: tokens.gold)
                        else
                          Icon(Icons.schedule, size: 14, color: tokens.gold),
                        const SizedBox(width: 8),
                        Text(
                          spot.running ? 'HAPPENING NOW' : 'UP NEXT',
                          style: text.labelSmall?.copyWith(
                            color: tokens.gold,
                            fontWeight: FontWeight.w700,
                            letterSpacing: 1.6,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      item.title,
                      style: text.titleLarge?.copyWith(
                        color: Colors.white,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      [
                        item.detail,
                        if ((item.room ?? '').isNotEmpty) item.room!,
                      ].where((part) => part.isNotEmpty).join(' · '),
                      style: text.bodySmall?.copyWith(color: soft),
                    ),
                    Text(
                      formatTimeRange(item.startTime, item.endTime),
                      style: text.bodySmall?.copyWith(
                        color: Colors.white,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 10),
                    Text(
                      spot.note,
                      style: text.bodyMedium?.copyWith(
                        color: Colors.white,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    if (spot.running) ...[
                      const SizedBox(height: 8),
                      RateMeter(
                        rate: spot.progress * 100,
                        height: 5,
                        fill: tokens.gold,
                        track: Colors.white.withValues(alpha: 0.2),
                      ),
                    ],
                    const SizedBox(height: 12),
                    if (item.settled != null)
                      Container(
                        color: tokens.gold,
                        padding: const EdgeInsets.all(12),
                        child: Text(
                          item.settled!,
                          textAlign: TextAlign.center,
                          style: text.labelLarge?.copyWith(
                            color: tokens.deepMaroon,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      )
                    else
                      FilledButton.icon(
                        key: const ValueKey<String>('now-card-action'),
                        style: FilledButton.styleFrom(
                          backgroundColor: tokens.gold,
                          foregroundColor: tokens.deepMaroon,
                          shape: const RoundedRectangleBorder(),
                          minimumSize: const Size.fromHeight(46),
                        ),
                        onPressed: () => widget.onOpen(item),
                        iconAlignment: IconAlignment.end,
                        icon: const Icon(Icons.arrow_forward, size: 18),
                        label: Text(
                          spot.running
                              ? widget.runningAction
                              : widget.nextAction,
                        ),
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
