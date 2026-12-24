# Èkó, the spatial delay

Up to sixteen echoes of one sound, after its inserts and level. Each is a tap of one delay line,
so nothing feeds back and nothing can run away. Echo k arrives k times Time after the sound, at
Feedback to the power k - 1 of the first one's level, turned k times Turn and raised k times Rise,
and Drift away to the power k as far off, which also makes it quieter and, past 5 m, duller.

- Tone is a one-pole low-pass that starts lower for each later echo, Bass cut a one-pole
  high-pass, standing for the repeated filtering of a recirculating delay without the loop.
- Dirt is x / sqrt(1 + x^2), driven harder for later echoes, with first-order antiderivative
  anti-aliasing (Parker et al., "Reducing the aliasing of nonlinear waveshaping using
  continuous-time convolution", DAFx 2016). Drift sways the read point, 25 cents at most, with a
  0.6 Hz sine and a little flutter.
- Blur passes the echo through two all-passes. Duck turns the echoes down while the sound plays.
- A change of time either glides, as tape would, or cross-fades to the new place.
- Each echo is heard through a head-filter voice of its own. When all 96 voices are taken, or with
  a speaker layout, it goes through the shared room field instead, and the face says so.
- The eight delays share 87 s of memory in pages of 0.17 s, so the longest setting (32 s) is
  possible without every delay holding that much.
- Past half, Blend turns the sound itself down; at full only the echoes are left.

## Measured

`test_delay.cpp` and `test_effects.cpp`: sixteen echoes each arrive on time to the sample, also
32 s at the longest setting; each is quieter by the feedback to within 0.02 dB, and 6 dB more when
drifting twice as far each time; with Turn at 90° the echoes are heard left, behind, right, ahead;
dirt leaves a -40 dB signal within 0.02 dB and holds a full-scale one below -10 dB; Duck takes
12.0 dB off when set to 12; blocks of 32 and 128 samples give the same samples.

Natively on a desktop processor, eight delays at sixteen repeats on 32 sounds (every voice taken)
cost 32% of a block against 15% without them.

## Not measured

No one has judged its sound, and its cost on a phone has not been measured.
