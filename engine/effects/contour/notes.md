# Contour

Sixteen bands: bell, low and high shelf, tilt, and Butterworth low and high cuts of 6 to 48 dB
per octave. A bell, shelf or tilt can move with the level of its own part of the sound.

Each band is a state-variable filter (Simper, "Linear trapezoidal integrated SVF", Cytomic, 2013),
which stays stable while swept. Its coefficients are fitted to the analogue curve, because the
usual bilinear design cramps the curve towards 24 kHz. The fit starts from matched poles
(Vicanek, "Matched Second Order Digital Filters", 2016, and the shelving filter papers of 2019
and 2024) and then adjusts all the coefficients together (`design.h`): the closed forms alone
miss 0.1 dB for bells from 3 kHz up.

Measured against the analogue curves for corners from 10 Hz to 22 kHz (`test_contour.cpp`):

| Shape | to 16 kHz | to 20 kHz |
|---|---|---|
| Bell, Q 0.1 to 40, ±24 dB | 0.10 dB | 0.49 dB |
| Shelves and tilt | 0.08 dB | 0.31 dB |
| Cuts, Q to 1.3 | 0.09 dB | 0.41 dB |
| Low cut, Q 4 above 10 kHz | 0.22 dB | 0.91 dB |

A very resonant low cut set above 10 kHz is the one case further out (up to 2.6 dB near 20 kHz
at Q 40): two poles and two zeros cannot follow it. Set below 6 kHz it is within 0.16 dB.

A moving band listens to the sound coming in through a band-pass at its frequency (a shelf or
tilt to its side of the spectrum), follows the peaks, and moves its gain toward its range as far
as the level is over the threshold, one dB for each dB. The filters between are interpolated
from a table designed every 3 dB, within 0.2 dB of the analogue curve. Gain is updated every
8 samples. Attack and release are the time to 63% and measure within 5%.

With every band off or at 0 dB and no range, the output is the input bit for bit.

Not compared with any hardware: it is meant as a clean equaliser, with no colour of its own.

Cost: eight bands, two of them moving, on each of 32 sounds add about 11% of a block on the
development machine (`build/bench`), about 0.04% a band. A band at rest costs nothing.
