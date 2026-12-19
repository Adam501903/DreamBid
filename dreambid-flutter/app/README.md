# Dream Bid standalone shell

Development launcher for `dreambid_game`, with the same lobby flow as the BlackJack shell. Start the backend (`dreambid-backend`, `npm run start:dev`), then:

```sh
flutter run -d chrome --web-port 5000 --dart-define=BACKEND=http://localhost:3010
```

Create a lobby (2–6 people, public or private), have others join from other browser windows with different player IDs, and start. Two people are drafted to bid; the rest spectate and vote. Start alone to play the bot.
