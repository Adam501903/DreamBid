import 'dart:async';
import 'dart:math' as math;

// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../host/game_host.dart';
import '../models/game_launch_config.dart';
import '../models/game_snapshot.dart';
import '../scenes/scene_catalog.dart';
import '../state/game_controller.dart';
import '../widgets/dream_scene.dart';
import '../widgets/festive.dart';

const _gold = Color(0xFFFFC94D);
const _bad = Color(0xFFF87171);
const _muted = Colors.white70;

/// Frosted dark card with a faint gold rim; [glow] lights it up (whose turn it is, the winner).
BoxDecoration _card({bool glow = false, Color glowColor = _gold}) => BoxDecoration(
      gradient: const LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: [Color(0xF01E2233), Color(0xF00F1119)],
      ),
      borderRadius: BorderRadius.circular(20),
      border: Border.all(color: glow ? glowColor : _gold.withValues(alpha: 0.18), width: glow ? 2.5 : 1),
      boxShadow: [
        BoxShadow(color: Colors.black.withValues(alpha: 0.45), blurRadius: 18, offset: const Offset(0, 8)),
        if (glow) BoxShadow(color: glowColor.withValues(alpha: 0.45), blurRadius: 24, spreadRadius: 1),
      ],
    );

ButtonStyle _goldButton() => FilledButton.styleFrom(
      backgroundColor: _gold,
      foregroundColor: Colors.black,
      padding: const EdgeInsets.symmetric(vertical: 16, horizontal: 12),
      textStyle: const TextStyle(fontWeight: FontWeight.w900, fontSize: 15),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
    );

/// The game is laid out at no more than this size and scaled up on bigger screens, so a full-screen browser
/// gets a bigger game instead of a stretched one with tiny text.
const _designSize = Size(1400, 820);

/// Room the rest of a player panel needs besides its dream picture (header, picture margins, 4 item rows).
const _panelChromeHeight = 400.0;

/// How long a won item takes to fly from the auction to its new owner's dream.
const _flightDuration = Duration(milliseconds: 900);

/// How long the drumroll lasts before the winner is named.
const _suspenseDuration = Duration(milliseconds: 3200);

/// The embeddable Dream Bid game. Hosts provide the launch details and a [GameHost] adapter.
class DreamBidScreen extends StatefulWidget {
  const DreamBidScreen({super.key, required this.launch, required this.host, this.controller});

  final GameLaunchConfig launch;
  final GameHost host;

  /// Tests only: a controller that is already fed, used instead of connecting.
  @visibleForTesting
  final GameController? controller;

  @override
  State<DreamBidScreen> createState() => _DreamBidScreenState();
}

enum _Suspense { none, drumroll, revealed }

class _DreamBidScreenState extends State<DreamBidScreen> with SingleTickerProviderStateMixin {
  late final GameController _controller =
      widget.controller ?? GameController(launch: widget.launch, host: widget.host);
  late final Timer _clock;
  late final AnimationController _flight = AnimationController(vsync: this, duration: _flightDuration)
    ..addStatusListener((status) {
      if (status == AnimationStatus.completed && mounted) setState(() => _flying = null);
    });
  final _stackKey = GlobalKey();
  final _lotKey = GlobalKey();
  final _panelKeys = <String, GlobalKey>{};

  int _bid = 0;
  int _bidRevision = -1;

  /// The item in the air and where it goes, in the root stack's coordinates.
  ({String itemId, String ownerId, Offset from, Offset to})? _flying;
  String? _flownItemId;
  int? _seenRevision;
  bool? _wasOver;
  _Suspense _suspense = _Suspense.none;
  Timer? _suspenseTimer;

