# Festac

A two-track tape machine: level in, a choice of bias, three speeds and three tapes.

The tape follows J. Chowdhury, "Real-time physical modelling for analog tape machines", DAFx
2019: the Jiles-Atherton equation for the magnetisation, its constants for ferric oxide, a bias
added to the record current, and the losses at the playback head. It is written from the paper.

Where it differs from the paper:

- Two-step Runge-Kutta at four times the rate, with the bias at 48 kHz, a quarter of that. The
  paper uses four steps at sixteen times. This costs a fraction as much and the oversampling
  filters take the bias out. coth is a ratio of polynomials.
- Solved this way the biased tape rolls the treble off by itself, more with less bias. A machine's
  recording equaliser is set up against that, so it is measured and undone with the head losses.
- The loss from the thickness of the tape is left out, as equalisation makes it up on a machine.
  Spacing (0.35 to 1.7 micrometres by tape) and a 4 micrometre gap are choices, not measurements
  of a machine.
- Head bump, wow (0.55 Hz), flutter (9.3 Hz) and hiss are not in the paper. The bump is a peaking
  filter at 45, 75 or 135 Hz by speed.

Full Wobble moves the pitch by 0.5% at 15 ips on Clean or Warm, more at 7.5 ips and on Worn.
The sound comes out 195 samples (4 ms) late, on or off; the engine reads it that much ahead.

## Measured

`test_festac.cpp`: with middle and over bias, each speed follows its playback losses within
0.15 dB up to 16 kHz at -30 dBFS, and within 1.1 dB with under bias, whose response moves with the
level (by about 2 dB at 10 kHz between -30 and -12 dBFS). The third harmonic of 500 Hz is -68 dB
at -18 dBFS and -32 dB at full scale with middle bias; at -6 dBFS it is -34, -44 and -48 dB under,
middle and over. Wobble depth and rate are as above. Everything up at full level stays bounded.

Natively on a desktop processor, eight mono sounds with it add about 14% of a block, 1.7% each.
Freeze takes that away.

## Not measured

Not compared with a tape machine, not measured on a phone, and no one has judged it by ear.
