# Example host

A second host that embeds `dreambid_game` with its own theme, navigation and `GameHost` adapter. Create a match with `npm run dev:launch` in the backend, then:

```sh
flutter run -d web-server --web-port 8080 --dart-define=GAME_ID=<id> --dart-define=PLAYER_ID=alice
```
