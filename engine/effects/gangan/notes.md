# Gangan

A transient shaper. Strike turns the start of each hit up or down, Ring what rings after it.

- One level is followed: the loudest sample of the last 10 ms or so, across both channels, so a
  steady tone reads as steady down to about 50 Hz.
- Strike works from how far, in dB, a slower follower (two one-poles in a row, all but there
  after Speed) is behind that level. Ring works from how far a follower twenty times Speed slow to
  fall is above it. Being differences in dB, they treat quiet hits and loud ones alike. Below
  -80 dBFS nothing is a hit.
- Sense sets how many dB of difference take the whole of a knob: 20 at nothing, 4 at full.
- Clip is a soft ceiling after the gain, from +12 dBFS down to -18 dBFS: straight to half the
  ceiling, then a tanh into it. It is oversampled, so the peak after it can pass the ceiling by
  under 1 dB.
- With Strike, Ring and Clip at nothing the sound is only delayed, as the oversampling delays it,
  bit for bit.

The design is the common one of comparing two envelope followers; it is not a model of a
particular unit.

## Measured

`test_gangan.cpp`, on a 500 Hz hit dying with a 60 ms time constant: Strike at +9 adds 6.0 dB
over the first 5 ms and 0.01 dB from 10 to 200 ms; Ring at +9 adds nothing in the first 10 ms and
6.1 dB from 60 to 200 ms; 20 dB quieter the changes differ by under 0.01 dB; a steady 60 Hz tone
is left alone with everything at full.

Natively on a desktop processor it costs about 0.3% of a block for each mono sound.

## Not measured

Not measured on a phone, and no one has judged it by ear.
