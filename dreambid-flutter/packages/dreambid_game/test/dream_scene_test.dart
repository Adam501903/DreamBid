import 'package:dreambid_game/src/widgets/dream_scene.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

double _opacityOf(WidgetTester tester, String itemId) => tester
    .widget<AnimatedOpacity>(
        find.descendant(of: find.byKey(ValueKey(itemId)), matching: find.byType(AnimatedOpacity)))
    .opacity;

void main() {
  testWidgets('every item layer is prebuilt; owning one only switches it on', (tester) async {
    Future<void> show(Set<String> owned, {String? preview}) => tester.pumpWidget(Directionality(
          textDirection: TextDirection.ltr,
          child: SizedBox(
            width: 400,
            child:
                DreamScene(topicId: 'house', ownedItemIds: owned, previewItemId: preview, reduceMotion: true),
          ),
        ));

    await show({});
    expect(find.text('🏠'), findsOneWidget);
    expect(find.byType(AnimatedOpacity), findsNWidgets(8));
    expect(_opacityOf(tester, 'pool'), 0);

    await show({'pool', 'ghost'}, preview: 'zoo');
    expect(_opacityOf(tester, 'pool'), 1);
    expect(_opacityOf(tester, 'ghost'), 1);
    expect(_opacityOf(tester, 'zoo'), greaterThan(0));
    expect(_opacityOf(tester, 'zoo'), lessThan(1));
    expect(_opacityOf(tester, 'coaster'), 0);
  });
}
