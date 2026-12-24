# Third Mainland

One compressor over a group. A detector hears the group's sounds together, at their levels and
after their inserts, before any of them is placed, and one gain turns each of them down where it
stands. "Each its own" moves each sound, by degrees, to a gain from a detector of its own.

- A feed-forward design with the gain worked out in dB and smoothed there, and a 6 dB soft knee,
  after Giannoulis, Massberg and Reiss, "Digital dynamic range compressor design", JAES 60(6),
  2012. The detector takes the higher peak of the two channels of the sum, sample by sample.
- Attack and release are one-pole time constants: 63% of a step takes that long.
- Auto release is a 100 ms follower beside a second one with a 500 ms attack and a 1.2 s release,
  whichever asks for more: short peaks let go quickly, a loud passage slowly.
- Bass skip is a second-order Butterworth high-pass in the detector's path only.
- Mix blends the gain with none. It adds no delay, so there is nothing to line up.
- It works on both sides of Stereo | Space, as the inserts do, and on a frozen sound's audio.

## Measured

`test_third_mainland.cpp`: the four ratios give the reductions their curve asks, to 0.05 dB of
each other; moving as one, two sounds are turned down the same to 0.001 dB; 63% of an attack one
attack time on and 37% of a release left one release time after, within 0.3 dB; 40 Hz under a 300
Hz skip is not heard at all; switched off it does nothing.

Natively on a desktop processor, 32 sounds in four groups, each half way to its own detector, cost
about 4% of a block.

## Not measured

Not compared with a hardware bus compressor, and no one has judged it by ear. A soloed sound is
heard by the detector alone, so soloing changes how much the group is held.
