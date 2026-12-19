import 'dart:async';

import 'package:flutter/foundation.dart';

import '../data/game_socket_client.dart';
import '../host/game_host.dart';
import '../models/game_launch_config.dart';
import '../models/game_snapshot.dart';

enum ConnectionPhase { connecting, connected, reconnecting, failed }

/// Owns the connection, the latest authoritative snapshot, and errors. Widgets only render it and send intent.
class GameController extends ChangeNotifier {
  GameController({required this.launch, required this.host});

  final GameLaunchConfig launch;
  final GameHost host;
  GameSocketClient? _client;
  GameSnapshot? snapshot;
  ConnectionPhase connectionPhase = ConnectionPhase.connecting;
  String? errorMessage;

  /// Set when the server removed this player: they left, perhaps from another tab.
  String? kickedReason;

  /// False when the server refused the seat for good (not a member, game gone), so retrying cannot help.
  bool canRetry = true;
  final Set<String> offlinePlayerIds = {};
  int _snapshotReceivedAtMs = 0;
  bool _finishedReported = false;
  bool _disposed = false;

  /// Seconds left on the current deadline, by the server clock so a wrong device clock doesn't matter.
  int? get secondsToDeadline {
    final current = snapshot;
    final deadline = current?.turnDeadlineMs;
    if (current == null || deadline == null) return null;
    final serverNow = current.serverTimeMs + (DateTime.now().millisecondsSinceEpoch - _snapshotReceivedAtMs);
    final remaining = ((deadline - serverNow) / 1000).ceil();
    return remaining < 0 ? 0 : remaining;
  }

  Future<void> connect() async {
    connectionPhase = ConnectionPhase.connecting;
    errorMessage = null;
    _notify();
    try {
      final token = await host.getIdToken();
      if (_disposed) return;
      if (token == null || token.isEmpty) {
        _setFailure('Your sign-in session has expired. Return to the host and sign in again.');
        return;
      }
      _client?.dispose();
      _client = GameSocketClient(
        launch: launch,
        getToken: host.getIdToken,
        onSnapshot: accept,
        onStatus: (connected) {
          if (connectionPhase == ConnectionPhase.failed) return;
          connectionPhase = connected ? ConnectionPhase.connected : ConnectionPhase.reconnecting;
          _notify();
        },
        onError: (message) {
          errorMessage = message;
          _notify();
        },
        onJoinRejected: (code, message) {
          canRetry = code != 'FORBIDDEN' && code != 'NOT_FOUND';
          _setFailure(message);
        },
        onKicked: (reason) {
          kickedReason = reason;
          _notify();
        },
        onPresence: (playerId, online) {
          online ? offlinePlayerIds.remove(playerId) : offlinePlayerIds.add(playerId);
          _notify();
        },
      )..connect();
    } catch (error) {
      _setFailure('Unable to connect to the game: $error');
    }
  }

  void placeBid(int amount) {
    final current = snapshot;
    final self = current?.self;
    if (current == null || self == null || !self.canBid || amount < self.minBid || amount > self.maxBid) {
      return;
    }
    errorMessage = null;
    _client?.placeBid(amount, current.revision);
    _notify();
  }

  void pass() {
    final current = snapshot;
    if (current == null || !(current.self?.canPass ?? false)) return;
    errorMessage = null;
    _client?.passLot(current.revision);
    _notify();
  }

  void vote(String playerId) {
    if (!(snapshot?.self?.canVote ?? false)) return;
    errorMessage = null;
    _client?.vote(playerId);
    _notify();
  }

  Future<void> leave() async {
    if (kickedReason != null || connectionPhase == ConnectionPhase.failed || (snapshot?.gameOver ?? false)) {
      host.onReturnToLobby();
      return;
    }
    try {
      await _client?.leaveGame();
    } catch (error) {
      errorMessage = 'The game could not confirm your exit: $error';
      _notify();
    }
    await host.onLeaveRequested(launch.gameId, launch.role);
    host.onReturnToLobby();
  }

  /// Applies a snapshot in revision order; older or foreign ones are ignored or rejected.
  @visibleForTesting
  void accept(GameSnapshot next) {
    if (_disposed || next.revision <= (snapshot?.revision ?? -1)) return;
    if (next.selfPlayerId != launch.viewerId || (launch.matchId != null && next.matchId != launch.matchId)) {
      _setFailure('The game server returned a snapshot for someone else.');
      return;
    }
    if (snapshot == null) offlinePlayerIds.addAll(next.offlinePlayerIds);
    snapshot = next;
    _snapshotReceivedAtMs = DateTime.now().millisecondsSinceEpoch;
    errorMessage = null;
    if (next.gameOver && !_finishedReported) {
      _finishedReported = true;
      unawaited(host.onGameFinished(launch.gameId).then<void>(
        (_) {},
        onError: (Object error) {
          errorMessage = 'Host session release failed: $error';
          _notify();
        },
      ));
    }
    _notify();
  }

  void _setFailure(String message) {
    connectionPhase = ConnectionPhase.failed;
    errorMessage = message;
    _notify();
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _client?.dispose();
    super.dispose();
  }
}
