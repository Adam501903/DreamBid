import 'dart:async';

import 'package:socket_io_client/socket_io_client.dart' as io;

import '../models/action_id.dart';
import '../models/game_launch_config.dart';
import '../models/game_snapshot.dart';

/// Socket.IO transport (backend docs/PROTOCOL.md). Decodes snapshots here, so nothing past it sees raw JSON.
class GameSocketClient {
  GameSocketClient({
    required this.launch,
    required this.getToken,
    required this.onSnapshot,
    required this.onStatus,
    required this.onError,
    required this.onJoinRejected,
    required this.onKicked,
    required this.onPresence,
  });

  final GameLaunchConfig launch;

  /// Asked on every (re)connect, so an expired Firebase token is replaced instead of reused.
  final Future<String?> Function({bool forceRefresh}) getToken;
  final void Function(GameSnapshot snapshot) onSnapshot;
  final void Function(bool connected) onStatus;
  final void Function(String message) onError;

  /// The server refused to seat this player (FORBIDDEN, or NOT_FOUND after a restart).
  final void Function(String code, String message) onJoinRejected;

  /// This player was removed from the game (`ABANDON`: they left, perhaps from another tab).
  final void Function(String reason) onKicked;
  final void Function(String playerId, bool online) onPresence;
  io.Socket? _socket;
  bool _forceRefresh = false;
  bool _authRetried = false;

  void connect() {
    final socket = io.io(
      launch.backendOrigin.toString(),
      io.OptionBuilder()
          .setTransports(['websocket', 'polling'])
          .setAuthFn((send) {
            final force = _forceRefresh;
            _forceRefresh = false;
            getToken(forceRefresh: force).then(
              (token) => send({'token': token ?? ''}),
              onError: (Object _) => send({'token': ''}),
            );
          })
          .enableForceNew()
          .enableReconnection()
          .build(),
    );
    _socket = socket;
    socket.onConnect((_) {
      _authRetried = false;
      onStatus(true);
      socket.emitWithAck(
        'join-game',
        {'gameId': launch.gameId, 'playerId': launch.viewerId},
        ack: (dynamic data) {
          if (data is Map && data['success'] == false) {
            onJoinRejected('${data['code']}', '${data['message']}');
          } else {
            _handleSnapshot(data);
          }
        },
      );
    });
    socket.onDisconnect((_) => onStatus(false));
    socket.onConnectError((error) {
      onStatus(false);
      onError('Connection failed: $error');
    });
    socket.on('game-state-sync', _handleSnapshot);
    socket.on('move-error', (dynamic data) {
      final message = data is Map ? data['message'] : null;
      onError(message is String ? message : 'That bid was not accepted.');
    });
    socket.on('player-exited', (dynamic data) {
      if (data is Map && data['playerId'] == launch.viewerId) onKicked('${data['reason']}');
    });
    socket.on('player-disconnected', (dynamic data) {
      if (data is Map && data['playerId'] is String) onPresence(data['playerId'] as String, false);
    });
    socket.on('player-reconnected', (dynamic data) {
      if (data is Map && data['playerId'] is String) onPresence(data['playerId'] as String, true);
    });
    socket.on('error', (dynamic data) {
      final message = data is Map ? data['message'] : null;
      // The server refused the handshake token: retry once with a force-refreshed one.
      if (message == 'Unauthorized' && !_authRetried) {
        _authRetried = true;
        _forceRefresh = true;
        socket.connect();
        return;
      }
      onError(message is String ? message : 'The game server rejected the request.');
    });
  }

  /// Opens or raises the standing bid on the open lot.
  void placeBid(int amount, int revision) =>
      _emit('place-bid', {'amount': amount, 'actionId': createActionId(), 'expectedRevision': revision});

  /// Concedes the open lot to the other player.
  void passLot(int revision) =>
      _emit('pass-lot', {'actionId': createActionId(), 'expectedRevision': revision});

  /// A spectator's vote for the better dream.
  void vote(String playerId) => _emit('cast-vote', {'playerId': playerId, 'actionId': createActionId()});

  void _emit(String event, Map<String, Object> payload) {
    final socket = _socket;
    if (socket == null || !socket.connected) {
      onError('You are reconnecting. Wait for the game to sync and try again.');
      return;
    }
    socket.emitWithAck(event, payload, ack: (dynamic response) {
      if (response is Map && response['success'] != true) {
        final message = response['message'];
        onError(message is String ? message : 'The game server rejected the request.');
      }
    });
  }

  /// A player leaving forfeits the match; a spectator leaving drops out of the vote.
  Future<void> leaveGame() async {
    final socket = _socket;
    if (socket == null || !socket.connected) throw StateError('The game is disconnected.');
    final completer = Completer<void>();
    socket.emitWithAck(
      'leave-game',
      {'gameId': launch.gameId},
      ack: (dynamic response) {
        if (response is Map && response['success'] == true) {
          completer.complete();
        } else {
          final message = response is Map ? response['message'] : null;
          completer
              .completeError(StateError(message is String ? message : 'The server did not confirm leaving.'));
        }
      },
    );
    await completer.future.timeout(const Duration(seconds: 8));
  }

  void dispose() {
    _socket?.dispose();
    _socket = null;
  }

  void _handleSnapshot(dynamic data) {
    try {
      if (data is! Map) throw const FormatException('Snapshot is not an object');
      final snapshot = GameSnapshot.fromJson(data.map((key, value) => MapEntry(key.toString(), value)));
      if (snapshot.gameId != launch.gameId) {
        throw const FormatException('Snapshot belongs to another game');
      }
      onSnapshot(snapshot);
    } on FormatException catch (error) {
      onError(error.message);
    }
  }
}
