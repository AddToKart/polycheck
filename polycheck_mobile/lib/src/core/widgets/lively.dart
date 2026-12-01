/// The small visual pieces that give screens something to hold on to, matching the website:
/// the nested-square motif, a live pulse, calendar and subject tiles, initials, rate meters,
/// figures that count up and content that eases in. Every movement ends by itself and stays
/// still when the device asks for reduced motion.
library;

import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../theme/brand_theme.dart';

bool _still(BuildContext context) =>
    MediaQuery.maybeDisableAnimationsOf(context) ?? false;

/// Nested squares, like the corner marks of the attendance QR code.
class FinderPainter extends CustomPainter {
  const FinderPainter(this.color, {this.strength = 1});

  final Color color;
  final double strength;

  @override
  void paint(Canvas canvas, Size size) {
    final center = size.center(Offset.zero);
    final side = size.shortestSide;
    canvas
      ..save()
      ..translate(center.dx, center.dy)
      ..rotate(math.pi / 4);
    void square(double scale, double alpha, {bool fill = false}) {
      final rect = Rect.fromCenter(
        center: Offset.zero,
        width: side * scale,
        height: side * scale,
      );
      canvas.drawRect(
        rect,
        Paint()
          ..style = fill ? PaintingStyle.fill : PaintingStyle.stroke
          ..strokeWidth = 1
          ..color = color.withValues(alpha: math.min(1, alpha * strength)),
      );
    }

    square(1, 0.16);
    square(0.72, 0.22);
    square(0.42, 0.07, fill: true);
    square(0.42, 0.3);
    canvas.restore();
  }

  @override
  bool shouldRepaint(FinderPainter oldDelegate) =>
      oldDelegate.color != color || oldDelegate.strength != strength;
}

/// The motif as a widget. Decoration only.
class FinderMark extends StatelessWidget {
  const FinderMark({super.key, this.size = 120, this.color, this.strength = 1});

  final double size;
  final Color? color;
  final double strength;

  @override
  Widget build(BuildContext context) => ExcludeSemantics(
    child: CustomPaint(
      size: Size.square(size),
      painter: FinderPainter(
        color ?? BrandTheme.of(context).gold,
        strength: strength,
      ),
    ),
  );
}

/// A square dot that ripples a few times: something is happening now.
class LiveDot extends StatefulWidget {
  const LiveDot({super.key, this.color, this.size = 8});

  final Color? color;
  final double size;

  @override
  State<LiveDot> createState() => _LiveDotState();
}

class _LiveDotState extends State<LiveDot> with SingleTickerProviderStateMixin {
  static const int _ripples = 4;

  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1500),
  );
  int _done = 0;

  @override
  void initState() {
    super.initState();
    _controller.addStatusListener((status) {
      if (status != AnimationStatus.completed) return;
      _done += 1;
      if (_done < _ripples && mounted) _controller.forward(from: 0);
    });
    _controller.forward();
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final color = widget.color ?? const Color(0xFF059669);
    final dot = Container(
      width: widget.size,
      height: widget.size,
      color: color,
    );
    if (_still(context)) return ExcludeSemantics(child: dot);
    return ExcludeSemantics(
      child: SizedBox.square(
        dimension: widget.size,
        child: Stack(
          clipBehavior: Clip.none,
          children: [
            AnimatedBuilder(
              animation: _controller,
              builder: (context, child) => Transform.scale(
                scale: 1 + _controller.value * 1.5,
                child: Opacity(
                  opacity: (0.7 * (1 - _controller.value)).clamp(0, 1),
                  child: child,
                ),
              ),
              child: dot,
            ),
            dot,
          ],
        ),
      ),
    );
  }
}

final RegExp _titles = RegExp(
  r'^(prof|dr|engr|atty|mr|mrs|ms|sir)\.?$',
  caseSensitive: false,
);

String initialsOf(String name) {
  final words = name
      .trim()
      .split(RegExp(r'\s+'))
      .where((word) => word.isNotEmpty && !_titles.hasMatch(word))
      .take(2);
  final initials = words.map((word) => word[0].toUpperCase()).join();
  return initials.isEmpty ? '?' : initials;
}

/// The same name or code always gets the same tone.
int toneIndex(String key, int tones) {
  var hash = 0;
  for (final unit in key.codeUnits) {
    hash = (hash * 31 + unit) & 0x7fffffff;
  }
  return hash % tones;
}

