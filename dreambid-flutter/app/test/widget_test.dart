import 'package:dreambid_standalone/main.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets('the dev shell opens on the lobby browser with lobbies of up to 6 people', (tester) async {
    await tester.pumpWidget(const DreamBidStandaloneApp());
    expect(find.text('Create or join a lobby'), findsOneWidget);
    await tester.tap(find.byType(DropdownButtonFormField<int>));
    await tester.pump(const Duration(seconds: 1));
    expect(find.text('6 people'), findsWidgets);
  });
}
