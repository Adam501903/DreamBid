/// Immutable, typed view of the server's `game-state-sync` snapshot (backend docs/PROTOCOL.md).
/// Decoding throws [FormatException] on malformed data so the screen can show a recoverable error.
library;

T _req<T>(Map<String, Object?> json, String key) {
  final value = json[key];
  if (value is T) return value;
  throw FormatException('Snapshot field "$key" is missing or invalid');
}

T? _opt<T>(Map<String, Object?> json, String key) {
  final value = json[key];
  if (value == null) return null;
  if (value is T) return value as T;
  throw FormatException('Snapshot field "$key" is invalid');
}

Map<String, Object?> _map(Object? value, String what) {
  if (value is Map) return value.map((key, v) => MapEntry('$key', v));
  throw FormatException('$what is not an object');
}

List<Map<String, Object?>> _list(Map<String, Object?> json, String key) =>
    _req<List<Object?>>(json, key).map((entry) => _map(entry, key)).toList();

/// One auction step; [amount] is null for a pass.
class BidStep {
  const BidStep({required this.playerId, this.amount});

  factory BidStep.fromJson(Map<String, Object?> json) =>
      BidStep(playerId: _req<String>(json, 'playerId'), amount: _opt<int>(json, 'amount'));

  final String playerId;
  final int? amount;

  bool get isPass => amount == null;
}

class LotView {
  const LotView({
    required this.itemId,
    required this.name,
    required this.isBad,
    required this.bids,
    this.points,
    this.ownerId,
    this.payerId,
    this.price,
    this.auto = false,
  });

  factory LotView.fromJson(Map<String, Object?> json) {
    final kind = _req<String>(json, 'kind');
    if (kind != 'good' && kind != 'bad') throw FormatException('Unknown item kind "$kind"');
    return LotView(
      itemId: _req<String>(json, 'itemId'),
      name: _req<String>(json, 'name'),
      isBad: kind == 'bad',
      points: _opt<int>(json, 'points'),
      bids: _list(json, 'bids').map(BidStep.fromJson).toList(),
      ownerId: _opt<String>(json, 'ownerId'),
      payerId: _opt<String>(json, 'payerId'),
      price: _opt<int>(json, 'price'),
      auto: json['auto'] == true,
    );
  }

  final String itemId;
  final String name;
  final bool isBad;

  /// Only once the game is over.
  final int? points;
  final List<BidStep> bids;
  final String? ownerId;
  final String? payerId;
  final int? price;

  /// Handed out for free because the other player already owned the maximum.
  final bool auto;

  /// The standing (highest) bid, if anyone has bid.
  BidStep? get highBid {
    for (final bid in bids.reversed) {
      if (!bid.isPass) return bid;
    }
    return null;
  }
}

class PlayerView {
  const PlayerView({
    required this.id,
    required this.name,
    required this.money,
    required this.itemIds,
    this.bot = false,
    this.score,
  });

  factory PlayerView.fromJson(Map<String, Object?> json) => PlayerView(
        id: _req<String>(json, 'id'),
        name: _req<String>(json, 'name'),
        bot: json['bot'] == true,
        money: _req<int>(json, 'money'),
        itemIds: _req<List<Object?>>(json, 'itemIds').whereType<String>().toList(),
        score: _opt<int>(json, 'score'),
      );

  final String id;
  final String name;
  final bool bot;
  final int money;
  final List<String> itemIds;

  /// Only once the game is over.
  final int? score;
}

class SpectatorView {
  const SpectatorView({required this.id, required this.name, required this.voted});

  factory SpectatorView.fromJson(Map<String, Object?> json) => SpectatorView(
      id: _req<String>(json, 'id'), name: _req<String>(json, 'name'), voted: _req<bool>(json, 'voted'));

  final String id;
  final String name;
  final bool voted;
}

/// What this viewer may do: bid (a player whose turn it is) or vote (a spectator during the vote).
class SelfView {
  const SelfView({
    required this.playerId,
    required this.isSpectator,
    this.canBid = false,
    this.canPass = false,
    this.minBid = 0,
    this.maxBid = 0,
    this.canVote = false,
    this.vote,
  });

  factory SelfView.fromJson(Map<String, Object?> json) {
    final role = _req<String>(json, 'role');
    if (role == 'spectator') {
      return SelfView(
        playerId: _req<String>(json, 'playerId'),
        isSpectator: true,
        canVote: _req<bool>(json, 'canVote'),
        vote: _opt<String>(json, 'vote'),
      );
    }
    if (role != 'player') throw FormatException('Unknown role "$role"');
    return SelfView(
      playerId: _req<String>(json, 'playerId'),
      isSpectator: false,
      canBid: _req<bool>(json, 'canBid'),
      canPass: _req<bool>(json, 'canPass'),
      minBid: _req<int>(json, 'minBid'),
      maxBid: _req<int>(json, 'maxBid'),
    );
  }

