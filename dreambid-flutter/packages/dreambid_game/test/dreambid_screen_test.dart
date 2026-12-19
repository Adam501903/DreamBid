import 'dart:convert';
import 'dart:io';

import 'package:dreambid_game/dreambid_game.dart';
import 'package:dreambid_game/src/models/game_snapshot.dart';
import 'package:dreambid_game/src/state/game_controller.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

Map<String, Object?> json(String name) =>
    jsonDecode(File('../../../dreambid-backend/docs/fixtures/$name.json').readAsStringSync())
        as Map<String, Object?>;

GameSnapshot fixture(String name) => GameSnapshot.fromJson(json(name));

GameLaunchConfig launchFor(String viewerId) => GameLaunchConfig(
      gameId: 'opaque-backend-instance-id',
      backendOrigin: Uri.parse('http://localhost:1'),
      viewerId: viewerId,
      viewerName: viewerId,
      role: GameViewerRole.player,
    );

Future<GameController> pumpWith(WidgetTester tester, String viewerId, String fixtureName) async {
  final launch = launchFor(viewerId);
  final controller = GameController(launch: launch, host: StandaloneGameHost(playerId: viewerId))
    ..accept(fixture(fixtureName));
  tester.view.physicalSize = const Size(1400, 1000);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(MaterialApp(
    home:
        DreamBidScreen(launch: launch, host: StandaloneGameHost(playerId: viewerId), controller: controller),
  ));
  await tester.pump();
  return controller;
}

void main() {
  testWidgets('your turn to answer a bid: raise from the minimum, or let it go', (tester) async {
    await pumpWith(tester, 'firebase-uid-bob', '02-raise-turn');
    expect(find.text('Dream house'), findsOneWidget);
    expect(find.text('Alice: 3 DT'), findsOneWidget);
    expect(find.text('Raise to 4 DT'), findsOneWidget);
    expect(find.text('Let it go'), findsOneWidget);
    expect(find.byType(Slider), findsNothing, reason: 'only + and - set the bid');
    expect(find.text('20 DT'), findsNWidgets(2), reason: "both players' money is shown on their dreams");
    expect(find.textContaining('pts'), findsNothing, reason: 'points stay hidden during play');
    await tester.tap(find.byTooltip('Raise bid'));
    await tester.pump();
    expect(find.text('Raise to 5 DT'), findsOneWidget);
  });

  testWidgets('opening bid starts at 1 DT', (tester) async {
    await pumpWith(tester, 'firebase-uid-alice', '01-bidding');
    expect(find.text('Open at 1 DT'), findsOneWidget);
    expect(find.text('Let it go'), findsNothing, reason: 'the opener has to bid');
    expect(find.text('Take it'), findsNothing);
    expect(find.byTooltip('Lower bid'), findsOneWidget);
    expect(find.textContaining('opens the bidding'), findsNothing);
    expect(find.textContaining('Upgrade'), findsNothing);
  });

  testWidgets('waiting on the other player shows no controls', (tester) async {
    final launch = launchFor('firebase-uid-alice');
    final controller = GameController(launch: launch, host: const StandaloneGameHost(playerId: 'a'))
      ..accept(GameSnapshot.fromJson({
        ...json('02-raise-turn'),
        'self': {
          'role': 'player',
          'playerId': 'firebase-uid-alice',
          'canBid': false,
          'canPass': false,
          'minBid': 0,
          'maxBid': 17
        },
      }));
    await tester.pumpWidget(MaterialApp(
        home: DreamBidScreen(
            launch: launch, host: const StandaloneGameHost(playerId: 'a'), controller: controller)));
    await tester.pump();
    expect(find.text('Waiting for Bob…'), findsOneWidget);
    expect(find.byType(Slider), findsNothing);
  });

  testWidgets('a won item flies to its owner, then lands in their dream', (tester) async {
    await pumpWith(tester, 'firebase-uid-alice', '03-reveal');
    await tester.pump();
    expect(find.textContaining('won it for 5 DT'), findsOneWidget);
    await tester.pump(const Duration(seconds: 1));
    expect(find.text('5 DT'), findsOneWidget,
        reason: 'the stadium is listed under Bob\'s dream with its price');
    expect(find.textContaining('pts'), findsNothing, reason: 'points stay hidden during play');
    expect(find.byType(AnimatedBuilder), findsWidgets);
    await tester.pump(const Duration(seconds: 1));
    await tester.pump(const Duration(seconds: 1));
  });

  testWidgets('spectators vote during the vote', (tester) async {
    final controller = await pumpWith(tester, 'spectator-carol', '06-voting-spectator');
    expect(find.text('Which dream house is better?'), findsOneWidget);
    expect(find.text('Vote for Alice'), findsOneWidget);
    expect(find.text('Spectating'), findsOneWidget);
    expect(controller.snapshot?.self?.canVote, isTrue);
  });

  testWidgets('game over: drumroll, then the winner, then the results', (tester) async {
    final launch = launchFor('firebase-uid-bob');
    final controller =
        GameController(launch: launch, host: const StandaloneGameHost(playerId: 'firebase-uid-bob'))
          ..accept(fixture('04-reconnect-ack'));
    tester.view.physicalSize = const Size(1400, 1000);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(MaterialApp(
        home: DreamBidScreen(
            launch: launch,
            host: const StandaloneGameHost(playerId: 'firebase-uid-bob'),
            controller: controller)));
    await tester.pump();
    controller.accept(fixture('07-complete'));
    await tester.pump();
    expect(find.text('And the winner is…'), findsOneWidget);
    expect(
      find.byWidgetPredicate((widget) => widget is ColoredBox && widget.color == const Color(0xFF07080D)),
      findsOneWidget,
      reason: 'the drumroll hides the results behind it',
    );
    await tester.pump(const Duration(seconds: 4));
    await tester.pump(const Duration(seconds: 1));
    expect(find.text('Alice'), findsWidgets);
    expect(find.text('Spectators voted 1 to 0.'), findsWidgets);
    await tester.tap(find.text('SEE THE DREAMS'));
    await tester.pump(const Duration(seconds: 1));
    expect(find.text('🏆 Alice wins'), findsOneWidget);
    // Each player's items are listed under their dream, with what they cost and (now) their points.
    expect(find.text('stuck'), findsWidgets);
    expect(find.textContaining('pts'), findsWidgets);
    expect(find.text('BACK TO LOBBY'), findsOneWidget);
  });

  testWidgets('without a token the screen explains and offers BACK', (tester) async {
    var returned = false;
    await tester.pumpWidget(
        MaterialApp(home: DreamBidScreen(launch: launchFor('x'), host: _NoTokenHost(() => returned = true))));
    await tester.pump();
    expect(find.textContaining('sign-in session has expired'), findsOneWidget);
    await tester.tap(find.text('BACK'));
    expect(returned, isTrue);
  });

  test("ignores older snapshots and rejects someone else's", () {
    final controller =
        GameController(launch: launchFor('firebase-uid-alice'), host: const StandaloneGameHost(playerId: 'a'))
          ..accept(fixture('03-reveal'));
    controller.accept(fixture('01-bidding'));
    expect(controller.snapshot?.phase, 'REVEAL');
    controller.accept(fixture('07-complete'));
    expect(controller.connectionPhase, ConnectionPhase.failed);
  });
}

class _NoTokenHost extends StandaloneGameHost {
  _NoTokenHost(this.onBack) : super(playerId: 'x');

  final VoidCallback onBack;

  @override
  Future<String?> getIdToken({bool forceRefresh = false}) async => null;

  @override
  void onReturnToLobby() => onBack();
}
