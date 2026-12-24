# Palmwine

A passive valve equaliser on the pattern of the Pultec EQP-1A: a low boost and a low cut at one of
four pitches, a high boost of adjustable width at one of seven, a high cut at one of three, then
make-up gain and a valve.

- The network is the circuit in A. Barrera Herrero's thesis (UPF, 2023, CC BY 4.0), the work
  behind Barrera, Lizarraga-Seijas and Font, SMC 2024, built as a wave digital filter (Fettweis,
  Proc. IEEE 74(2), 1986). It is all series and parallel joins. See `network.h`.
- The thesis does not list its switched capacitors. The boost and peak capacitors are those of the
  Gyraf Audio schematic it reproduces. The cut and high-cut capacitors are fitted to the hardware
  curves in its appendix. Each inductor tunes its capacitor to the pitch marked, and has no
  resistance of its own.
- The low knobs have audio tapers and the others straight ones, as the Pultec EQP-1R schematic
  marks them.
- It runs at four times the sample rate, with each part scaled so that the bilinear transform
  leaves its pitch where it belongs.
- The valve is tanh taken about a point off its middle, which gives mostly second harmonic. It is
  a plain curve and not a model of a particular valve or of the output transformer. At nothing it
  is out of the way.
- With both boosts, both cuts and the valve at nothing the sound is only delayed, bit for bit.

## Measured

`test_palmwine.cpp`: the running filter is within 0.27 dB of the circuit solved with complex
impedances from 20 Hz to 18 kHz at every switch position; full low boost and cut at 60 Hz give
+14.8 dB at 30 Hz and -4.9 dB at 500 Hz; the valve at 4 on a -12 dBFS tone makes a second harmonic
at -28 dB and a third at -50 dB; what folds back below 20 kHz at full valve is under -120 dB.

Against the thesis's measured curves, read by eye: the four low boosts reach 12, 15, 16 and 16 dB
at 20 Hz as there; the high boost reaches 20 dB narrow and 10 dB wide, where the hardware reaches
about 19 and 10.

Natively on a desktop processor it costs about 0.75% of a block for each mono sound.

## Not measured

Not compared with a hardware unit, not measured on a phone, and no one has judged it by ear.
