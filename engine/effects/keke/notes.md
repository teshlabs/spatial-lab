# Keke

Three copies of a sound that move, each heard from its own place: one where the sound is and one
either side, Orbit degrees away. Apart is how far round their sweeps are from each other.

- Chorus: a delay of 12 ms, up to 6 ms either way. Flanger: 0.25 to 5.25 ms, added to what it
  delays. Phaser: six first-order all-passes sweeping from about 200 Hz to 4 kHz, added to what
  went in.
- Rotary: a horn going round. The path to the ear is 1 ms longer and shorter, the tone duller and
  the level lower as it turns away. It has a slow speed and one eight times it, up to 10 Hz, and
  takes about a second to change between them.
- Blend trades the sound for the three at equal power. What lies below Bass skip stays whole where
  the sound is. A Phaser's and a Flanger's voices carry the sound itself and add to it, so the
  whole is turned down by an amount that depends on the blend and the orbit. The amounts were
  found by measuring at the ears with noise.
- The room hears the sound from where it is, and as it was.
- Eight sounds can have it at once. A Dry sound has the three panned between the ears.

## Measured

`test_keke.cpp`: the sweeps run over their stated ranges at the set rates; the second voice leads
the first by 0.32 of a turn at 120 degrees; the energy map finds a third of the sound at each of
the three places; on noise the level at the ears changes by 0.7 dB at most over every mode, blend
and orbit; at blend nothing the output is the same as without it.

Natively on a desktop processor, eight mono sounds with it add about 5% of a block.

## Not measured

The level holds for noise; a single tone can gain or lose more, as a comb moves over it. Not
measured on a phone, no one has judged it by ear, and the rotary is not modelled on a cabinet.
