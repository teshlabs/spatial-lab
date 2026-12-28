# Effects, measured

Each insert effect at the settings it starts with (Tape with its wobble off), run through the engine on a tone or a click.
Written by `WRITE_EFFECTS=1 npm test` from app/test/effects-report.test.ts, which also holds the
limits. Late by is in samples at 48 kHz, after the engine has fed each sound early by the delay it
knows of, so nothing but what a processor adds unannounced shows here; a sample or two is a filter's
own phase. Level is the change to a tone at
-30 dBFS. Added is everything that is not the tone, against the tone, with the tone at -12 dBFS;
folded is the same at 15 kHz, where any harmonic lands somewhere it does not belong. Time effects
(Stutter, Pitch correction) are not in the table, and neither are the send effects.

Tape's folded figure is its bias: it runs at 48 kHz, and twice a tone above 12 kHz beats with it
(48 - 2 x 15 = 18 kHz here). It falls with the level of the tone.

| Effect | Late by | 100 Hz, dB | 1 kHz, dB | 10 kHz, dB | Added at 1 kHz, dB | Folded at 15 kHz, dB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Tone EQ | 0 | 0.0 | 0.0 | 0.0 | -282 | -127 |
| Low and high cut | 0 | 0.0 | 0.0 | 0.0 | -282 | -127 |
| Compressor | 0 | 0.0 | 0.0 | 0.0 | -71 | -83 |
| Saturation | 1 | 3.0 | 3.0 | 2.5 | -34 | -88 |
| Parametric EQ | 0 | 0.0 | 0.0 | 0.0 | -282 | -127 |
| FET compressor | 0 | 4.0 | 4.0 | 3.8 | -41 | -79 |
| Optical compressor | 0 | 3.0 | 3.0 | 3.0 | -39 | -87 |
| Multiband saturator | 2 | 0.3 | 0.3 | -0.2 | -34 | -88 |
| Tube EQ | 0 | 0.0 | 0.0 | 0.0 | -282 | -127 |
| Transient shaper | 0 | 0.0 | 0.0 | 0.0 | -282 | -127 |
| Tape | 1 | 1.2 | 0.1 | -1.1 | -48 | -22 |
| Gate and expander | 0 | 0.0 | 0.0 | 0.0 | -282 | -127 |
| De-esser | 0 | 0.0 | 0.0 | 0.0 | -282 | -127 |