  @override
  void initState() {
    super.initState();
    if (widget.controller == null) _controller.connect();
    _controller.addListener(_onSnapshot);
    // Repaints the countdown; the deadline itself is the server's.
    _clock = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted && _controller.snapshot?.turnDeadlineMs != null) setState(() {});
    });
    WidgetsBinding.instance.addPostFrameCallback((_) => _onSnapshot());
  }

  @override
  void dispose() {
    _clock.cancel();
    _suspenseTimer?.cancel();
    _flight.dispose();
    _controller.removeListener(_onSnapshot);
    _controller.dispose();
    super.dispose();
  }

  bool get _reduceMotion => MediaQuery.maybeDisableAnimationsOf(context) ?? false;

  /// Starts the one-off effects a new snapshot calls for: an item flying to its owner, and the winner reveal.
  void _onSnapshot() {
    final snapshot = _controller.snapshot;
    if (!mounted || snapshot == null || snapshot.revision == _seenRevision) return;
    _seenRevision = snapshot.revision;
    if (_wasOver == false && snapshot.gameOver) {
      setState(() => _suspense = _reduceMotion ? _Suspense.revealed : _Suspense.drumroll);
      _suspenseTimer = Timer(_suspenseDuration, () {
        if (mounted) setState(() => _suspense = _Suspense.revealed);
      });
    }
    _wasOver = snapshot.gameOver;
    final lot = snapshot.lot;
    if (snapshot.phase == 'REVEAL' && lot?.ownerId != null && lot!.itemId != _flownItemId) {
      _flownItemId = lot.itemId;
      if (!_reduceMotion) {
        WidgetsBinding.instance.addPostFrameCallback((_) => _launchFlight(lot.itemId, lot.ownerId!));
      }
    }
  }

  void _launchFlight(String itemId, String ownerId) {
    Offset? centerOf(GlobalKey key) {
      final box = key.currentContext?.findRenderObject() as RenderBox?;
      final stack = _stackKey.currentContext?.findRenderObject() as RenderBox?;
      if (box == null || stack == null || !box.attached) return null;
      return box.localToGlobal(box.size.center(Offset.zero), ancestor: stack);
    }

    final from = centerOf(_lotKey);
    final to = centerOf(_panelKeys[ownerId] ?? GlobalKey());
    if (!mounted || from == null || to == null) return;
    setState(() => _flying = (itemId: itemId, ownerId: ownerId, from: from, to: to));
    _flight.forward(from: 0);
  }

  Future<void> _leave() async {
    final snapshot = _controller.snapshot;
    if (snapshot != null && !snapshot.gameOver && _controller.kickedReason == null) {
      final confirmed = await showDialog<bool>(
        context: context,
        builder: (context) => AlertDialog(
          title: const Text('Leave the game?'),
          content: Text(snapshot.isSpectator
              ? 'You will stop watching and lose your vote.'
              : 'Leaving now forfeits the match: your opponent wins.'),
          actions: [
            TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Stay')),
            FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('Leave')),
          ],
        ),
      );
      if (confirmed != true) return;
    }
    await _controller.leave();
  }

  @override
  Widget build(BuildContext context) {
    return Material(
      color: const Color(0xFF0B0E14),
      child: SafeArea(
        child: DefaultTextStyle.merge(
          style: const TextStyle(color: Colors.white),
          child: ListenableBuilder(listenable: _controller, builder: (context, _) => _body(context)),
        ),
      ),
    );
  }

  Widget _body(BuildContext context) {
    final snapshot = _controller.snapshot;
    if (_controller.connectionPhase == ConnectionPhase.failed) {
      return _Message(
        icon: Icons.error_outline,
        text: _controller.errorMessage ?? 'The game is unavailable.',
        onBack: _controller.leave,
        onRetry: _controller.canRetry ? _controller.connect : null,
      );
    }
    if (_controller.kickedReason != null) {
      return _Message(icon: Icons.logout, text: 'You left this game.', onBack: _controller.leave);
    }
    if (snapshot == null) {
      return _Message(icon: null, text: 'Connecting to the auction…', onBack: _controller.leave);
    }

    final self = snapshot.self;
    if (snapshot.revision != _bidRevision && self != null && self.canBid) {
      _bidRevision = snapshot.revision;
      _bid = self.minBid;
    }
    final scene = topicScenes[snapshot.topicId];
    return AmbientBackdrop(
      emojis: scene == null ? const [] : [scene.base, ...scene.items.values],
      animate: !_reduceMotion,
      child: LayoutBuilder(builder: (context, box) {
        final scale =
            math.max(1.0, math.min(box.maxWidth / _designSize.width, box.maxHeight / _designSize.height));
        if (scale == 1) return _game(snapshot);
        // The outer box forces the full screen size, so FittedBox scales the smaller layout up to fill it.
        return SizedBox(
          width: box.maxWidth,
          height: box.maxHeight,
          child: FittedBox(
            child:
                SizedBox(width: box.maxWidth / scale, height: box.maxHeight / scale, child: _game(snapshot)),
          ),
        );
      }),
    );
  }

  Widget _game(GameSnapshot snapshot) {
    return Stack(key: _stackKey, children: [
      LayoutBuilder(builder: (context, box) {
        final wide = box.maxWidth >= 900;
        // Keep each dream picture short enough that it and its item list fit on screen.
        final sceneMaxWidth = math.max(200.0, (box.maxHeight - _panelChromeHeight) * 4 / 3);
        final seats = snapshot.seatsFromMe;
        Widget panel(PlayerView player) => _PlayerPanel(
              key: _panelKeys.putIfAbsent(player.id, GlobalKey.new),
              snapshot: snapshot,
              player: player,
              isMe: player.id == snapshot.selfPlayerId,
              offline: _controller.offlinePlayerIds.contains(player.id),
              hiddenItemId: _flying?.ownerId == player.id ? _flying!.itemId : null,
              reduceMotion: _reduceMotion,
              sceneMaxWidth: sceneMaxWidth,
            );
        final center = _centerPanel(snapshot);
        return SingleChildScrollView(
          padding: const EdgeInsets.all(12),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            _header(snapshot),
            const SizedBox(height: 10),
            if (wide)
              Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Expanded(child: panel(seats[0])),
                const SizedBox(width: 12),
                SizedBox(width: 340, child: center),
                const SizedBox(width: 12),
                Expanded(child: panel(seats[1])),
              ])
            else if (box.maxWidth >= 600) ...[
              Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Expanded(child: panel(seats[0])),
                const SizedBox(width: 8),
                Expanded(child: panel(seats[1])),
              ]),
              const SizedBox(height: 12),
              center,
            ] else ...[
              // Phones: the auction first, then each dream full width.
              center,
              const SizedBox(height: 12),
              panel(seats[0]),
              const SizedBox(height: 12),
              panel(seats[1]),
            ],
            if (_controller.errorMessage != null)
              Padding(
                padding: const EdgeInsets.only(top: 10),
                child: Text(_controller.errorMessage!, style: const TextStyle(color: _bad)),
              ),
          ]),
        );
      }),
      if (_flying != null) _flightLayer(snapshot.topicId),
      if (_suspense != _Suspense.none && snapshot.gameOver)
        _SuspenseOverlay(
          snapshot: snapshot,
          revealed: _suspense == _Suspense.revealed,
          onContinue: () => setState(() => _suspense = _Suspense.none),
        ),
    ]);
  }

  Widget _flightLayer(String topicId) {
    final flying = _flying!;
    return Positioned.fill(
      child: IgnorePointer(
        child: Stack(children: [
          AnimatedBuilder(
            animation: _flight,
            builder: (context, child) {
              final t = Curves.easeInOutCubic.transform(_flight.value);
              final at = Offset.lerp(flying.from, flying.to, t)!;
              // Arcs upward on the way, grows then shrinks into the scene.
              final lift = -80 * (1 - (2 * t - 1) * (2 * t - 1));
              final scale = 1.6 - 0.9 * t + 0.6 * (1 - (2 * t - 1).abs());
              return Positioned(
                left: at.dx - 40,
                top: at.dy - 40 + lift,
                width: 80,
                height: 80,
                child: Transform.scale(scale: scale, child: child),
              );
            },
            child: FittedBox(
                child: Text(itemEmoji(topicId, flying.itemId), style: const TextStyle(fontSize: 64))),
          ),
        ]),
      ),
    );
  }

  Widget _header(GameSnapshot snapshot) {
    final seconds = _controller.secondsToDeadline;
    final timed = snapshot.phase == 'BIDDING' || snapshot.phase == 'VOTING';
    return Row(children: [
      TextButton.icon(
        onPressed: _leave,
        icon: const Icon(Icons.arrow_back),
        label: Text(snapshot.gameOver ? 'BACK' : 'LEAVE'),
      ),
      const SizedBox(width: 8),
      Text(topicScenes[snapshot.topicId]?.base ?? '🎁', style: const TextStyle(fontSize: 28)),
      const SizedBox(width: 8),
      Expanded(flex: 3, child: GoldText(snapshot.topicName, size: 26)),
      // Wraps onto a second line on narrow screens instead of running off the edge.
      Expanded(
        flex: 2,
        child: Wrap(alignment: WrapAlignment.end, runSpacing: 4, children: [
          if (_controller.connectionPhase == ConnectionPhase.reconnecting)
            const _Chip(icon: Icons.wifi_off, text: 'Reconnecting', color: _bad),
          if (snapshot.isSpectator) const _Chip(icon: Icons.visibility, text: 'Spectating'),
          if (snapshot.spectators.isNotEmpty)
            _Chip(icon: Icons.groups, text: '${snapshot.spectators.length} watching'),
          if (!snapshot.gameOver && snapshot.phase != 'VOTING')
            _Chip(icon: Icons.gavel, text: 'Lot ${snapshot.currentLot + 1}/${snapshot.lotCount}'),
          if (seconds != null && timed)
            _Chip(icon: Icons.timer_outlined, text: '${seconds}s', color: seconds <= 5 ? _bad : null),
        ]),
      ),
    ]);
  }

  Widget _centerPanel(GameSnapshot snapshot) {
    final lot = snapshot.lot;
    final children = <Widget>[];
    if (snapshot.gameOver) {
      children.add(_Result(snapshot: snapshot, onBack: _controller.leave));
    } else if (snapshot.phase == 'VOTING') {
      children.add(_Voting(snapshot: snapshot, onVote: _controller.vote));
    } else if (lot != null) {
      children
        ..add(_LotCard(
            key: _lotKey,
            topicId: snapshot.topicId,
            lot: lot,
            lotNumber: snapshot.currentLot + 1,
            hidden: _flying?.itemId == lot.itemId,
            animate: !_reduceMotion))
        ..add(const SizedBox(height: 10));
      if (snapshot.phase == 'REVEAL') {
        children.add(_Outcome(snapshot: snapshot, lot: lot));
      } else {
        children
          ..add(_BidHistory(snapshot: snapshot, lot: lot))
          ..add(const SizedBox(height: 10))
          ..add(_controls(snapshot, lot));
      }
    }
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: _card(),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children),
    );
  }

  Widget _controls(GameSnapshot snapshot, LotView lot) {
    final self = snapshot.self;
    final turn = snapshot.player(snapshot.turnPlayerId);
    if (self == null || !self.canBid) {
      final waiting = self?.isSpectator ?? true ? '${turn.name} is deciding…' : 'Waiting for ${turn.name}…';
      return Column(children: [
        Text(turn.bot ? '🤖' : '🤔', style: const TextStyle(fontSize: 32)),
        Text(waiting, textAlign: TextAlign.center, style: const TextStyle(color: _muted, fontSize: 16)),
      ]);
    }
    final standing = lot.highBid;
    final pass = OutlinedButton.icon(
      style: OutlinedButton.styleFrom(
        foregroundColor: Colors.white,
        side: const BorderSide(color: Colors.white38, width: 1.5),
        padding: const EdgeInsets.symmetric(vertical: 16, horizontal: 12),
        textStyle: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      ),
      onPressed: _controller.pass,
      icon: const Icon(Icons.front_hand),
      label: Text(lot.isBad ? 'Take it' : 'Let it go'),
    );
    if (self.mustPass) {
      return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text('You only have ${self.maxBid} DT: you cannot raise.', textAlign: TextAlign.center),
        const SizedBox(height: 8),
        pass,
      ]);
    }
    final amount = _bid.clamp(self.minBid, self.maxBid);
    void set(int value) => setState(() => _bid = value.clamp(self.minBid, self.maxBid));
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Row(mainAxisAlignment: MainAxisAlignment.center, children: [
        IconButton.filled(
            style: IconButton.styleFrom(backgroundColor: _gold, foregroundColor: Colors.black),
            iconSize: 28,
            tooltip: 'Lower bid',
            onPressed: amount > self.minBid ? () => set(amount - 1) : null,
            icon: const Icon(Icons.remove)),
        SizedBox(
          width: 130,
          child: AnimatedSwitcher(
            duration: const Duration(milliseconds: 220),
            transitionBuilder: (child, animation) => ScaleTransition(
              scale: Tween(begin: 1.5, end: 1.0)
                  .animate(CurvedAnimation(parent: animation, curve: Curves.easeOutBack)),
              child: FadeTransition(opacity: animation, child: child),
            ),
            child: Text('$amount DT',
                key: ValueKey(amount),
                textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 34, fontWeight: FontWeight.w900, color: _gold, shadows: [
                  Shadow(color: Color(0x88FF8A3D), blurRadius: 16),
                ])),
          ),
        ),
        IconButton.filled(
            style: IconButton.styleFrom(backgroundColor: _gold, foregroundColor: Colors.black),
            iconSize: 28,
            tooltip: 'Raise bid',
            onPressed: amount < self.maxBid ? () => set(amount + 1) : null,
            icon: const Icon(Icons.add)),
      ]),
      const SizedBox(height: 10),
      Row(children: [
        Expanded(
          child: FilledButton.icon(
            style: _goldButton(),
            onPressed: () => _controller.placeBid(amount),
            icon: const Icon(Icons.gavel),
            label: Text(standing == null ? 'Open at $amount DT' : 'Raise to $amount DT'),
          ),
        ),
        if (self.canPass) ...[
          const SizedBox(width: 8),
          Expanded(child: pass),
        ],
      ]),
    ]);
  }
}

