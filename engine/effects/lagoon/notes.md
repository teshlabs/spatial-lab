# Lagoon

A leveller in the manner of optical ones.

- The detector is the mean square of the sound coming in over about 2.5 ms. Speech lifts what it
  hears above 2 kHz by 8 dB.
- What the detector asks for moves a light cell with two parts. The quick part holds most of the
  reduction and lets go in tens of milliseconds. The slow part holds the rest, and lets go more
  slowly the longer and harder the cell has lately been lit: its time constant runs from 0.75 s
  to a few seconds.
- A valve stage follows: a tanh with a small bias, run at twice the rate. At nothing it adds
  nothing and the output is the input bit for bit.

## Where the numbers come from

Recordings of a real LA-2A from the SignalTrain data set (Hawley, Colburn and Mimilakis,
"SignalTrain: profiling audio compressors with deep neural networks", 2019;
zenodo.org/records/3824876, CC BY 4.0). No recording is kept here.

A small program fitted this shape of cell to the recordings at five settings: compressing with
the knob at 65, limiting at 50, 65, 80 and 100. With the ratio while limiting held at 5, every
one of them fits about as well as with it free, so the knob mostly moves the threshold. That
curve is taken from the fits from 50 up; below 50 it was set on the recordings at 20 and 35, and
at 0 it is put out of reach. One departure: the fit pushed the slow release while compressing to
8 s, and it is set to 3 s so that a release ends within a few seconds.

The finished plugin was then run over the recordings and its gain compared with the unit's every
2.5 ms over the first five minutes (music) of each, after removing the unit's own gain of -0.45
dB. These recordings shaped the numbers, so this shows how close the plugin is to them, not how
well it would predict a setting it has never seen.

| Recording | Mean reduction | rms | 95% of moments within |
|---|---|---|---|
| Compress, 20 | none | 0.70 dB | 1.59 dB |
| Compress, 65 | 2.3 dB | 0.50 dB | 0.84 dB |
| Limit, 20 | none | 0.24 dB | 0.26 dB |
| Limit, 35 | 0.2 dB | 0.48 dB | 0.81 dB |
| Limit, 50 | 2.1 dB | 0.46 dB | 1.01 dB |
| Limit, 65 | 3.7 dB | 0.51 dB | 1.06 dB |
| Limit, 80 | 9.0 dB | 0.72 dB | 1.47 dB |
| Limit, 100 | 12.2 dB | 1.88 dB | 3.33 dB |

Compression between 20 and 65 and above 65 has no recording behind it here. The random noise
bursts later in each file were left out: the model is several dB off on those.

## Measured

`test_lagoon.cpp`: with 8.5 dB of reduction the attack takes 10 ms to 63%, half of the release
about 60 ms, and 95% of it 1.4 s after three seconds of signal against 0.8 s after a tenth of a
second. Ratios are within 0.01 dB of the fitted ones over 10 dB.

Cost: about 0.3% of a block for each mono sound with the valve in use.