(Color, Color) _toneOf(String key) {
  const tones = <(Color, Color)>[
    (Color(0xFF7B1113), Color(0xFFFFDF00)),
    (Color(0xFF4A0A0B), Color(0xFFFFDF00)),
    (Color(0xFFFFDF00), Color(0xFF4A0A0B)),
    (Color(0xFF9B2C2E), Color(0xFFFFFFFF)),
    (Color(0xFF2B1214), Color(0xFFFFDF00)),
  ];
  return tones[toneIndex(key, tones.length)];
}

/// A person's initials in a square.
class NameMonogram extends StatelessWidget {
  const NameMonogram(this.name, {super.key, this.size = 40});

  final String name;
  final double size;

  @override
  Widget build(BuildContext context) {
    final (background, foreground) = _toneOf(name);
    return ExcludeSemantics(
      child: Container(
        width: size,
        height: size,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: background,
          border: Border.all(
            color: BrandTheme.of(context).gold.withValues(alpha: 0.35),
          ),
        ),
        child: Text(
          initialsOf(name),
          textScaler: TextScaler.noScaling,
          style: Theme.of(context).textTheme.titleSmall?.copyWith(
            color: foreground,
            fontWeight: FontWeight.w700,
            fontSize: size * 0.34,
          ),
        ),
      ),
    );
  }
}

/// A subject code stacked in a square, such as CCIS over 3104.
class CodeTile extends StatelessWidget {
  const CodeTile(this.code, {super.key, this.size = 48});

  final String code;
  final double size;

