# Go Slow

Sixteen steps, each one Go, Half, Stop, Back or Skip, that say how the song moves past. Step
lengths from 1/32 to 1/4 of the song's tempo, with swing, a gate, and a place of its own for each
step (Wander).

It follows no published design. Where it reads is the song time plus an offset the pattern gives:
each step adds how far it moved through the song, less how long it lasted. Half moves at half the
rate. Stop slows from 1 to 2^(Drop/12) over the step, evenly in pitch. Back runs the other way. Skip
jumps one step ahead and carries on. The offset returns to nothing when the pattern begins again.

- A step that begins is crossed from the course of the step before over Smooth, with a raised
  cosine, at most half the step.
- Between samples the sound is read along a straight line, which dulls the top a little where a
  step is slowed.
- The offset is held within 2 s ahead and 8.8 s behind. Only long steps at slow tempos reach that.
- Reading ahead depends on the steps. When it shortens while playing, what is kept is wound back by
  as much, since the sound is fed again from there.
- Wander turns the sound by up to the set angle, to a place fixed for each of the sixteen steps.

## Measured

`test_goslow.cpp` and `app/test/goslow.test.ts`: away from joins the output is the sound at the
drawn position within 0.02 samples of a ramp, in the engine and through freeze for
every preset. At joins on a tone no step is larger than the tone's own plus the crossfade's. The
same in blocks of 61 samples as of 128, bit-exact at Blend 0 or off.

Natively on a desktop processor, four mono sounds with it add under 1% of a block.

## Not measured

Not measured on a phone, and no one has judged it by ear.
