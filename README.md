# Dream Bid

1v1 auction game for ElBat7a, built to `GAME_DEVELOPMENT_GUIDE.md`:

- `dreambid-backend/`: NestJS + Socket.IO authoritative server ([README](dreambid-backend/README.md)).
- `dreambid-flutter/`: reusable `dreambid_game` package, standalone `app/`, and `example_host/`.

Two players get 20 DT each and bid in an open auction (raise or pass) on 8 surprise lots for one of 20 topics (dream house, car, island, castle, pizza, pirate ship…). Six lots are upgrades; two are disasters you pay to dodge. Nobody can own more than 4 items: once someone does, the rest go to the other player. Up to 4 spectators vote for the best dream; points break ties. Lobbies hold 2–6 people; alone, you play a bot.
