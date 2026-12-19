import 'dart:math' as math;

// ignore: deprecated_member_use
import 'package:flutter/material.dart';

const festiveGold = Color(0xFFFFC94D);
const festiveOrange = Color(0xFFFF8A3D);

/// Dark night-sky gradient with emojis drifting slowly upward. Static when [animate] is false (reduced motion).
class AmbientBackdrop extends StatefulWidget {
  const AmbientBackdrop({super.key, required this.emojis, required this.child, this.animate = true});

  final List<String> emojis;
  final Widget child;
  final bool animate;

  @override
  State<AmbientBackdrop> createState() => _AmbientBackdropState();
}

class _AmbientBackdropState extends State<AmbientBackdrop> with SingleTickerProviderStateMixin {
  late final AnimationController _drift =
      AnimationController(vsync: this, duration: const Duration(seconds: 40));

  @override
  void initState() {
    super.initState();
    if (widget.animate) _drift.repeat();
  }

  @override
  void didUpdateWidget(AmbientBackdrop old) {
    super.didUpdateWidget(old);
    if (widget.animate && !_drift.isAnimating) _drift.repeat();
    if (!widget.animate) _drift.stop();
  }

  @override
  void dispose() {
    _drift.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Stack(children: [
      const Positioned.fill(
        child: DecoratedBox(
          decoration: BoxDecoration(
            gradient: RadialGradient(
              center: Alignment(-0.6, -0.9),
              radius: 1.5,
              colors: [Color(0xFF3A2A0C), Color(0xFF14121F), Color(0xFF07080D)],
              stops: [0, 0.5, 1],
            ),
          ),
        ),
      ),
      if (widget.emojis.isNotEmpty)
        Positioned.fill(
          child: IgnorePointer(
            child: AnimatedBuilder(
              animation: _drift,
              builder: (context, _) => CustomPaint(painter: _DriftPainter(widget.emojis, _drift.value)),
            ),
          ),
        ),
      widget.child,
    ]);
  }
}

class _DriftPainter extends CustomPainter {
  _DriftPainter(this.emojis, this.t);

  final List<String> emojis;
  final double t;

  @override
  void paint(Canvas canvas, Size size) {
    // Fixed pseudo-random layout, so every frame only shifts the same particles upward.
    final random = math.Random(7);
    for (var index = 0; index < 18; index++) {
      final x = random.nextDouble();
      final speed = 0.5 + random.nextDouble();
      final y = (random.nextDouble() - t * speed) % 1.0;
      final fontSize = 18 + random.nextDouble() * 26;
      final sway = math.sin((t * speed + x) * 2 * math.pi) * 12;
      final painter = TextPainter(
        text: TextSpan(
          text: emojis[index % emojis.length],
          style: TextStyle(fontSize: fontSize, color: Colors.white.withValues(alpha: 0.13)),
        ),
        textDirection: TextDirection.ltr,
      )..layout();
      canvas.save();
      canvas.translate(x * size.width + sway, y * (size.height + 60) - 30);
      canvas.rotate((x - 0.5) * 0.8);
      painter.paint(canvas, Offset(-painter.width / 2, -painter.height / 2));
      canvas.restore();
    }
  }

  @override
  bool shouldRepaint(_DriftPainter old) => old.t != t || old.emojis != emojis;
}

/// Text painted with a gold-to-orange gradient.
class GoldText extends StatelessWidget {
  const GoldText(this.text, {super.key, this.size = 22, this.textAlign});

  final String text;
  final double size;
  final TextAlign? textAlign;

  @override
  Widget build(BuildContext context) {
    return ShaderMask(
      blendMode: BlendMode.srcIn,
      shaderCallback: (bounds) => const LinearGradient(
        colors: [Color(0xFFFFE08A), festiveGold, festiveOrange],
      ).createShader(bounds),
      child: Text(text,
          textAlign: textAlign,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(fontSize: size, fontWeight: FontWeight.w900, letterSpacing: 0.5)),
    );
  }
}

/// A number that counts to its new value when it changes (money going down after a purchase).
class CountUp extends StatelessWidget {
  const CountUp({super.key, required this.value, required this.style, this.suffix = ''});

  final int value;
  final TextStyle style;
  final String suffix;