  final String playerId;
  final bool isSpectator;
  final bool canBid;

  /// False for the opener before anyone has bid: they must bid at least 1 DT.
  final bool canPass;
  final int minBid;
  final int maxBid;
  final bool canVote;
  final String? vote;

  /// On your turn but unable to beat the standing bid: passing is the only move.
  bool get mustPass => canBid && minBid > maxBid;
}

class GameSnapshot {
  const GameSnapshot({
    required this.gameId,
    required this.matchId,
    required this.revision,
    required this.phase,
    required this.serverTimeMs,
    required this.topicId,
    required this.topicName,
    required this.topicBase,
    required this.maxItems,
    required this.lotCount,
    required this.currentLot,
    required this.lots,
    required this.players,
    required this.spectators,
    required this.gameOver,
    this.turnDeadlineMs,
    this.turnPlayerId,
    this.self,
    this.votes,
    this.winnerId,
    this.decidedBy,
    this.forfeitedBy,
    this.offlinePlayerIds = const [],
  });

  factory GameSnapshot.fromJson(Map<String, Object?> json) {
    if (json['protocolVersion'] != 1) throw const FormatException('Unsupported protocol version');
    final topic = _map(json['topic'], 'topic');
    final phase = _req<String>(json, 'phase');
    if (!const ['BIDDING', 'REVEAL', 'VOTING', 'COMPLETE'].contains(phase)) {
      throw FormatException('Unknown phase "$phase"');
    }
    final players = _list(json, 'players').map(PlayerView.fromJson).toList();
    if (players.length != 2) throw const FormatException('Dream Bid needs two players');
    final votes = json['votes'] == null ? null : _map(json['votes'], 'votes');
    return GameSnapshot(
      gameId: _req<String>(json, 'gameId'),
      matchId: _req<int>(json, 'matchId'),
      revision: _req<int>(json, 'revision'),
      phase: phase,
      serverTimeMs: _req<int>(json, 'serverTimeMs'),
      turnDeadlineMs: _opt<int>(json, 'turnDeadlineMs'),
      topicId: _req<String>(topic, 'id'),
      topicName: _req<String>(topic, 'name'),
      topicBase: _req<String>(topic, 'base'),
      maxItems: _req<int>(json, 'maxItems'),
      lotCount: _req<int>(json, 'lotCount'),
      currentLot: _req<int>(json, 'currentLot'),
      lots: _list(json, 'lots').map(LotView.fromJson).toList(),
      turnPlayerId: _opt<String>(json, 'turnPlayerId'),
      players: players,
      spectators: _list(json, 'spectators').map(SpectatorView.fromJson).toList(),
      votes: votes?.map((id, count) => MapEntry(id, _req<int>(votes, id))),
      self: json['self'] == null ? null : SelfView.fromJson(_map(json['self'], 'self')),
      gameOver: _req<bool>(json, 'gameOver'),
      winnerId: _opt<String>(json, 'winnerId'),
      decidedBy: _opt<String>(json, 'decidedBy'),
      forfeitedBy: _opt<String>(json, 'forfeitedBy'),
      offlinePlayerIds:
          (_opt<List<Object?>>(json, 'offlinePlayerIds') ?? const []).whereType<String>().toList(),
    );
  }

  final String gameId;
  final int matchId;
  final int revision;

  /// BIDDING, REVEAL, VOTING or COMPLETE.
  final String phase;
  final int serverTimeMs;
  final int? turnDeadlineMs;
  final String topicId;
  final String topicName;
  final String topicBase;
  final int maxItems;
  final int lotCount;
  final int currentLot;

  /// Lots auctioned so far plus the open one; upcoming lots are never sent.
  final List<LotView> lots;
  final String? turnPlayerId;
  final List<PlayerView> players;
  final List<SpectatorView> spectators;

  /// Votes per player, only once the game is over.
  final Map<String, int>? votes;
  final SelfView? self;
  final bool gameOver;
  final String? winnerId;

  /// votes, points, forfeit or draw.
  final String? decidedBy;
  final String? forfeitedBy;
  final List<String> offlinePlayerIds;

  String? get selfPlayerId => self?.playerId;
  bool get isSpectator => self?.isSpectator ?? true;

  PlayerView player(String? id) =>
      players.firstWhere((player) => player.id == id, orElse: () => players.first);

  /// From a player's seat: themselves first. Spectators see the players in seat order.
  List<PlayerView> get seatsFromMe {
    final mine = players.indexWhere((player) => player.id == selfPlayerId);
    return mine == 1 ? [players[1], players[0]] : players;
  }

  /// The lot being auctioned or just handed out; null once every lot is gone.
  LotView? get lot => currentLot < lots.length ? lots[currentLot] : null;
}