class _PlayerPanel extends StatelessWidget {
  const _PlayerPanel({
    super.key,
    required this.snapshot,
    required this.player,
    required this.isMe,
    required this.offline,
    required this.hiddenItemId,
    required this.reduceMotion,
    required this.sceneMaxWidth,
  });

  final GameSnapshot snapshot;
  final PlayerView player;
  final bool isMe;
  final bool offline;

  /// The item still flying here: it appears in the dream once it lands.
  final String? hiddenItemId;
  final bool reduceMotion;
  final double sceneMaxWidth;

  @override
  Widget build(BuildContext context) {
    final owned = player.itemIds.toSet()..remove(hiddenItemId);
    final names = snapshot.lots.where((lot) => owned.contains(lot.itemId)).map((lot) => lot.name);
    final winner = snapshot.gameOver && snapshot.winnerId == player.id;
    final onTurn = snapshot.phase == 'BIDDING' && snapshot.turnPlayerId == player.id;
    return AnimatedContainer(
      duration: const Duration(milliseconds: 300),
      padding: const EdgeInsets.all(12),
      decoration: _card(glow: winner || onTurn),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          CircleAvatar(
            radius: 16,
            backgroundColor: isMe ? _gold : const Color(0xFF8B5CF6),
            foregroundColor: isMe ? Colors.black : Colors.white,
            child: Text(player.bot ? '🤖' : player.name.characters.first.toUpperCase(),
                style: const TextStyle(fontWeight: FontWeight.w900)),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(isMe ? 'You · ${player.name}' : player.name,
                style: const TextStyle(fontWeight: FontWeight.w700), overflow: TextOverflow.ellipsis),
          ),
          if (offline) const Icon(Icons.wifi_off, size: 16, color: _bad),
          if (onTurn) const Text('bidding…  ', style: TextStyle(color: _gold, fontSize: 12)),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
            decoration: BoxDecoration(
              color: _gold.withValues(alpha: 0.12),
              borderRadius: BorderRadius.circular(30),
              border: Border.all(color: _gold.withValues(alpha: 0.5)),
            ),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              const Text('🪙', style: TextStyle(fontSize: 20)),
              const SizedBox(width: 4),
              CountUp(
                value: player.money,
                suffix: ' DT',
                style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w900, color: _gold),
              ),
            ]),
          ),
        ]),
        const SizedBox(height: 8),
        Semantics(
          label: "${player.name}'s ${snapshot.topicName.toLowerCase()}: "
              '${names.isEmpty ? snapshot.topicBase : '${snapshot.topicBase} with ${names.join(', ')}'}',
          image: true,
          child: ExcludeSemantics(
            child: Center(
              child: ConstrainedBox(
                constraints: BoxConstraints(maxWidth: sceneMaxWidth),
                child: DreamScene(
                  topicId: snapshot.topicId,
                  ownedItemIds: owned,
                  previewItemId: snapshot.phase == 'BIDDING' ? snapshot.lot?.itemId : null,
                  reduceMotion: reduceMotion,
                ),
              ),
            ),
          ),
        ),
        const SizedBox(height: 8),
        Wrap(spacing: 6, runSpacing: 6, children: [
          _Chip(
              icon: Icons.inventory_2_outlined, text: '${player.itemIds.length}/${snapshot.maxItems} items'),
        ]),
        // What they got, one under the other, in the order they got it.
        for (final itemId in player.itemIds.where(owned.contains))
          _ItemRow(
              snapshot: snapshot,
              lot: snapshot.lots.firstWhere((lot) => lot.itemId == itemId),
              owner: player),
      ]),
    );
  }
}

