import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../theme/brand_theme.dart';
import '../widgets/campus_button.dart';
import '../widgets/campus_card.dart';
import 'app_tour_progress.dart';

class AppTourReplayCard extends ConsumerWidget {
  const AppTourReplayCard({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final tokens = BrandTheme.of(context);
    return CampusCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            'GUIDED APP TOUR',
            style: Theme.of(context).textTheme.labelSmall?.copyWith(
              color: tokens.muted,
              fontWeight: FontWeight.w800,
              letterSpacing: 0.8,
            ),
          ),
          const SizedBox(height: 5),
          Text(
            'Review the tools available to your account and where each '
            'attendance task belongs.',
            style: Theme.of(
              context,
            ).textTheme.bodySmall?.copyWith(color: tokens.muted, height: 1.4),
          ),
          const SizedBox(height: 10),
          CampusButton(
            label: 'Replay guided tour',
            icon: Icons.explore_outlined,
            variant: CampusButtonVariant.outline,
            onPressed: () => ref.read(appTourReplayProvider.notifier).request(),
          ),
        ],
      ),
    );
  }
}
