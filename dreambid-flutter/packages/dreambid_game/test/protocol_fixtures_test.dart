import 'dart:convert';
import 'dart:io';

import 'package:dreambid_game/src/models/game_snapshot.dart';
import 'package:flutter_test/flutter_test.dart';

/// Written by the backend from real game states (dreambid-backend/test/fixtures.spec.ts). Decoding every one here
/// keeps the client model in step with what the server sends.
final _dir = Directory('../../../dreambid-backend/docs/fixtures');

Map<String, Object?> load(String name) =>
    jsonDecode(File('${_dir.path}/$name.json').readAsStringSync()) as Map<String, Object?>;

void main() {
  test('every snapshot fixture decodes', () {
    final names = _dir
        .listSync()
        .whereType<File>()
        .map((file) => file.uri.pathSegments.last.replaceAll('.json', ''))
        .where((name) => name != 'topics' && load(name).containsKey('protocolVersion'))
        .toList();
    expect(names.length, 8);
    for (final name in names) {
      expect(() => GameSnapshot.fromJson(load(name)), returnsNormally, reason: name);
    }
  });

  test('fixtures carry the fields the screen relies on', () {
    final opening = GameSnapshot.fromJson(load('01-bidding'));
    expect(opening.lots, hasLength(1), reason: 'upcoming lots are never sent');
    expect(opening.lots.single.points, isNull, reason: 'points stay hidden during play');
    expect(opening.players.first.score, isNull);
    expect(opening.self?.canBid, isTrue);

    final raise = GameSnapshot.fromJson(load('02-raise-turn'));
    expect(raise.lot?.highBid?.amount, 3);
    expect(raise.self?.minBid, 4);
    expect(raise.turnPlayerId, 'firebase-uid-bob');

    final reveal = GameSnapshot.fromJson(load('03-reveal'));
    expect(reveal.phase, 'REVEAL');
    expect(reveal.lot?.ownerId, isNotNull);
    expect(reveal.lot?.bids.last.isPass, isTrue);

    expect(GameSnapshot.fromJson(load('04-reconnect-ack')).offlinePlayerIds, ['firebase-uid-alice']);
    expect(GameSnapshot.fromJson(load('05-auto-handout')).lot?.auto, isTrue);

    final voting = GameSnapshot.fromJson(load('06-voting-spectator'));
    expect(voting.phase, 'VOTING');
    expect(voting.isSpectator, isTrue);
    expect(voting.self?.canVote, isTrue);

    final complete = GameSnapshot.fromJson(load('07-complete'));
    expect(complete.gameOver, isTrue);
    expect(complete.decidedBy, 'votes');
    expect(complete.winnerId, 'firebase-uid-alice');
    expect(complete.lots, hasLength(8));
    expect(complete.players.first.score, isNotNull);

    expect(GameSnapshot.fromJson(load('08-forfeit')).decidedBy, 'forfeit');
    expect(load('09-error-ack')['code'], 'STALE_REVISION');
  });

  test('rejects malformed snapshots', () {
    final good = load('01-bidding');
    expect(() => GameSnapshot.fromJson({...good, 'protocolVersion': 2}), throwsFormatException);
    expect(() => GameSnapshot.fromJson({...good, 'phase': 'DANCING'}), throwsFormatException);
    expect(() => GameSnapshot.fromJson({...good, 'players': []}), throwsFormatException);
  });
}
