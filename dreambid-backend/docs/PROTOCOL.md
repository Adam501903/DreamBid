# Dream Bid protocol (v1)

NestJS HTTP and Socket.IO on the default namespace and `/socket.io` path. HTTP game routes are below `/api/games`. Human clients send a Firebase ID token as `Authorization: Bearer <id-token>` or Socket.IO `auth: { token }`. The local-only `dev:<player-id>` token is accepted only with `DEV_AUTH_ENABLED=true` and refused when `NODE_ENV=production`.

Socket snapshots are full, player-specific projections (`projectForPlayer`). A successful transition increments `revision`; clients apply snapshots in revision order.

**Command envelope and concurrency:** bids and passes are turn actions: they carry `expectedRevision`, and a stale one is rejected with `STALE_REVISION`. Votes are simultaneous and carry no revision. `actionId` is unique per game and actor; replaying it with the same payload returns the recorded revision. The actor is the verified token identity; the game is the one the socket joined.

Routes under `/api/dev/...` are **development only** (refused unless `NODE_ENV !== production` and `DEV_AUTH_ENABLED=true`). ElBat7a must never call them.

| Direction | Name/path | Request / response |
|---|---|---|
| Platform → backend | `POST /api/games/initialize` | Internal HMAC. `matchId`, exactly 2 `players[{id,name}]`, optional `allowSpectating:false`, optional `gameConfig: { topic?, turnTimeoutSeconds? }`. Returns `{success,data:{gameId,matchId}}`. Idempotent per `matchId`; a different roster/config → 409. |
| Platform → backend | `POST /api/games/:gameId/internal-status` | Signed `{}`. `{success,rejoinable,gameEnded}`. |
| Platform → backend | `POST /api/games/:gameId/internal-abandon` | Signed `{playerId,reason}`. That player forfeits. |
| Platform → backend | `DELETE /api/games/:gameId` | Signed `{}`; idempotent rollback. |
| Operator → backend | `POST /api/games/internal/settlements` (`/retry`) | Signed `{}`. Pending/exhausted platform reports. |
| Client → backend | `GET /api/games/:gameId/state` | Bearer token; the caller's view (player or spectator), 403 for outsiders. |
| Client → backend | `POST /api/games/:gameId/bid` · `/pass` · `/vote` | `{amount,actionId,expectedRevision}` · `{actionId,expectedRevision}` · `{playerId,actionId}`. |
| Dev shell → backend | `GET/POST /api/dev/lobbies`, `GET /api/dev/lobbies/:id`, `POST …/join`, `…/start`, `…/leave` | Same shape as the BlackJack dev lobbies. `maxPlayers` 2–6; private lobbies get a 4-digit `passcode` (only in the create response). Start: host only; alone → vs bot, else 2 drafted players + spectators. A finished game puts the lobby back to `WAITING`. |
| Client → server | `join-game` / `reconnect-game` | `{gameId,playerId}`; works for players and spectators of that game. Ack: view plus `offlinePlayerIds`. |
| Client → server | `place-bid` | `{amount,actionId,expectedRevision}`: open (≥ 1) or raise above the standing bid. |
| Client → server | `pass-lot` | `{actionId,expectedRevision}`: concede the lot. |
| Client → server | `cast-vote` | `{playerId,actionId}`: a spectator's single vote during `VOTING`. |
| Client → server | `leave-game` | `{gameId}`. Player: forfeit. Spectator: leaves and loses their vote. Both also leave the dev lobby. |
| Server → client | `game-state-sync` / `game-ended` | Full view for that socket's user after every change / the final view. |
| Server → client | `player-exited`, `player-disconnected`, `player-reconnected`, `action-accepted`, `move-error` | As in the BlackJack protocol. |

## Snapshot

```jsonc
{
  "protocolVersion": 1, "gameId": "…", "matchId": 123, "practiceMode": true,
  "revision": 3,
  "phase": "BIDDING" | "REVEAL" | "VOTING" | "COMPLETE",
  "serverTimeMs": 0, "turnDeadlineMs": 0,          // turn, reveal or vote deadline; absent when COMPLETE
  "topic": { "id": "house", "name": "Dream house", "base": "An average house" },
  "startingMoney": 20, "maxItems": 4, "lotCount": 8,
  "currentLot": 0,
  "lots": [{                                       // auctioned lots + the open one; never upcoming ones
    "itemId": "pool", "name": "Large swimming pool", "kind": "good" | "bad",
    "points"?: 8,                                  // only when COMPLETE
    "bids": [{ "playerId": "a", "amount": 3 }, { "playerId": "b" }],   // no amount = pass
    "ownerId"?, "payerId"?, "price"?, "auto"?: true
  }],
  "turnPlayerId"?: "a",
  "players": [{ "id", "name", "bot"?: true, "money", "itemIds": [], "score"?: 20 }],  // score only when COMPLETE
  "spectators": [{ "id", "name", "voted": false }],
  "votes"?: { "<playerId>": 2 },                   // only when COMPLETE
  "self": { "role": "player", "playerId", "canBid", "minBid", "maxBid" }
        | { "role": "spectator", "playerId", "canVote", "vote"? },
  "gameOver": false, "winnerId"?, "decidedBy"?: "votes" | "points" | "forfeit" | "draw", "forfeitedBy"?
}
```

Real examples are in [`fixtures/`](fixtures/) (opening, a raise to answer, reveal, reconnect, automatic hand-out, spectator vote, completion, forfeit, error) plus `topics.json`. Regenerate with `UPDATE_FIXTURES=1 npm test`.

## Errors

Every socket request is acknowledged; a rejection is `{success:false, code, message, actionId?}`.

| Code | Meaning |
|---|---|
| `INVALID_REQUEST` | Malformed payload, or a bid not above the standing bid / over your money (400) |
| `UNAUTHORIZED` | Not authenticated, identity mismatch, or command before `join-game` (401) |
| `FORBIDDEN` | Not in the game, a spectator bidding, or a player voting (403) |
| `NOT_FOUND` | Unknown game, e.g. after a restart (404) |
| `STALE_REVISION` | A bid/pass for an outdated revision (409) |
| `CONFLICT` | Not your turn, voting closed, already voted, game over, or reused action ID (409) |
| `RATE_LIMITED` | More than 10 joins/min or 40 commands/10 s on one socket (429) |
| `UNAVAILABLE` | Shutting down (503) |
| `INTERNAL` | Unexpected failure; details are logged, never sent |

Socket payloads are limited to 16 KB.
