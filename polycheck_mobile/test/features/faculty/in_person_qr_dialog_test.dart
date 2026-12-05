import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/polycheck_core.dart';
import 'package:polycheck_mobile/src/features/faculty/presentation/widgets/cockpit_dialogs.dart';

Future<List<InPersonQrSettings?>> _open(
  WidgetTester tester, {
  bool codeEntryAvailable = true,
}) async {
  final results = <InPersonQrSettings?>[];
  tester.view.physicalSize = const Size(1080, 2400);
  tester.view.devicePixelRatio = 1.0;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);
  await tester.pumpWidget(
    MaterialApp(
      theme: BrandTheme.light,
      home: Scaffold(
        body: Builder(
          builder: (context) => Center(
            child: ElevatedButton(
              onPressed: () async => results.add(
                await showInPersonQrDialog(
                  context,
                  initialValidity: 5,
                  initialGrace: 15,
                  regenerating: false,
                  codeEntryAvailable: codeEntryAvailable,
                ),
              ),
              child: const Text('Open'),
            ),
          ),
        ),
      ),
    ),
  );
  await tester.tap(find.text('Open'));
  await tester.pumpAndSettle();
  return results;
}

void main() {
  testWidgets(
    'typing or uploading the code is off unless the professor turns it on',
    (tester) async {
      final results = await _open(tester);
      expect(
        tester
            .widget<SwitchListTile>(
              find.byKey(const ValueKey<String>('allow-code-entry')),
            )
            .value,
        isFalse,
      );

      await tester.tap(find.widgetWithText(TextButton, 'Start class'));
      await tester.pumpAndSettle();

      expect(results.single?.allowCodeEntry, isFalse);
    },
  );

  testWidgets('the choice is sent when the professor turns it on', (
    tester,
  ) async {
    final results = await _open(tester);
    await tester.tap(find.byKey(const ValueKey<String>('allow-code-entry')));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(TextButton, 'Start class'));
    await tester.pumpAndSettle();

    expect(results.single?.allowCodeEntry, isTrue);
    expect(results.single?.validityMinutes, 5);
  });

  testWidgets(
    'the switch is hidden, and never sent, when the school turned it off',
    (tester) async {
      final results = await _open(tester, codeEntryAvailable: false);
      expect(
        find.byKey(const ValueKey<String>('allow-code-entry')),
        findsNothing,
      );

      await tester.tap(find.widgetWithText(TextButton, 'Start class'));
      await tester.pumpAndSettle();

      expect(results.single?.allowCodeEntry, isFalse);
    },
  );

  testWidgets('the dialog describes the window in plain words', (tester) async {
    await _open(tester);
    expect(find.textContaining('signed'), findsNothing);
    expect(
      find.textContaining('Within the grace period students are present'),
      findsOneWidget,
    );
  });
}