/// The lot on a spotlight stage: gold light for an upgrade, red for a disaster.
/// One acquired item under a player's dream: what it is and what it cost them (points once the game is over).
class _ItemRow extends StatelessWidget {
  const _ItemRow({required this.snapshot, required this.lot, required this.owner});

  final GameSnapshot snapshot;
  final LotView lot;
  final PlayerView owner;

  @override
  Widget build(BuildContext context) {
    final (cost, costColor) = lot.auto
        ? ('free', const Color(0xFF60A5FA))
        : lot.payerId == owner.id
            ? ('${lot.price} DT', _gold)
            : ('stuck', _bad);
    final points = lot.points;
    return TweenAnimationBuilder<double>(
      key: ValueKey(lot.itemId),
      tween: Tween(begin: 0, end: 1),
      duration: const Duration(milliseconds: 450),
      curve: Curves.easeOutBack,
      builder: (context, t, child) => Opacity(
        opacity: t.clamp(0, 1),
        child: Transform.translate(offset: Offset(0, 12 * (1 - t)), child: child),
      ),
      child: Container(
        margin: const EdgeInsets.only(top: 6),
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        decoration: BoxDecoration(
          color: (lot.isBad ? _bad : Colors.white).withValues(alpha: lot.isBad ? 0.12 : 0.05),
          borderRadius: BorderRadius.circular(12),
          border: Border(left: BorderSide(color: lot.isBad ? _bad : _gold, width: 3)),
        ),
        child: Row(children: [
          Text(itemEmoji(snapshot.topicId, lot.itemId), style: const TextStyle(fontSize: 22)),
          const SizedBox(width: 10),
          Expanded(
            child: Text(lot.name,
                style: const TextStyle(fontWeight: FontWeight.w700), overflow: TextOverflow.ellipsis),
          ),
          Text(cost, style: TextStyle(color: costColor, fontWeight: FontWeight.w800)),
          if (points != null) ...[
            const SizedBox(width: 10),
            Text('${points > 0 ? '+' : ''}$points pts',
                style: TextStyle(
                    color: points > 0 ? const Color(0xFF4ADE80) : _bad, fontWeight: FontWeight.w900)),
          ],
        ]),
      ),
    );
  }
}

