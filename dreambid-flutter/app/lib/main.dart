// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import 'lobby_flow.dart';

/// Development shell: browse, create and join dev lobbies, then play. Production lobbies belong to ElBat7a.
void main() => runApp(const DreamBidStandaloneApp());

class DreamBidStandaloneApp extends StatelessWidget {
  const DreamBidStandaloneApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Dream Bid',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        brightness: Brightness.dark,
        colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFFFFC94D), brightness: Brightness.dark),
        scaffoldBackgroundColor: const Color(0xFF0B0E14),
        useMaterial3: true,
      ),
      home: const LobbyBrowserPage(),
    );
  }
}
