# Last Bus Stop

The final limiter, on the whole mix. In order: push; in Warm and Loud, a rounding of the peaks; a
slow stage for the body of the sound; a quick stage for the hits. The plain limiter in
`core/limiter.h` follows as a last guard, on or off.

- Peaks are found between samples as well as on them, at eight points per sample with a windowed
  sinc (`core/peak.h`; BS.1770 annex 2 asks for four).
- The quick stage holds the least gain wanted over the look-ahead and averages it over the same
  time, so the gain ramps down and arrives exactly at the peak.
- The slow stage sees each peak held for 20 ms. Punch sets how long it takes to act, 2 to
  150 ms. With Release on Auto a second, slower follower takes over where loud passages last.
- Width kept at 100% gives both ears the same gain; at 0% each ear has its own.
- The rounding works at four times the rate. Only the change it makes is filtered and added
  back, so a sound under the knee passes bit for bit. Clear never rounds.
- The latency is 702 samples, 14.6 ms, whatever Look ahead is set to, so turning it never
  moves the song.

This is a design of our own from standard parts, not a model of a unit.

## Measured

By `test_lastbus.cpp`:

- Music-like signals, noise steps and signals built to hide peaks between samples, pushed up to
  24 dB, at ceilings of -1 and -6 dBTP, every character: the output's highest peak, read at
  sixteen points per sample with 128 taps, was 0.07 to 0.20 dB under the ceiling.
- At rest the output is the input, bit for bit, one latency later.
- After a hit at push 6, the body 30 to 60 ms later sits 9.7 dB down at punch 0 and 2.6 dB
  down at punch 100%.
- At push 12, Loud comes out 3.2 dB and Warm 2.6 dB louder than Clear on the test loop.

On a desktop processor, natively, with 32 sounds: the last guard's finer peak search adds
about 1.2% of a block to every mix, and pushing hard into Warm about 2% more.

## Not measured

No one has judged it by ear, and its cost on a phone has not been measured.