class _LotCard extends StatelessWidget {
  const _LotCard({
    super.key,
    required this.topicId,
    required this.lot,
    required this.lotNumber,
    required this.hidden,
    required this.animate,
  });

  final String topicId;
  final LotView lot;
  final int lotNumber;

  /// The emoji is in flight to its owner.
  final bool hidden;
  final bool animate;

  @override
  Widget build(BuildContext context) {
    final light = lot.isBad ? _bad : _gold;
    return Column(children: [
      Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 3),
        decoration: BoxDecoration(color: light, borderRadius: BorderRadius.circular(20)),
        child: Text('LOT $lotNumber',
            style: const TextStyle(color: Colors.black, fontWeight: FontWeight.w900, letterSpacing: 2)),
      ),
      const SizedBox(height: 6),
      Container(
        width: 150,
        height: 130,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          gradient: RadialGradient(colors: [light.withValues(alpha: 0.45), light.withValues(alpha: 0)]),
        ),
        child: Opacity(
          opacity: hidden ? 0 : 1,
          child: Bob(
            animate: animate,
            child: Text(itemEmoji(topicId, lot.itemId), style: const TextStyle(fontSize: 72)),
          ),
        ),
      ),
      Text(lot.name,
          textAlign: TextAlign.center, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900)),
    ]);
  }
}