  @override
  Widget build(BuildContext context) {
    final parts = code.trim().split(RegExp(r'[\s-]+'));
    final top = parts.length > 1
        ? parts.sublist(0, parts.length - 1).join(' ')
        : '';
    final bottom = parts.isEmpty ? code : parts.last;
    final (background, foreground) = toneIndex(code, 2) == 0
        ? (const Color(0xFF7B1113), const Color(0xFFFFDF00))
        : (const Color(0xFF4A0A0B), const Color(0xFFFFDF00));
    String cut(String value) =>
        value.length > 6 ? value.substring(0, 6) : value;
    final text = Theme.of(context).textTheme;
    return ExcludeSemantics(
      child: Container(
        width: size,
        height: size,
        color: background,
        padding: const EdgeInsets.all(3),
        child: FittedBox(
          fit: BoxFit.scaleDown,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (top.isNotEmpty)
                Text(
                  cut(top).toUpperCase(),
                  textScaler: TextScaler.noScaling,
                  style: text.labelSmall?.copyWith(
                    color: foreground.withValues(alpha: 0.8),
                    fontSize: 9,
                    letterSpacing: 0.8,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              Text(
                cut(bottom),
                textScaler: TextScaler.noScaling,
                style: text.titleSmall?.copyWith(
                  color: foreground,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

const List<String> _months = [
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', //
  'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
];
const List<String> _weekdays = [
  'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN', //
];

/// A torn-off calendar page. It repeats a date written beside it, so screen readers skip it.
class DateTile extends StatelessWidget {
  const DateTile(this.date, {super.key, this.today = false});

  /// `YYYY-MM-DD`.
  final String date;
  final bool today;

  @override
  Widget build(BuildContext context) {
    final parsed = DateTime.tryParse(
      date.length >= 10 ? date.substring(0, 10) : date,
    );
    if (parsed == null) return const SizedBox.shrink();
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final ink = today ? tokens.deepMaroon : tokens.onSurface;
    Widget line(String value, TextStyle? style) =>
        Text(value, textScaler: TextScaler.noScaling, style: style);
    return ExcludeSemantics(
      child: Container(
        width: 46,
        decoration: BoxDecoration(
          color: today ? tokens.gold : tokens.surface,
          border: Border.all(
            color: today ? tokens.maroon : tokens.borderSubtle,
          ),
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: double.infinity,
              color: today ? tokens.deepMaroon : tokens.maroon,
              padding: const EdgeInsets.symmetric(vertical: 2),
              alignment: Alignment.center,
              child: line(
                _months[parsed.month - 1],
                text.labelSmall?.copyWith(
                  color: today ? tokens.gold : Colors.white,
                  fontSize: 9,
                  letterSpacing: 1.2,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
            line(
              '${parsed.day}',
              text.titleMedium?.copyWith(
                color: ink,
                fontWeight: FontWeight.w700,
                height: 1.25,
              ),
            ),
            line(
              _weekdays[parsed.weekday - 1],
              text.labelSmall?.copyWith(
                color: ink.withValues(alpha: 0.6),
                fontSize: 9,
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(height: 2),
          ],
        ),
      ),
    );
  }
}

/// How well something is attended. Below the required rate the bar turns amber, and a tick marks
/// where the requirement is.
class RateMeter extends StatelessWidget {
  const RateMeter({
    super.key,
    required this.rate,
    this.target,
    this.height = 6,
    this.fill,
    this.track,
    this.warn = false,
  });

  /// 0 to 100.
  final double rate;
  final double? target;
  final double height;
  final Color? fill;
  final Color? track;

  /// Draws the bar amber even without a required rate.
  final bool warn;

  static const Color amber = Color(0xFFE09A00);

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final clamped = rate.clamp(0, 100).toDouble();
    final below = warn || (target != null && rate < target!);
    final color = below
        ? amber
        : fill ?? (tokens.isDark ? tokens.gold : tokens.maroon);
    return ExcludeSemantics(
      child: SizedBox(
        height: height,
        child: LayoutBuilder(
          builder: (context, constraints) {
            final width = constraints.maxWidth;
            return Stack(
              clipBehavior: Clip.none,
              children: [
                Positioned.fill(
                  child: ColoredBox(color: track ?? tokens.borderSubtle),
                ),
                TweenAnimationBuilder<double>(
                  tween: Tween<double>(begin: 0, end: clamped / 100),
                  duration: _still(context)
                      ? Duration.zero
                      : const Duration(milliseconds: 700),
                  curve: Curves.easeOutCubic,
                  builder: (context, value, _) => Positioned(
                    left: 0,
                    top: 0,
                    bottom: 0,
                    width: width * value,
                    child: ColoredBox(color: color),
                  ),
                ),
                if (target != null)
                  Positioned(
                    // A meter squeezed to nothing must not throw.
                    left: (width * target! / 100 - 1).clamp(
                      0.0,
                      math.max(0.0, width - 2),
                    ),
                    top: -2,
                    bottom: -2,
                    width: 2,
                    child: ColoredBox(
                      color: tokens.onSurface.withValues(alpha: 0.7),
                    ),
                  ),
              ],
            );
          },
        ),
      ),
    );
  }
}

/// A square dial for the one rate a block is about.
class SquareGauge extends StatelessWidget {
  const SquareGauge({
    super.key,
    required this.rate,
    this.target,
    this.size = 96,
    this.caption,
  });

  final int? rate;
  final int? target;
  final double size;
  final String? caption;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final below = rate != null && target != null && rate! < target!;
    final color = below
        ? RateMeter.amber
        : (tokens.isDark ? tokens.gold : tokens.maroon);
    return Semantics(
      label: rate == null
          ? 'No attendance rate yet'
          : '$rate percent ${caption ?? ''}'.trim(),
      excludeSemantics: true,
      child: SizedBox.square(
        dimension: size,
        child: TweenAnimationBuilder<double>(
          tween: Tween<double>(begin: 0, end: (rate ?? 0).clamp(0, 100) / 100),
          duration: _still(context)
              ? Duration.zero
              : const Duration(milliseconds: 900),
          curve: Curves.easeOutCubic,
          builder: (context, value, child) => CustomPaint(
            painter: _GaugePainter(value, color, tokens.borderSubtle),
            child: child,
          ),
          child: Center(
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: FittedBox(
                fit: BoxFit.scaleDown,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      rate == null ? '—' : '$rate%',
                      style: text.titleLarge?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    if (caption != null)
                      Text(
                        caption!,
                        style: text.labelSmall?.copyWith(color: tokens.muted),
                      ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _GaugePainter extends CustomPainter {
  const _GaugePainter(this.progress, this.color, this.track);

  final double progress;
  final Color color;
  final Color track;

  @override
  void paint(Canvas canvas, Size size) {
    const stroke = 7.0;
    final rect = (Offset.zero & size).deflate(stroke / 2);
    final path = Path()..addRect(rect);
    final paint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke
      ..color = track;
    canvas.drawPath(path, paint);
    if (progress <= 0) return;
    for (final metric in path.computeMetrics()) {
      canvas.drawPath(
        metric.extractPath(0, metric.length * progress),
        paint..color = color,
      );
    }
  }

  @override
  bool shouldRepaint(_GaugePainter oldDelegate) =>
      oldDelegate.progress != progress || oldDelegate.color != color;
}

final RegExp _number = RegExp(r'^(\d{1,7})(\.\d+)?(%?)$');

/// A figure that counts up to its value. Anything that is not a number shows as it is.
class CountUpText extends StatelessWidget {
  const CountUpText(this.value, {super.key, this.style});

  final String value;
  final TextStyle? style;

  @override
  Widget build(BuildContext context) {
    final match = _number.firstMatch(value);
    if (match == null || _still(context)) return Text(value, style: style);
    final target = double.parse('${match.group(1)}${match.group(2) ?? ''}');
    final decimals = match.group(2) == null ? 0 : match.group(2)!.length - 1;
    final suffix = match.group(3) ?? '';
    return TweenAnimationBuilder<double>(
      tween: Tween<double>(begin: 0, end: target),
      duration: const Duration(milliseconds: 650),
      curve: Curves.easeOutCubic,
      builder: (context, current, _) => Text(
        current == target
            ? value
            : '${current.toStringAsFixed(decimals)}$suffix',
        style: style,
      ),
    );
  }
}

/// The bar a figure earns from its own value: "67%" or "3/8".
double? meterOf(String value) {
  final percent = RegExp(r'^(\d+(?:\.\d+)?)%$').firstMatch(value);
  if (percent != null) return double.parse(percent.group(1)!);
  final share = RegExp(r'^(\d+)\s*/\s*(\d+)$').firstMatch(value);
  if (share == null) return null;
  final whole = int.parse(share.group(2)!);
  return whole == 0 ? 0 : int.parse(share.group(1)!) * 100 / whole;
}

/// Eases its child up into place, a little later for each [index].
class Reveal extends StatefulWidget {
  const Reveal({super.key, required this.child, this.index = 0});

  final Widget child;
  final int index;

  @override
  State<Reveal> createState() => _RevealState();
}

class _RevealState extends State<Reveal> with SingleTickerProviderStateMixin {
  static const int _step = 45;
  static const int _move = 380;

  late final int _delay = math.min(widget.index, 8) * _step;
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: Duration(milliseconds: _delay + _move),
  );
  late final Animation<double> _eased = CurvedAnimation(
    parent: _controller,
    curve: Interval(_delay / (_delay + _move), 1, curve: Curves.easeOutCubic),
  );

  @override
  void initState() {
    super.initState();
    _controller.forward();
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_still(context)) return widget.child;
    return AnimatedBuilder(
      animation: _eased,
      child: widget.child,
      // Opacity never reaches zero, so the content is always there for screen readers.
      builder: (context, child) => Opacity(
        opacity: 0.05 + 0.95 * _eased.value,
        child: Transform.translate(
          offset: Offset(0, 12 * (1 - _eased.value)),
          child: child,
        ),
      ),
    );
  }
}

/// A start time as a square block: "9:00" over "AM".
class TimeBlock extends StatelessWidget {
  const TimeBlock(
    this.time, {
    super.key,
    this.strong = false,
    this.faded = false,
  });

  /// `HH:mm`.
  final String time;
  final bool strong;
  final bool faded;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final parts = time.split(':');
    final hours = int.tryParse(parts.first) ?? 0;
    final minutes = parts.length > 1 ? parts[1].padLeft(2, '0') : '00';
    final clock = '${hours % 12 == 0 ? 12 : hours % 12}:$minutes';
    final ink = strong ? tokens.gold : tokens.onSurface;
    return ExcludeSemantics(
      child: Opacity(
        opacity: faded ? 0.55 : 1,
        child: Container(
          width: 52,
          padding: const EdgeInsets.symmetric(vertical: 6),
          decoration: BoxDecoration(
            color: strong ? tokens.deepMaroon : tokens.surface,
            border: Border.all(
              color: strong ? tokens.deepMaroon : tokens.borderSubtle,
            ),
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                clock,
                textScaler: TextScaler.noScaling,
                style: text.titleSmall?.copyWith(
                  color: ink,
                  fontWeight: FontWeight.w700,
                  height: 1.2,
                ),
              ),
              Text(
                hours < 12 ? 'AM' : 'PM',
                textScaler: TextScaler.noScaling,
                style: text.labelSmall?.copyWith(
                  color: ink.withValues(alpha: 0.7),
                  fontSize: 9,
                  letterSpacing: 1.2,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
