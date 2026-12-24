# Give Way

Makes room for one sound, the lead, in others: while the lead is heard they are turned down by up
to 18 dB, dipped by up to 15 dB with a bell (Q 0.7) at 500 Hz to 6 kHz, and moved aside by up to 60
degrees.

- The detector is the RMS of the lead's recording at its level, a block (2.7 ms) at a time, the
  loudest of the last four so that a voice's pitch does not chop it. Above Sense it counts as heard.
- The lead is fed to the engine Gives in ahead of the song. The others start to give way that long
  before the lead is heard and are there as it starts. Hold is counted from when it actually stops.
- How far a sound has given way rises over Gives in and falls over Comes back along a smoothstep,
  and turn-down, dip and angle are all that fraction of their settings.
- A sound at angle a from the lead moves aside by the angle set times (1 - a / 180°). One at the
  lead's own place goes to one side or, if it is stereo or widened, spreads.
- Turned down is the sound and what it sends to delay and reverb. The detector hears the lead
  before its inserts, so that freezing or changing them does not move the timing.

## Measured

`test_give_way.cpp`, with sines: -12 dB set is -12.00 dB while the lead speaks; -12.0 dB at its
first word and nothing 40 ms before that with Gives in at 40 ms; held at full until Hold is over;
half way back half of Comes back later, within 1 dB; a 9 dB dip at 3 kHz is 9.00 dB there and 0.02
dB at 100 Hz; a sound at 30° with 40° set is heard at 63.3°; with the lead silent the output is
the same to the sample. Natively on a desktop processor, 31 sounds giving way to one cost about 1%
of a block.

## Not measured

The level detector is not a speech detector: anything louder than Sense on the lead counts. No one
has judged the defaults or presets by ear.
