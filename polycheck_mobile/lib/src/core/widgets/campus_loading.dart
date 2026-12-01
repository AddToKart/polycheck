import 'package:flutter/material.dart';

import '../theme/brand_theme.dart';

/// Waiting for data. A compact one is a spinner; a full one draws the outline of what is coming,
/// with a caption.
class CampusLoading extends StatelessWidget {
  const CampusLoading({
    super.key,
    this.label = 'Loading…',
    this.compact = false,
  });

  final String label;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final caption = label.isEmpty
        ? null
        : Text(
            label,
            textAlign: TextAlign.center,
            style: Theme.of(context).textTheme.bodySmall?.copyWith(
              color: tokens.muted,
              fontWeight: FontWeight.w500,
            ),
          );

    if (compact) {
      return Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          SizedBox.square(
            dimension: 20,
            child: CircularProgressIndicator(
              strokeWidth: 2,
              valueColor: AlwaysStoppedAnimation<Color>(
                tokens.isDark ? tokens.gold : tokens.maroon,
              ),
            ),
          ),
          if (caption != null) ...[const SizedBox(height: 12), caption],
        ],
      );
    }
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 520),
          // Short spaces clip the outline rather than overflow.
          child: SingleChildScrollView(
            physics: const NeverScrollableScrollPhysics(),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const _SkeletonRows(),
                if (caption != null) ...[const SizedBox(height: 12), caption],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _SkeletonRows extends StatefulWidget {
  const _SkeletonRows();

  @override
  State<_SkeletonRows> createState() => _SkeletonRowsState();
}

class _SkeletonRowsState extends State<_SkeletonRows>
    with SingleTickerProviderStateMixin {
  late final AnimationController _pulse = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 900),
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (MediaQuery.maybeDisableAnimationsOf(context) ?? false) {
      _pulse.value = 0.5;
    } else if (!_pulse.isAnimating) {
      _pulse.repeat(reverse: true);
    }
  }

  @override
  void dispose() {
    _pulse.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final tint = tokens.isDark ? tokens.gold : tokens.maroon;
    return ExcludeSemantics(
      child: AnimatedBuilder(
        animation: _pulse,
        builder: (context, _) {
          final color = tint.withValues(alpha: 0.06 + 0.08 * _pulse.value);
          Widget bar(double widthFactor, double height) => FractionallySizedBox(
            widthFactor: widthFactor,
            alignment: Alignment.centerLeft,
            child: Container(height: height, color: color),
          );
          return Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              for (var index = 0; index < 3; index += 1)
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: tokens.surface,
                    border: Border.all(color: tokens.borderSubtle),
                  ),
                  margin: const EdgeInsets.only(bottom: 8),
                  child: Row(
                    children: [
                      Container(width: 40, height: 40, color: color),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            bar(0.75 - index * 0.12, 12),
                            const SizedBox(height: 8),
                            bar(0.5 - index * 0.06, 10),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
            ],
          );
        },
      ),
    );
  }
}
