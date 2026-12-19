# Dream Bid backend

Authoritative NestJS + Socket.IO server for Dream Bid, a 1v1 sealed-bid auction: each player has 20 DT to build the best dream (house, car, island…) from 8 lots, 2 of which are disasters to dodge. Rules: [docs/GAME_RULES.md](docs/GAME_RULES.md). Protocol: [docs/PROTOCOL.md](docs/PROTOCOL.md). Handover: [docs/INTEGRATION.md](docs/INTEGRATION.md).

## Local setup

Requires Node.js 22+.

```sh
cp .env.example .env
npm ci
npm run start:dev
```

Then open the standalone app (`dreambid-flutter/app`, see its README): create a lobby, have others join from other windows, and start. Starting alone plays the bot.

To create a platform-style match from the command line instead (signed `initialize`, prints the game ID):

```sh
npm run dev:launch -- --players=alice=Alice,bob=Bob
```

and open the example host (`dreambid-flutter/example_host`) with `--dart-define=GAME_ID=<id> --dart-define=PLAYER_ID=alice` (and `bob` in a second window). `DEV_AUTH_ENABLED=true` accepts `dev:<player-id>` tokens; it cannot start in production. For Firebase, set `DEV_AUTH_ENABLED=false`, `FIREBASE_PROJECT_ID`, and Application Default Credentials.

### Platform reporting

Matches created through `initialize` report heartbeat, player exits, match finish and session end. Dev lobby games never report. To watch the reports locally:

```sh
npm run platform:stub                    # port 3000, matches PLATFORM_URL_DEV
curl localhost:3000/_stub/calls
```

Leave `PLATFORM_URL_DEV` empty to turn reporting off.

## Checks

```sh
npm run lint
npm run build
npm test                                 # UPDATE_FIXTURES=1 npm test regenerates docs/fixtures
```

`/health/live` and `/health/ready` are liveness/readiness probes.
