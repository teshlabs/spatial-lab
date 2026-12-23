# Danfo

A compressor in the manner of FET limiters. It is FET-style: it was not fitted to or compared
with any unit.

- A fixed threshold, -10 dBFS at 4:1 rising to -6 dBFS with all buttons in. Drive sets how hard
  the sound hits it.
- The detector is a full-wave peak follower that reads what comes out. The loop is solved for
  each sample, so there is no delay in it and 20 µs means 20 µs. The labelled attack and release
  are the time to 63% of the way, outside the loop.
- A FET used as a voltage-controlled resistor bends the signal as it works (Self, "Small Signal
  Audio Design", on JFET gain elements). Here the bend is a square and cube law that grows with
  the reduction, run at twice the rate, with the offset it makes taken out. The oversampling
  filter makes those added harmonics three samples late, which at their level cannot be heard
  as combing. With no reduction nothing is added, and the output is the input bit for bit.
- With all buttons in, the ratio climbs from 12:1 with the reduction, and the attack starts
  eight times slower for about 1.5 ms, so that the start of a hit gets through.
- Iron is a transformer in outline: a tanh on the band below 150 Hz, a 10 Hz high-pass and a
  gentle fall above 15 kHz. No transformer was measured.
- Bass skip is a second-order Butterworth high-pass on the detector only.

Measured (`test_danfo.cpp`):

| | |
|---|---|
| Ratios 4, 8, 12, 20 | within 0.05 dB of the label over 10 dB |
| Attack 20, 50, 200, 800 µs | within 2.5% |
| Release 50, 250, 1100 ms | within 0.1% |
| 1 kHz sine, drive 6 to 24 dB | distortion 0.36% to 1.8%, rising |
| 50 Hz sine, release 1100 to 50 ms | distortion 0.9% to 3.3%, rising |

Cost: about 0.2% of a block for each mono sound.
