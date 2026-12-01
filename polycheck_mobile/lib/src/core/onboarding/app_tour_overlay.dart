import 'dart:async';

import 'package:flutter/material.dart';

import '../theme/brand_theme.dart';
import 'app_tour_content.dart';
import 'app_tour_progress.dart';
import 'app_tour_target.dart';

class AppTourOverlay extends StatefulWidget {
  const AppTourOverlay({
    super.key,
    required this.steps,
    required this.home,
    required this.navigate,
    required this.onExit,
  });

  final List<AppTourStep> steps;
  final String home;
  final ValueChanged<String> navigate;
  final Future<void> Function(AppTourOutcome outcome) onExit;

  @override
  State<AppTourOverlay> createState() => _AppTourOverlayState();
}

class _AppTourOverlayState extends State<AppTourOverlay> {
  int _index = 0;
  Rect? _targetRect;
  final _overlayKey = GlobalKey();
  int _resolution = 0;
  int _direction = 1;

  AppTourStep get _step => widget.steps[_index];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      unawaited(_resolveTarget());
    });
  }

  Future<void> _resolveTarget() async {
    if (!mounted) return;
    final resolution = ++_resolution;
    final step = _step;
    widget.navigate(step.route ?? widget.home);
    final targetId = step.targetId;
    if (targetId == null) return;
    var targetContext = appTourTargetContext(targetId);
    for (var attempt = 0; targetContext == null && attempt < 8; attempt++) {
      await Future<void>.delayed(const Duration(milliseconds: 100));
      if (!mounted || resolution != _resolution) return;
      targetContext = appTourTargetContext(targetId);
    }
    if (targetContext == null) {
      if (step.optional) _moveTo(_index + _direction);
      return;
    }
    if (!targetContext.mounted) return;
    try {
      await Scrollable.ensureVisible(
        targetContext,
        alignment: 0.5,
        duration: Duration.zero,
        curve: Curves.easeOutCubic,
      );
    } on Object catch (error, stackTrace) {
      debugPrint(
        'AppTourOverlay: target scroll failed for $targetId: '
        '$error\n$stackTrace',
      );
    }
    await WidgetsBinding.instance.endOfFrame;
    if (!mounted || resolution != _resolution || !targetContext.mounted) return;
    final renderObject = targetContext.findRenderObject();
    final overlay = _overlayKey.currentContext?.findRenderObject();
    if (renderObject is! RenderBox ||
        !renderObject.hasSize ||
        overlay is! RenderBox ||
        !overlay.hasSize) {
      return;
    }
    final origin = overlay.globalToLocal(
      renderObject.localToGlobal(Offset.zero),
    );
    final rect = (origin & renderObject.size)
        .inflate(5)
        .intersect(Offset.zero & overlay.size);
    if (!rect.isEmpty) setState(() => _targetRect = rect);
  }

  void _moveTo(int index) {
    if (!mounted || index < 0 || index >= widget.steps.length) return;
    _resolution++;
    setState(() {
      _index = index;
      _targetRect = null;
    });
    WidgetsBinding.instance.addPostFrameCallback((_) {
      unawaited(_resolveTarget());
    });
  }

  Future<void> _next() async {
    if (_index == widget.steps.length - 1) {
      await widget.onExit(AppTourOutcome.completed);
      return;
    }
    _direction = 1;
    _moveTo(_index + 1);
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final reducedMotion = MediaQuery.disableAnimationsOf(context);
    return Positioned.fill(
      child: PopScope(
        canPop: false,
        onPopInvokedWithResult: (didPop, result) {
          if (!didPop) unawaited(widget.onExit(AppTourOutcome.skipped));
        },
        child: Material(
          type: MaterialType.transparency,
          child: LayoutBuilder(
            key: _overlayKey,
            builder: (context, constraints) {
              final target = _targetRect;
              final cardAlignment = target == null
                  ? Alignment.center
                  : target.center.dy < constraints.maxHeight / 2
                  ? Alignment.bottomCenter
                  : Alignment.topCenter;
              return Stack(
                fit: StackFit.expand,
                children: [
                  const ModalBarrier(dismissible: false),
                  IgnorePointer(
                    child: CustomPaint(painter: _TourScrimPainter(target)),
                  ),
                  if (target != null)
                    AnimatedPositioned(
                      duration: reducedMotion
                          ? Duration.zero
                          : const Duration(milliseconds: 220),
                      curve: Curves.easeOutCubic,
                      left: target.left,
                      top: target.top,
                      width: target.width,
                      height: target.height,
                      child: IgnorePointer(
                        child: DecoratedBox(
                          decoration: BoxDecoration(
                            border: Border.all(color: tokens.gold, width: 2),
                            boxShadow: const [
                              BoxShadow(
                                color: Color(0x66000000),
                                offset: Offset(0, 8),
                                blurRadius: 24,
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  SafeArea(
                    child: Align(
                      alignment: cardAlignment,
                      child: Padding(
                        padding: const EdgeInsets.all(12),
                        child: ConstrainedBox(
                          constraints: const BoxConstraints(maxWidth: 420),
                          child: SingleChildScrollView(
                            child: _TourCard(
                              step: _step,
                              index: _index,
                              count: widget.steps.length,
                              onSkip: () =>
                                  widget.onExit(AppTourOutcome.skipped),
                              onBack: _index == 0
                                  ? null
                                  : () {
                                      _direction = -1;
                                      _moveTo(_index - 1);
                                    },
                              onNext: _next,
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ],
              );
            },
          ),
        ),
      ),
    );
  }
}

class _TourCard extends StatelessWidget {
  const _TourCard({
    required this.step,
    required this.index,
    required this.count,
    required this.onSkip,
    required this.onBack,
    required this.onNext,
  });

  final AppTourStep step;
  final int index;
  final int count;
  final Future<void> Function() onSkip;
  final VoidCallback? onBack;
  final Future<void> Function() onNext;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final last = index == count - 1;
    return Semantics(
      namesRoute: true,
      label: 'Guided tour, step ${index + 1} of $count',
      child: Material(
        color: tokens.surface,
        shape: Border.all(color: tokens.gold),
        elevation: 12,
        shadowColor: Colors.black54,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Container(
              color: tokens.isDark ? tokens.gold : tokens.maroon,
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
              child: Row(
                children: [
                  Icon(
                    Icons.explore_outlined,
                    size: 18,
                    color: tokens.isDark ? tokens.deepMaroon : Colors.white,
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'GUIDED TOUR',
                      style: Theme.of(context).textTheme.labelMedium?.copyWith(
                        color: tokens.isDark ? tokens.deepMaroon : Colors.white,
                        fontWeight: FontWeight.w800,
                        letterSpacing: 0.8,
                      ),
                    ),
                  ),
                  Text(
                    '${index + 1} / $count',
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      color: tokens.isDark ? tokens.deepMaroon : Colors.white70,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    step.title,
                    style: Theme.of(context).textTheme.titleLarge?.copyWith(
                      color: tokens.onSurface,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    step.description,
                    style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                      color: tokens.muted,
                      height: 1.45,
                    ),
                  ),
                  const SizedBox(height: 16),
                  // Wraps onto a second line on narrow phones and with large
                  // text; a single row pushed Next off the card.
                  SizedBox(
                    width: double.infinity,
                    child: Wrap(
                      alignment: WrapAlignment.spaceBetween,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        TextButton(
                          onPressed: () => unawaited(onSkip()),
                          child: const Text('Skip tour'),
                        ),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            if (onBack != null)
                              OutlinedButton(
                                onPressed: onBack,
                                child: const Text('Back'),
                              ),
                            FilledButton.icon(
                              onPressed: () => unawaited(onNext()),
                              icon: Icon(
                                last ? Icons.check : Icons.arrow_forward,
                              ),
                              label: Text(last ? 'Finish' : 'Next'),
                            ),
                          ],
                        ),
                      ],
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

class _TourScrimPainter extends CustomPainter {
  const _TourScrimPainter(this.target);

  final Rect? target;

  @override
  void paint(Canvas canvas, Size size) {
    final full = Path()..addRect(Offset.zero & size);
    final spotlight = target == null ? Path() : (Path()..addRect(target!));
    final scrim = target == null
        ? full
        : Path.combine(PathOperation.difference, full, spotlight);
    canvas.drawPath(scrim, Paint()..color = const Color(0xC20A0A0A));
  }

  @override
  bool shouldRepaint(_TourScrimPainter oldDelegate) =>
      oldDelegate.target != target;
}