class _BidHistory extends StatelessWidget {
  const _BidHistory({required this.snapshot, required this.lot});

  final GameSnapshot snapshot;
  final LotView lot;

  @override
  Widget build(BuildContext context) {
    if (lot.bids.isEmpty) return const SizedBox.shrink();
    return Wrap(alignment: WrapAlignment.center, spacing: 6, runSpacing: 6, children: [
      for (final (index, bid) in lot.bids.indexed)
        TweenAnimationBuilder<double>(
          key: ValueKey(index),
          tween: Tween(begin: 0, end: 1),
          duration: const Duration(milliseconds: 350),
          builder: (context, t, child) => Transform.scale(scale: 0.6 + 0.4 * t, child: child),
          child: _BidBubble(
            text:
                '${bid.playerId == snapshot.selfPlayerId ? 'You' : snapshot.player(bid.playerId).name}: ${bid.amount} DT',
            latest: index == lot.bids.length - 1,
            mine: bid.playerId == snapshot.selfPlayerId,
          ),
        ),
    ]);
  }
}

class _BidBubble extends StatelessWidget {
  const _BidBubble({required this.text, required this.latest, required this.mine});

  final String text;
  final bool latest;
  final bool mine;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
      decoration: BoxDecoration(
        color: latest ? _gold : Colors.white.withValues(alpha: 0.08),
        borderRadius: BorderRadius.only(
          topLeft: const Radius.circular(14),
          topRight: const Radius.circular(14),
          bottomLeft: Radius.circular(mine ? 14 : 2),
          bottomRight: Radius.circular(mine ? 2 : 14),
        ),
      ),
      child: Text(text,
          style: TextStyle(
              color: latest ? Colors.black : Colors.white70,
              fontWeight: latest ? FontWeight.w900 : FontWeight.w600)),
    );
  }
}

class _Outcome extends StatelessWidget {
  const _Outcome({required this.snapshot, required this.lot});

  final GameSnapshot snapshot;
  final LotView lot;

