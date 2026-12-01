import 'package:flutter/material.dart';

import '../theme/brand_theme.dart';

/// Square card: 1px border, flat surface, zero radius.
class CampusCard extends StatelessWidget {
  const CampusCard({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(16),
    this.onTap,
    this.color,
    this.borderColor,
    this.semanticLabel,
  });

  final Widget child;
  final EdgeInsetsGeometry padding;
  final VoidCallback? onTap;
  final Color? color;
  final Color? borderColor;
  final String? semanticLabel;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final shape = RoundedRectangleBorder(
      borderRadius: BorderRadius.zero,
      side: BorderSide(color: borderColor ?? tokens.borderSubtle),
    );

    if (onTap == null) {
      return Semantics(
        label: semanticLabel,
        child: Container(
          decoration: BoxDecoration(
            color: color ?? tokens.surface,
            border: Border(
              top: shape.side,
              left: shape.side,
              right: shape.side,
              bottom: shape.side,
            ),
            borderRadius: BorderRadius.zero,
          ),
          padding: padding,
          child: child,
        ),
      );
    }

    return Semantics(
      button: true,
      label: semanticLabel,
      child: _Pressable(
        color: color ?? tokens.surface,
        shape: shape,
        accent: tokens.isDark ? tokens.gold : tokens.maroon,
        onTap: onTap!,
        child: Padding(padding: padding, child: child),
      ),
    );
  }
}

/// Sinks slightly and shows an edge while a finger is on it.
class _Pressable extends StatefulWidget {
  const _Pressable({
    required this.color,
    required this.shape,
    required this.accent,
    required this.onTap,
    required this.child,
  });

  final Color color;
  final RoundedRectangleBorder shape;
  final Color accent;
  final VoidCallback onTap;
  final Widget child;

  @override
  State<_Pressable> createState() => _PressableState();
}

class _PressableState extends State<_Pressable> {
  bool _down = false;

  @override
  Widget build(BuildContext context) {
    final still = MediaQuery.maybeDisableAnimationsOf(context) ?? false;
    final duration = still ? Duration.zero : const Duration(milliseconds: 120);
    return AnimatedScale(
      scale: _down && !still ? 0.985 : 1,
      duration: duration,
      child: Material(
        color: widget.color,
        shape: widget.shape,
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: widget.onTap,
          onHighlightChanged: (down) => setState(() => _down = down),
          borderRadius: BorderRadius.zero,
          overlayColor: WidgetStatePropertyAll(
            widget.accent.withValues(alpha: 0.06),
          ),
          highlightColor: Colors.transparent,
          splashColor: Colors.transparent,
          child: AnimatedContainer(
            duration: duration,
            foregroundDecoration: BoxDecoration(
              border: Border(
                left: BorderSide(
                  color: _down ? widget.accent : Colors.transparent,
                  width: 3,
                ),
              ),
            ),
            child: widget.child,
          ),
        ),
      ),
    );
  }
}
