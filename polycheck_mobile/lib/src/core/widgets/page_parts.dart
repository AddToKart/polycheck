/// The building blocks of a page, matching the website: weighted figure tiles, titled panels with a
/// gold marker, cards that say what each document is for, and the attendance-by-day chart.
library;

import 'package:flutter/material.dart';

import '../theme/brand_theme.dart';
import '../utils/display_format.dart';
import 'lively.dart';

/// A person's initials in a square, never a circle.
class SquareMonogram extends StatelessWidget {
  const SquareMonogram({
    super.key,
    required this.child,
    this.size = 40,
    this.color,
  });

  final Widget child;
  final double size;
  final Color? color;

  @override
  Widget build(BuildContext context) => Container(
    width: size,
    height: size,
    color: color ?? BrandTheme.of(context).deepMaroon,
    alignment: Alignment.center,
    child: child,
  );
}

class SummaryFigure {
  const SummaryFigure(
    this.label,
    this.value, {
    this.caption,
    this.icon,
    this.hero = false,
    this.onTap,
    this.meter,
  });

  final String label;
  final String value;
  final String? caption;
  final IconData? icon;

  /// The figure the page is about: gold on deep maroon, across the full width. Use it once.
  final bool hero;
  final VoidCallback? onTap;

  /// A bar under the figure, 0 to 100. A "67%" or "3/8" value draws one by itself.
  final double? meter;
}

/// Totals in a grid: the main one across the top, the rest two to a row.
class SummaryTiles extends StatelessWidget {
  const SummaryTiles({super.key, required this.figures});

  final List<SummaryFigure> figures;

  @override
  Widget build(BuildContext context) {
    final heroes = figures.where((figure) => figure.hero).toList();
    final rest = figures.where((figure) => !figure.hero).toList();
    return LayoutBuilder(
      builder: (context, constraints) {
        const gap = 8.0;
        final columns = constraints.maxWidth >= 640 ? 4 : 2;
        final width = (constraints.maxWidth - gap * (columns - 1)) / columns;
        return Wrap(
          spacing: gap,
          runSpacing: gap,
          children: [
            for (final figure in heroes)
              SizedBox(
                width: constraints.maxWidth,
                child: _FigureTile(figure: figure),
              ),
            for (var index = 0; index < rest.length; index += 1)
              SizedBox(
                // A last tile on its own fills the row.
                width: index == rest.length - 1 && rest.length % columns == 1
                    ? constraints.maxWidth
                    : width,
                child: _FigureTile(figure: rest[index]),
              ),
          ],
        );
      },
    );
  }
}

class _FigureTile extends StatelessWidget {
  const _FigureTile({required this.figure});

  final SummaryFigure figure;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final hero = figure.hero;
    final quiet = hero ? Colors.white.withValues(alpha: 0.78) : tokens.muted;
    final accent = tokens.isDark ? tokens.gold : tokens.maroon;
    final side = BorderSide(color: tokens.borderSubtle);
    final top = BorderSide(color: hero ? tokens.gold : accent, width: 3);
    final meter = figure.meter ?? meterOf(figure.value);
    final body = Padding(
      padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text(
                    figure.label,
                    style: text.labelMedium?.copyWith(
                      color: quiet,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ),
              if (figure.icon != null)
                Container(
                  width: 30,
                  height: 30,
                  color: hero ? tokens.gold : accent.withValues(alpha: 0.09),
                  child: Icon(
                    figure.icon,
                    size: 16,
                    color: hero ? tokens.deepMaroon : accent,
                  ),
                ),
            ],
          ),
          const SizedBox(height: 2),
          CountUpText(
            figure.value,
            style: (hero ? text.headlineLarge : text.headlineSmall)?.copyWith(
              color: hero ? tokens.gold : tokens.onSurface,
              fontWeight: FontWeight.w700,
            ),
          ),
          if (figure.caption != null && figure.caption!.isNotEmpty) ...[
            const SizedBox(height: 2),
            Text(
              figure.caption!,
              style: text.bodySmall?.copyWith(color: quiet),
            ),
          ],
          if (meter != null) ...[
            const SizedBox(height: 8),
            RateMeter(
              rate: meter,
              fill: hero ? tokens.gold : null,
              track: hero ? Colors.white.withValues(alpha: 0.2) : null,
              height: 5,
            ),
          ],
        ],
      ),
    );
    final content = hero
        ? ClipRect(
            child: Stack(
              children: [
                const Positioned(
                  right: -36,
                  bottom: -52,
                  child: FinderMark(size: 140),
                ),
                SizedBox(width: double.infinity, child: body),
              ],
            ),
          )
        : SizedBox(width: double.infinity, child: body);
    return DecoratedBox(
      position: DecorationPosition.foreground,
      decoration: BoxDecoration(
        border: Border(top: top, left: side, right: side, bottom: side),
      ),
      child: Material(
        color: hero ? tokens.deepMaroon : tokens.surface,
        child: figure.onTap == null
            ? content
            : Semantics(
                button: true,
                child: InkWell(
                  onTap: figure.onTap,
                  overlayColor: WidgetStatePropertyAll(
                    accent.withValues(alpha: 0.1),
                  ),
                  child: content,
                ),
              ),
      ),
    );
  }
}

