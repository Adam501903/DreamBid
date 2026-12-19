# Flutter integration

The reusable package is `packages/dreambid_game`; the developer shell is `app/`; `example_host/` is a minimal second host. The package does not initialize Firebase, create a `MaterialApp`, own navigation, or import ElBat7a code.

## Host setup

Add a path dependency on `dreambid_game` (no assets to register) and open the screen:

```dart
DreamBidScreen(
  launch: GameLaunchConfig(
    gameTypeId: assignedGameTypeId,
    matchId: platformMatchId,
    gameId: backendGameId,
    backendOrigin: Uri.parse(gameBackendOrigin),
    viewerId: firebaseUid,
    viewerName: displayName,
    role: GameViewerRole.player,
  ),
  host: ElBat7aDreamBidHost(...),
)
```

Implement `GameHost`:

- `getIdToken({forceRefresh})`: the Firebase ID token. Called on every (re)connect, and with `forceRefresh: true` after an auth rejection.
- `buildAvatar`: the platform avatar widget (unused by the current screen, kept for the shared seam).
- `onGameFinished(gameId)`: called once when the final snapshot arrives; release host session state.
- `onLeaveRequested` / `onReturnToLobby`: navigation. Leaving mid-game forfeits after a confirmation dialog.

Topic and bid time come from the platform's signed `initialize` (`gameConfig.topic`, `gameConfig.turnTimeoutSeconds`), not from the embed. `StandaloneGameHost` is a development adapter returning `dev:<player-id>`; the backend accepts that only with `DEV_AUTH_ENABLED=true`.

## Visualization

## Game flow on screen

- The open lot only: upcoming items are never sent, so there is no list of what's next.
- Open auction: bid history chips, then Raise / Let it go (or Take it, for disasters) on your turn.
- When a lot resolves its emoji flies from the auction card into the winner's dream, where it lands as a layer.
- Lots handed out after a player is full appear one at a time.
- Points and scores are hidden until the end. Spectators get vote buttons; players see the vote progress.
- Game over: a drumroll, "And the winner is…", then the name and why (votes or points), then the full results.

## Visualization

Each player has a scene for the topic: the shared base (e.g. 🏠 "an average house") plus one layer per item (`lib/src/scenes/scene_catalog.dart`, 20 topics × 8 items, each in a fixed slot). All 8 layers are always built and only faded/scaled in when owned, so every one of the 256 combinations shows instantly and nothing is generated at play time. The lot on offer is drawn faintly where it would go; owned bad items glow red. Reduced-motion turns the animations off.

`test/scene_catalog_test.dart` checks the catalog against the backend's `docs/fixtures/topics.json`, so a new backend item cannot ship without its layer. Unknown items fall back to 🎁.

Art is system emoji rendered by Flutter (Noto Color Emoji on web/Android); no image files are bundled. English only.
