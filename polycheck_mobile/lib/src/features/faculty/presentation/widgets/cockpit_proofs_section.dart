import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/polycheck_core.dart';
import '../../../../core/utils/proof_window.dart';
import '../../../../core/widgets/photo_report_button.dart';
import '../../../../core/widgets/proof_photo_grid.dart';
import '../../../student/presentation/officer/proof_uploader.dart';

final cockpitProofsProvider = FutureProvider.autoDispose
    .family<List<ProofOfClass>, String>(
      (ref, sessionId) =>
          ref.read(proofsApiProvider).getProofsOfClass(sessionId),
    );

/// One class's proof that it met: photos of a face-to-face class, or screenshots
/// of an online meeting. Photos come from the professor or a QAC officer.
class CockpitProofsSection extends ConsumerWidget {
  const CockpitProofsSection({
    super.key,
    required this.sessionId,
    this.sectionId,
    this.date,
    this.online = false,
    this.canAdd = true,
    this.onChanged,
  });

  final String sessionId;

  /// With [date], lets the professor add proof on the class day or later.
  final String? sectionId;

  /// `YYYY-MM-DD`.
  final String? date;
  final bool online;
  final bool canAdd;

  /// A photo was added or removed.
  final VoidCallback? onChanged;

  Future<void> _delete(
    BuildContext context,
    WidgetRef ref,
    ProofOfClass proof,
  ) async {
    final confirmed = await showCampusDialog<bool>(
      context,
      title: 'Delete this photo?',
      description:
          'The photo from ${proof.uploadedByStudentName} will be removed. This '
          'cannot be undone.',
      actionBuilders: [
        (dialogContext) => TextButton(
          onPressed: () => Navigator.of(dialogContext).pop(false),
          child: const Text('Cancel'),
        ),
        (dialogContext) => TextButton(
          onPressed: () => Navigator.of(dialogContext).pop(true),
          child: const Text('Delete'),
        ),
      ],
    );
    if (confirmed != true) return;
    try {
      await ref.read(proofsApiProvider).deleteProofOfClass(proof.id);
      ref.invalidate(cockpitProofsProvider(sessionId));
      onChanged?.call();
    } on ApiRequestError catch (error) {
      if (context.mounted) {
        CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
      }
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final tokens = BrandTheme.of(context);
    final proofs = ref.watch(cockpitProofsProvider(sessionId));
    final muted = Theme.of(
      context,
    ).textTheme.bodySmall?.copyWith(color: tokens.muted);
    final section = sectionId;
    final held = date;
    final uploads =
        canAdd &&
        section != null &&
        held != null &&
        canProfessorAddProof(
          date: held,
          now: ref.watch(trustedClockProvider).now(),
        );
    return CampusCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  '${online ? 'Proof of meeting' : 'Class photos'}'
                  '${proofs.value == null ? '' : ' (${proofs.value!.length})'}',
                  style: Theme.of(
                    context,
                  ).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w600),
                ),
              ),
              IconButton(
                tooltip: 'Refresh photos',
                icon: const Icon(Icons.refresh, size: 18),
                onPressed: () =>
                    ref.invalidate(cockpitProofsProvider(sessionId)),
              ),
            ],
          ),
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text(
              online
                  ? 'Screenshots of the meeting, such as the participant list. '
                        'Your class QAC can add them during class too.'
                  : 'Photos of the class meeting, from you or your class QAC.',
              style: muted,
            ),
          ),
          proofs.when(
            data: (items) => items.isEmpty
                ? Text(
                    online
                        ? 'No proof of this meeting yet.'
                        : 'No photos of this class yet.',
                    style: muted,
                  )
                : Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      PhotoReportButton(sessionId: sessionId),
                      const SizedBox(height: 10),
                      ProofPhotoGrid(
                        proofs: items,
                        onDelete: (proof) => _delete(context, ref, proof),
                      ),
                    ],
                  ),
            loading: () => Text('Loading photos…', style: muted),
            error: (_, _) => Text(
              'The photos could not be loaded. Tap refresh to try again.',
              style: muted,
            ),
          ),
          if (uploads) ...[
            const SizedBox(height: 12),
            ProofUploader(
              sectionId: section,
              sessionId: sessionId,
              alreadyUploaded: 0,
              unlimited: true,
              screenshots: online,
              onUploaded: () {
                ref.invalidate(cockpitProofsProvider(sessionId));
                onChanged?.call();
              },
            ),
          ],
        ],
      ),
    );
  }
}
