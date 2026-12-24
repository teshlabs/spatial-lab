# Owambe

Spreads a sound by pitch. It is split into five bands and what lies under them, and each band is
heard from two places, one either side of the sound, as far apart as its knob says.

- The splits are fourth-order Linkwitz-Riley in a row, each part also put through the all-passes
  of the splits above it, so that the six add back flat in level. They fall at "Centre below", at
  the end of Sub (150 Hz or twice Centre below), of Low (600 Hz or twice Sub's end), 2.5 kHz and
  8 kHz.
- Each of the eleven places is a voice of the head renderer. Lift raises the bands in steps up to
  Air. The room still hears the sound from where it is.
- Blur adds an all-passed copy of the band to one side and takes it from the other. The two add
  back to the band, so a fold to mono has no comb; at full they are uncorrelated. A band spread
  less than 30 degrees is blurred less in proportion.
- The lamp is a measurement, not an estimate: the two ears added together with the sound spread,
  against the same with it left in one place, through the first 128 taps of the head filters.
- With every width and Lift at nothing, or on a Dry sound, it is not there at all. Turned from
  that, the sound comes through the splits, which change its phase but not its level.
- Eight sounds can have it at once. When the voices run out, places are shared, as elsewhere, and
  the lamp leaves those out.

## Measured

`test_owambe.cpp`: the parts add back within 0.0003 dB; at no width the ears hear every test
tone at the level they did without it, within 0.001 dB; the lamp is within 0.03 dB of the fold
measured at the output; each band is found on the energy map where its knob puts it.

Natively on a desktop processor, eight mono sounds with it add about 13% of a block, 1.6% each.

## Not measured

Not measured on a phone, and no one has judged it by ear.
