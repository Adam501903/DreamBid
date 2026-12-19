# Integration handover

The module is independently runnable; its screen embeds through the adapter in [`dreambid-flutter/docs/INTEGRATION.md`](../../dreambid-flutter/docs/INTEGRATION.md). Placeholders below await the ElBat7a maintainer.

```yaml
game:
  slug: dreambid
  display_name: Dream Bid
  platform_game_type_id: <assigned-by-maintainer>
  rulebook: docs/GAME_RULES.md
  player_counts: [2]
  teams: false
  score_direction: higher
  rounds_per_match: one auction of 8 lots
  config_schema: "gameConfig: { topic?: one of the 20 IDs in src/domain/topics.ts, turnTimeoutSeconds?: integer 10-300 }; any other key is rejected"
  config_defaults: { topic: random, turnTimeoutSeconds: 20 }
capabilities:
  spectators: false   # spectators and votes exist only in dev lobbies; platform matches are 2 players
  bots: [dev-lobby solo bot only]
  practice: false
  tournaments: false
backend:
  repository: ./dreambid-backend
  revision: local-workspace
  runtime: Node.js >=22 (tested with 26.15.0)
  install_command: npm ci
  start_command: npm run build && npm run start
  test_command: npm test
  backend_origin_env: GAME_BACKEND_URL_DEV / GAME_BACKEND_URL_PROD
  platform_base_url_env: PLATFORM_URL_DEV / PLATFORM_URL_PROD (chosen by CURRENT_ENV; required in production)
  initialize_path: /api/games/initialize
  health_paths: [/health/live, /health/ready]
  socket_path: /socket.io
  socket_namespace: /
  protocol_version: 1
  protocol_document: docs/PROTOCOL.md
  persistence: process memory
  restart_policy: cancel volatile instances (a restart loses running games; internal-status then reports them ended)
  scaling_model: single process and single replica only
  settlement_reconciliation: "in-memory outbox with retries; POST /api/games/internal/settlements lists pending/exhausted reports, POST /api/games/internal/settlements/retry requeues them; undelivered reports are lost on restart (count logged)"
flutter:
  repository: ./dreambid-flutter
  revision: local-workspace
  flutter_version: 3.50.3 (tested)
  dart_version: 3.14.3 (tested)
  package_name: dreambid_game
  exported_entrypoint: lib/dreambid_game.dart
  screen_constructor: DreamBidScreen({required launch, required host})
  standalone_command: cd app && flutter run -d chrome
  test_command: flutter test (in packages/dreambid_game, app and example_host)
  supported_platforms: [web]
  orientation: responsive portrait and landscape
  locales: [en]
  host_adapter: dreambid-flutter/docs/INTEGRATION.md
  asset_manifest: none (scenes are system emoji drawn by Flutter; no bundled art)
  dependency_setup: packages/dreambid_game/pubspec.yaml and app/pubspec.yaml
verification:
  test_report: npm run lint + npm run build + npm test; flutter analyze/test for the package, app and example_host; flutter build web for app
  two_client_demo: automated in test/gateway.spec.ts (signed initialize, two socket clients play a full match, sealed bids checked, one reconnects, leave forfeits); manual steps in README.md
  embedded_host_demo: dreambid-flutter/example_host
  known_limitations:
    - game type ID and production URLs await maintainer assignment
    - no persistence; a restart loses running games
    - no ranked stats submission (match finish sends statsAlreadyProcessed false)
    - spectating/voting and the bot only in dev lobbies; platform matches are plain 1v1 decided by points
    - English only
    - emoji rendering depends on the device's emoji font
    - web built and tested; native builds need verification
```

## Required platform work before release

1. Assign the game type ID; register catalog metadata, URL routing, the fixed 2-player seat policy and the `topic` / `turnTimeoutSeconds` lobby options.
2. Configure the production Firebase project, HMAC secret, HTTPS origin, CORS allowlist and single-replica backend URL.
3. Confirm the result policy: a forfeit is reported as a played match (`win` for the remaining player, `lose` for the leaver), not a cancellation.
4. Decide on ranked stats; until then match finish sends `statsAlreadyProcessed: false`.
5. Run the lifecycle contract against a real platform instance (only the local stub was used).

## Development lobbies (not a platform feature)

`/api/dev/lobbies` follows the BlackJack dev lobby: create/join (public or private with passcode)/leave/start, 2–6 people, the host starts. It exists only when `NODE_ENV !== production` and `DEV_AUTH_ENABLED=true`, and ElBat7a must not call it. To bring the draft + spectator vote to the platform, `initialize` would need a spectator roster; that is an open question for the maintainer.
