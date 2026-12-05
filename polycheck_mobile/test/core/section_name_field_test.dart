import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/theme/brand_theme.dart';
import 'package:polycheck_mobile/src/core/widgets/section_name_field.dart';

Widget _host(Widget child) => MaterialApp(
  theme: BrandTheme.light,
  home: Scaffold(body: SingleChildScrollView(child: child)),
);

void main() {
  test('reads the year and section from a name', () {
    expect(splitSectionName(' 3 - 2 '), (year: '3', number: '2'));
    expect(splitSectionName('A'), isNull);
  });

  testWidgets('builds "4-7" from the two lists', (tester) async {
    final controller = TextEditingController();
    await tester.pumpWidget(_host(SectionNameField(controller: controller)));
    await tester.tap(find.byKey(const ValueKey<String>('section-year')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Year 4').last);
    await tester.pumpAndSettle();
    expect(controller.text, isEmpty);
    await tester.tap(find.byKey(const ValueKey<String>('section-number')));
    await tester.pumpAndSettle();
    expect(find.text('Section 7'), findsWidgets);
    await tester.tap(find.text('Section 7').last);
    await tester.pumpAndSettle();
    expect(controller.text, '4-7');
  });

  testWidgets('a typed name stays possible', (tester) async {
    final controller = TextEditingController(text: 'A');
    await tester.pumpWidget(_host(SectionNameField(controller: controller)));
    expect(
      find.byKey(const ValueKey<String>('section-name-text')),
      findsOneWidget,
    );
  });

  testWidgets('year level keeps an older value as a choice', (tester) async {
    final controller = TextEditingController(text: '6');
    await tester.pumpWidget(_host(YearLevelDropdown(controller: controller)));
    expect(find.text('Year 6'), findsOneWidget);
  });
}