  @override
  Widget build(BuildContext context) {
    return TweenAnimationBuilder<double>(
      tween: Tween(end: value.toDouble()),
      duration: const Duration(milliseconds: 700),
      curve: Curves.easeOutCubic,
      builder: (context, shown, _) => Text('${shown.round()}$suffix', style: style),
    );
  }
}

/// A rubber stamp that slams onto the screen: SOLD!, STUCK!, FREE!
class Stamp extends StatelessWidget {
  const Stamp({super.key, required this.text, required this.color});

  final String text;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return TweenAnimationBuilder<double>(
      key: ValueKey(text),
      tween: Tween(begin: 0, end: 1),
      duration: const Duration(milliseconds: 450),
      curve: Curves.easeOutBack,
      builder: (context, t, child) => Opacity(
        opacity: t.clamp(0, 1),
        child: Transform.rotate(angle: -0.18, child: Transform.scale(scale: 2.2 - 1.2 * t, child: child)),
      ),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
        decoration: BoxDecoration(
          border: Border.all(color: color, width: 3),
          borderRadius: BorderRadius.circular(8),
        ),
        child: Text(text,
            style: TextStyle(color: color, fontSize: 28, fontWeight: FontWeight.w900, letterSpacing: 3)),
      ),
    );
  }
}

/// Emojis gently bobbing up and down; still when [animate] is false.
class Bob extends StatefulWidget {
  const Bob({super.key, required this.child, this.animate = true});

  final Widget child;
  final bool animate;

  @override
  State<Bob> createState() => _BobState();
}

class _BobState extends State<Bob> with SingleTickerProviderStateMixin {
  late final AnimationController _bob =
      AnimationController(vsync: this, duration: const Duration(milliseconds: 1600));

  @override
  void initState() {
    super.initState();
    if (widget.animate) _bob.repeat(reverse: true);
  }

  @override
  void dispose() {
    _bob.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _bob,
      builder: (context, child) {
        final t = Curves.easeInOut.transform(_bob.value);
        return Transform.translate(
          offset: Offset(0, -8 * t),
          child: Transform.rotate(angle: (t - 0.5) * 0.12, child: child),
        );
      },
      child: widget.child,
    );
  }
}

/// A one-shot shower of confetti emojis falling over the area, about three seconds long.
class ConfettiBurst extends StatefulWidget {
  const ConfettiBurst({super.key, this.emojis = const ['🎉', '✨', '🎊', '⭐', '💛']});

  final List<String> emojis;

  @override
  State<ConfettiBurst> createState() => _ConfettiBurstState();
}

class _ConfettiBurstState extends State<ConfettiBurst> with SingleTickerProviderStateMixin {
  late final AnimationController _fall =
      AnimationController(vsync: this, duration: const Duration(milliseconds: 3200))..forward();

  @override
  void dispose() {
    _fall.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return IgnorePointer(
      child: AnimatedBuilder(
        animation: _fall,
        builder: (context, _) => CustomPaint(painter: _ConfettiPainter(widget.emojis, _fall.value)),
      ),
    );
  }
}

class _ConfettiPainter extends CustomPainter {
  _ConfettiPainter(this.emojis, this.t);

  final List<String> emojis;
  final double t;

  @override
  void paint(Canvas canvas, Size size) {
    if (t >= 1) return;
    final random = math.Random(3);
    for (var index = 0; index < 40; index++) {
      final x = random.nextDouble() * size.width;
      final delay = random.nextDouble() * 0.35;
      final local = ((t - delay) / (1 - delay)).clamp(0.0, 1.0);
      if (local <= 0) continue;
      final y = -40 + local * (size.height + 80) * (0.7 + random.nextDouble() * 0.5);
      final painter = TextPainter(
        text: TextSpan(
          text: emojis[index % emojis.length],
          style: TextStyle(
              fontSize: 18 + random.nextDouble() * 18,
              color: Colors.white.withValues(alpha: 1 - local * 0.6)),
        ),
        textDirection: TextDirection.ltr,
      )..layout();
      canvas.save();
      canvas.translate(x + math.sin(local * 10 + index) * 20, y);
      canvas.rotate(local * 6 * (random.nextBool() ? 1 : -1));
      painter.paint(canvas, Offset(-painter.width / 2, -painter.height / 2));
      canvas.restore();
    }
  }

  @override
  bool shouldRepaint(_ConfettiPainter old) => old.t != t;
}
