# Suya

Saturation in three bands. Each band has its own heat (drive), one of four curves, and the three
are added back.

- The bands are split by fourth-order Linkwitz-Riley crossovers (two Butterworth sections each
  way, as state-variable filters). The low band also goes through the all-pass the upper split
  makes, so the three add back flat.
- Valve is tanh, Tape `v / sqrt(1 + v²)`, Diode `1 - e^-|v|` with the sign of `v`, Fold `sin v`.
  All have a slope of one at rest. These are plain curves, not models of particular parts.
- The curves run at the oversampling rate with the output averaged over each step
  (antiderivative anti-aliasing; Parker, Zavalishin and Le Bivic, DAFx 2016).
- Pepper shifts the point the curve works round, which makes it lopsided and adds even
  harmonics. The standing level that leaves is taken out by a 10 Hz high-pass.
- Heat does not make it much louder: the gain after each curve is the one that keeps a sine at
  -18 dBFS RMS as loud as it was.
- With every heat at nothing the sound is only delayed, as the oversampling delays it, bit for
  bit. The curve comes in over the first 3 dB.

## Measured

`test_suya.cpp`: the bands add back within 0.001 dB of flat at five pairs of splits; Valve, Tape,
Diode and Fold make odd harmonics only until Pepper is turned up; a -18 dBFS tone stays within
0.2 dB of that at every heat; what folds back below 20 kHz from a 5 kHz tone with every band
driven 24 dB is -58 dB at twice the rate and -93 dB at four times; jumping the splits, a heat or
the curve steps no more than a held hot tone does.

Natively on a desktop processor it costs about 0.7% of a block for each mono sound.

## Not measured

Not measured on a phone, and no one has judged it by ear. The level match is for a steady tone at
one level: quieter material gains some loudness with heat, and louder loses some.
