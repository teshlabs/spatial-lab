# Saturation

A tanh curve with first-order antiderivative anti-aliasing (Parker, Zavalishin and Le Bivic,
DAFx 2016), run at twice the sample rate while mixing and four times for export, between
half-band filters made of all-passes (`core/halfband.h`). Drive turns the input up; the output
is turned down by the square root of the drive, so quiet sounds still grow louder.

The filters delay low frequencies by 3 samples (4 for export). The engine asks for the sound that
much early, so it stays in step with the others. Their phase bends near the top of the band, so
the dry part of the mix is taken inside the oversampled loop, where it passes through the same
filters. Switched off, or with the mix at zero, the sound is only delayed, bit for bit.

The curve's antiderivative and the curve itself come from a table of cubic pieces: tanh, computed
with a logarithm and an exponential, was most of the cost.

Against the linear-phase filters used before, on the development machine: about a quarter of the
time per sample, with no more folded back from a 5 kHz tone driven by 12 dB (-84 dB below
20 kHz at 2x, -111 dB at 4x). The test holds it to that.