/// A bordered block with a title beside a gold marker.
class TitledPanel extends StatelessWidget {
  const TitledPanel({
    super.key,
    required this.title,
    required this.child,
    this.description,
    this.action,
    this.padding = const EdgeInsets.all(12),
    this.icon,
  });

  final String title;
  final String? description;
  final Widget? action;

  /// Shown in a square beside the title, in place of the plain gold marker.
  final IconData? icon;
  final Widget child;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: tokens.surface,
        border: Border.all(color: tokens.borderSubtle),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            padding: const EdgeInsets.fromLTRB(12, 10, 8, 10),
            decoration: BoxDecoration(
              border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
              gradient: LinearGradient(
                colors: [
                  (tokens.isDark ? tokens.gold : tokens.maroon).withValues(
                    alpha: 0.07,
                  ),
                  (tokens.isDark ? tokens.gold : tokens.maroon).withValues(
                    alpha: 0,
                  ),
                ],
                stops: const [0, 0.65],
              ),
            ),
            child: Row(
              children: [
                if (icon == null)
                  Container(width: 3, height: 18, color: tokens.gold)
                else
                  Container(
                    width: 34,
                    height: 34,
                    color: tokens.maroon,
                    child: Icon(icon, size: 18, color: tokens.gold),
                  ),
                SizedBox(width: icon == null ? 8 : 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        title,
                        style: text.titleSmall?.copyWith(
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      if (description != null)
                        Text(
                          description!,
                          style: text.bodySmall?.copyWith(color: tokens.muted),
                        ),
                    ],
                  ),
                ),
                ?action,
              ],
            ),
          ),
          Padding(padding: padding, child: child),
        ],
      ),
    );
  }
}

/// A heading between groups of cards.
class PartHeading extends StatelessWidget {
  const PartHeading(this.title, {super.key});

  final String title;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Container(width: 3, height: 18, color: BrandTheme.of(context).gold),
        const SizedBox(width: 8),
        Expanded(
          child: Text(
            title,
            style: Theme.of(
              context,
            ).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700),
          ),
        ),
      ],
    );
  }
}

/// One document the system can produce: what it is for, what is inside, and its buttons.
class DocumentCard extends StatelessWidget {
  const DocumentCard({
    super.key,
    required this.title,
    required this.description,
    required this.icon,
    required this.child,
    this.contains = const <String>[],
  });

  final String title;
  final String description;
  final IconData icon;
  final List<String> contains;

  /// The download controls.
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: tokens.surface,
        border: Border.all(color: tokens.borderSubtle),
      ),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  width: 40,
                  height: 40,
                  color: tokens.deepMaroon,
                  alignment: Alignment.center,
                  child: Icon(icon, size: 20, color: tokens.gold),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        title,
                        style: text.titleSmall?.copyWith(
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        description,
                        style: text.bodySmall?.copyWith(color: tokens.muted),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            if (contains.isNotEmpty) ...[
              const SizedBox(height: 8),
              for (final line in contains)
                Padding(
                  padding: const EdgeInsets.only(bottom: 2),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Padding(
                        padding: const EdgeInsets.only(top: 6, right: 8),
                        child: Container(
                          width: 5,
                          height: 5,
                          color: tokens.gold,
                        ),
                      ),
                      Expanded(child: Text(line, style: text.bodySmall)),
                    ],
                  ),
                ),
            ],
            const SizedBox(height: 10),
            child,
          ],
        ),
      ),
    );
  }
}