  @override
  Widget build(BuildContext context) {
    String who(String? id) => id == snapshot.selfPlayerId ? 'You' : snapshot.player(id).name;
    final owner = who(lot.ownerId);
    final String text;
    if (lot.auto) {
      final full = snapshot.players.firstWhere((player) => player.id != lot.ownerId);
      text = '${who(full.id)} ${full.id == snapshot.selfPlayerId ? 'are' : 'is'} full: it goes to $owner.';
    } else if (lot.isBad) {
      text = '${who(lot.payerId)} paid ${lot.price} DT to dodge it. $owner got stuck with it!';
    } else {
      text = '$owner won it for ${lot.price} DT!';
    }
    final mine = lot.ownerId == snapshot.selfPlayerId;
    final stamp = lot.auto
        ? const Stamp(text: 'FREE!', color: Color(0xFF60A5FA))
        : lot.isBad
            ? Stamp(text: mine ? 'STUCK!' : 'DODGED!', color: mine ? _bad : const Color(0xFF4ADE80))
            : const Stamp(text: 'SOLD!', color: _gold);
    return Column(children: [
      stamp,
      const SizedBox(height: 12),
      Text(text,
          textAlign: TextAlign.center, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
    ]);
  }
}

class _Voting extends StatelessWidget {
  const _Voting({required this.snapshot, required this.onVote});

  final GameSnapshot snapshot;
  final void Function(String playerId) onVote;

  @override
  Widget build(BuildContext context) {
    final self = snapshot.self;
    final voted = snapshot.spectators.where((spectator) => spectator.voted).length;
    final progress = Text('$voted/${snapshot.spectators.length} votes in',
        textAlign: TextAlign.center, style: const TextStyle(color: _muted));
    if (self == null || !self.isSpectator) {
      return Column(children: [
        const Text('🗳️', style: TextStyle(fontSize: 48)),
        const Text('The spectators are judging your dreams…',
            textAlign: TextAlign.center, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
        const SizedBox(height: 6),
        progress,
      ]);
    }
    if (!self.canVote) {
      return Column(children: [
        Text('You voted for ${snapshot.player(self.vote).name}.',
            textAlign: TextAlign.center, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
        const SizedBox(height: 6),
        progress,
      ]);
    }
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Text('Which ${snapshot.topicName.toLowerCase()} is better?',
          textAlign: TextAlign.center, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
      const SizedBox(height: 10),
      for (final player in snapshot.players)
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: FilledButton.icon(
            style: _goldButton(),
            onPressed: () => onVote(player.id),
            icon: const Text('🗳️', style: TextStyle(fontSize: 18)),
            label: Text('Vote for ${player.name}'),
          ),
        ),
      progress,
    ]);
  }
}

/// "And the winner is…", then the name.
class _SuspenseOverlay extends StatelessWidget {
  const _SuspenseOverlay({required this.snapshot, required this.revealed, required this.onContinue});

  final GameSnapshot snapshot;
  final bool revealed;
  final VoidCallback onContinue;

  @override
  Widget build(BuildContext context) {
    final winner = snapshot.winnerId == null ? null : snapshot.player(snapshot.winnerId);
    return Positioned.fill(
      child: Stack(children: [
        // Opaque, so the results stay hidden until the reveal is over.
        const Positioned.fill(child: ColoredBox(color: Color(0xFF07080D))),
        Positioned.fill(
          child: DecoratedBox(
            decoration: BoxDecoration(
              gradient: RadialGradient(
                radius: 1.1,
                colors: [
                  (revealed ? _gold : const Color(0xFF8B5CF6)).withValues(alpha: 0.35),
                  const Color(0xF2000000),
                ],
              ),
            ),
          ),
        ),
        if (revealed && winner != null) const Positioned.fill(child: ConfettiBurst()),
        Center(
          child: AnimatedSwitcher(
            duration: const Duration(milliseconds: 500),
            transitionBuilder: (child, animation) => ScaleTransition(
              scale: CurvedAnimation(parent: animation, curve: Curves.elasticOut),
              child: FadeTransition(opacity: animation, child: child),
            ),
            child: !revealed
                ? const Column(key: ValueKey('drumroll'), mainAxisSize: MainAxisSize.min, children: [
                    _Pulse(child: Text('🥁', style: TextStyle(fontSize: 72))),
                    SizedBox(height: 12),
                    Text('And the winner is…', style: TextStyle(fontSize: 28, fontWeight: FontWeight.w900)),
                  ])
                : Column(key: const ValueKey('winner'), mainAxisSize: MainAxisSize.min, children: [
                    Text(winner == null ? '🤝' : '🏆', style: const TextStyle(fontSize: 72)),
                    const SizedBox(height: 8),
                    GoldText(winner == null ? "It's a draw!" : winner.name,
                        size: 48, textAlign: TextAlign.center),
                    const SizedBox(height: 8),
                    Text(_reason(snapshot),
                        textAlign: TextAlign.center, style: const TextStyle(color: _muted)),
                    const SizedBox(height: 16),
                    FilledButton(
                        style: _goldButton(), onPressed: onContinue, child: const Text('SEE THE DREAMS')),
                  ]),
          ),
        ),
      ]),
    );
  }
}

String _reason(GameSnapshot snapshot) {
  final votes = snapshot.votes ?? const {};
  final scores = snapshot.players.map((player) => player.score ?? 0).toList()..sort((a, b) => b - a);
  final tally = snapshot.players.map((player) => votes[player.id] ?? 0).toList()..sort((a, b) => b - a);
  return switch (snapshot.decidedBy) {
    'votes' => 'Spectators voted ${tally[0]} to ${tally[1]}.',
    'points' when snapshot.spectators.isEmpty => 'Decided by points: ${scores[0]} to ${scores[1]}.',
    'points' => 'Votes tied ${tally[0]}–${tally[1]}: decided by points, ${scores[0]} to ${scores[1]}.',
    'forfeit' => '${snapshot.player(snapshot.forfeitedBy).name} left the game.',
    _ => 'Same votes and same points!',
  };
}

class _Pulse extends StatefulWidget {
  const _Pulse({required this.child});

