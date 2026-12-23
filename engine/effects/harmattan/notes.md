# Harmattan

A reverb whose tail can ring longer one way than another. It runs as one of two returns, or as
one sound's own.

- The tail is a network of sixteen delay lines, four each to the front, back, left and right.
  Each line is heard from its own direction and has a filter that sets how fast it loses level
  at five pitches. The lines of a side mix fully with each other and only slightly with the
  sides next to them, which is what lets the sides keep different decays.
- Early reflections are image sources in a box of the chosen size, worked out from where each
  sending sound really is.
- A loaded room is an impulse response up to 6 s long, convolved in place of both: the first
  2048 samples in blocks of 128 and the rest in blocks of 1024, so it adds no delay. One channel
  is heard from ahead, two from either side, and four are read as first-order ambisonics in
  AmbiX order. Each is stored at unit energy.

## Source

The idea of a feedback delay network whose decay depends on direction is from Alary, Politis,
Schlecht and Välimäki, "Directional Feedback Delay Network", Journal of the AES 67(10), 2019.
Theirs mixes and filters in the spherical harmonic domain. This one is simpler: each line has
one fixed direction, and the mixing between sides is kept small.

## Measured

By `test_harmattan.cpp`:

- Decay towards each side, octaves from 500 Hz to 4 kHz, averaged over five sizes near 30 m,
  front to back ratios up to 2.5: within 8.3% of what is set, in all five types.
- Decay by pitch in a hall, third octaves from 125 Hz to 8 kHz: within 12% of what is set.
- Late tail, at sizes 8, 30 and 70 m: no tone stands more than 5.4 dB above the mean of its
  third octave. Steady noise measured the same way reaches about 4 dB.
- The five types are within 0.1 LU of each other, and a loaded room of noise matches them.
- The convolution matches the direct sum to within 1e-5 of its peak.

On a desktop processor, natively: the built tail costs about 57 µs of each 2667 µs block; a 6 s
four-channel room averages 150 µs, 290 µs at worst.

## Not measured

The single-size decay is rougher than the average over sizes: sixteen lines leave room for one
size to miss by more than 10% in a band. The cost on a phone has not been measured, and nobody
has judged the sound by ear. Export uses the same sixteen lines as playback.