class DailyRate {
  const DailyRate({
    required this.date,
    required this.present,
    required this.late,
    required this.absent,
    this.incomplete = 0,
  });

  final String date;
  final int present;
  final int late;
  final int absent;
  final int incomplete;

  int get attended => present + late;
  int get counted => attended + absent + incomplete;

  /// Present and late over every decided mark; null when nothing was decided.
  int? get rate => counted == 0 ? null : (attended * 100 / counted).round();

  String get description => rate == null
      ? '${formatDisplayDate(date)}: no attendance recorded'
      : '${formatDisplayDate(date)}: $rate% attended ($attended of $counted; '
            '$late late, $absent absent)';
}

/// Attendance rate by day: one series, so one color. Tap a bar for its figures.
class DailyRateBars extends StatefulWidget {
  const DailyRateBars({
    super.key,
    required this.days,
    required this.label,
    this.target,
  });

  final List<DailyRate> days;
  final String label;

  /// The required rate: drawn as a line, with days under it in amber.
  final int? target;

  @override
  State<DailyRateBars> createState() => _DailyRateBarsState();
}

class _DailyRateBarsState extends State<DailyRateBars> {
  int? _selected;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final quiet = Theme.of(
      context,
    ).textTheme.bodySmall?.copyWith(color: tokens.muted);
    final days = widget.days;
    if (days.isEmpty) {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 24),
        child: Text(
          'No days to show.',
          style: quiet,
          textAlign: TextAlign.center,
        ),
      );
    }
    final selected = _selected != null && _selected! < days.length
        ? days[_selected!]
        : null;
    return Semantics(
      container: true,
      label: widget.label,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            selected?.description ?? 'Tap a day to see its figures.',
            style: quiet,
          ),
          const SizedBox(height: 8),
          Container(
            height: 120,
            decoration: BoxDecoration(
              border: Border(bottom: BorderSide(color: tokens.muted)),
            ),
            child: Stack(
              children: [
                if (widget.target != null)
                  Positioned(
                    left: 0,
                    right: 0,
                    bottom: 120 * widget.target! / 100,
                    height: 1.5,
                    child: ColoredBox(
                      color: tokens.onSurface.withValues(alpha: 0.45),
                    ),
                  ),
                Row(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    for (var index = 0; index < days.length; index += 1)
                      Expanded(
                        child: Semantics(
                          button: true,
                          label: days[index].description,
                          child: GestureDetector(
                            behavior: HitTestBehavior.opaque,
                            onTap: () => setState(() => _selected = index),
                            child: Align(
                              alignment: Alignment.bottomCenter,
                              child: TweenAnimationBuilder<double>(
                                tween: Tween<double>(
                                  begin: 0,
                                  end: days[index].rate == null
                                      ? 0.03
                                      : (days[index].rate! / 100).clamp(
                                          0.03,
                                          1.0,
                                        ),
                                ),
                                duration:
                                    MediaQuery.maybeDisableAnimationsOf(
                                          context,
                                        ) ??
                                        false
                                    ? Duration.zero
                                    : const Duration(milliseconds: 700),
                                curve: Curves.easeOutCubic,
                                builder: (context, height, child) =>
                                    FractionallySizedBox(
                                      heightFactor: height,
                                      child: child,
                                    ),
                                child: Container(
                                  margin: const EdgeInsets.symmetric(
                                    horizontal: 1,
                                  ),
                                  constraints: const BoxConstraints(
                                    maxWidth: 20,
                                  ),
                                  color: days[index].rate == null
                                      ? tokens.borderSubtle
                                      : index == _selected
                                      ? tokens.gold
                                      : widget.target != null &&
                                            days[index].rate! < widget.target!
                                      ? RateMeter.amber
                                      : tokens.isDark
                                      ? tokens.gold.withValues(alpha: 0.7)
                                      : tokens.maroon,
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 4),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                formatDisplayDate(days.first.date, year: false),
                style: quiet,
              ),
              Text('Top of chart: 100%', style: quiet),
              Text(
                formatDisplayDate(days.last.date, year: false),
                style: quiet,
              ),
            ],
          ),
        ],
      ),
    );
  }
}