  final Widget child;

  @override
  State<_Pulse> createState() => _PulseState();
}

class _PulseState extends State<_Pulse> with SingleTickerProviderStateMixin {
  late final AnimationController _beat =
      AnimationController(vsync: this, duration: const Duration(milliseconds: 180))..repeat(reverse: true);

  @override
  void dispose() {
    _beat.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) =>
      ScaleTransition(scale: Tween(begin: 0.9, end: 1.15).animate(_beat), child: widget.child);
}

class _Result extends StatelessWidget {
  const _Result({required this.snapshot, required this.onBack});

  final GameSnapshot snapshot;
  final VoidCallback onBack;

  @override
  Widget build(BuildContext context) {
    final winner = snapshot.winnerId == null ? null : snapshot.player(snapshot.winnerId);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Text(winner == null ? "It's a draw!" : '🏆 ${winner.name} wins',
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w900, color: _gold)),
      Text(_reason(snapshot), textAlign: TextAlign.center, style: const TextStyle(color: _muted)),
      const SizedBox(height: 10),
      for (final player in snapshot.players) ...[
        Text(
          '${player.name}: ${player.score ?? 0} pts'
          '${snapshot.votes == null || snapshot.spectators.isEmpty ? '' : ' · ${snapshot.votes![player.id] ?? 0} vote${snapshot.votes![player.id] == 1 ? '' : 's'}'}',
          style: const TextStyle(fontWeight: FontWeight.w700),
        ),
        Text('${player.money} DT left', style: const TextStyle(color: _muted)),
        const SizedBox(height: 8),
      ],
      FilledButton(style: _goldButton(), onPressed: onBack, child: const Text('BACK TO LOBBY')),
    ]);
  }
}

class _Chip extends StatelessWidget {
  const _Chip({required this.icon, required this.text, this.color});

  final IconData icon;
  final String text;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final tint = color ?? _muted;
    return Container(
      margin: const EdgeInsets.only(left: 4),
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(color: tint.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(20)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        Icon(icon, size: 14, color: tint),
        const SizedBox(width: 4),
        Flexible(
          child: Text(text,
              style: TextStyle(fontSize: 13, color: tint, fontWeight: FontWeight.w600),
              overflow: TextOverflow.ellipsis),
        ),
      ]),
    );
  }
}

class _Message extends StatelessWidget {
  const _Message({required this.icon, required this.text, required this.onBack, this.onRetry});

  final IconData? icon;
  final String text;
  final Future<void> Function() onBack;
  final Future<void> Function()? onRetry;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          if (icon == null) const CircularProgressIndicator() else Icon(icon, size: 48, color: _muted),
          const SizedBox(height: 16),
          Text(text, textAlign: TextAlign.center),
          const SizedBox(height: 16),
          Wrap(spacing: 12, children: [
            if (onRetry != null) OutlinedButton(onPressed: onRetry, child: const Text('RETRY')),
            FilledButton(onPressed: onBack, child: const Text('BACK')),
          ]),
        ]),
      ),
    );
  }
}
