# Stretch, pitch and throat for the clip editor

Works on a whole take, away from the audio thread, in a module of its own (`stretch.wasm`) whose
memory can grow. The take is only read; what is made is stored beside it.

For a single voice, pitch-synchronous overlap-add (E. Moulines and F. Charpentier, Speech
Communication 9, 1990), with the periods found by the same YIN as Oriki. For anything else, a phase
vocoder of 2048 points, 8 times overlapped, its phases locked to the peaks (J. Laroche and
M. Dolson, IEEE Trans. Speech and Audio Processing 7, 1999) and left as they are at a hit (after
A. Röbel, DAFx 2003). Pitch is a longer stretch read back faster. The vowels' shape is taken from
the low part of the cepstrum, and held or moved by Throat.

## Measured

`tests/test_stretch.cpp`: stretched from half to double, a tone keeps its pitch and its level
within 1 dB; pitched up to an octave either way, a voice made in the test lands within 8 cents and
its first resonance stays (by the voice method at every step, by the vocoder below an octave up);
Throat moves it without the pitch; a click stretched by half as much again keeps over 80% of its
energy together; two channels stay in step; left alone, the samples come back exactly.

## Not measured

Not tried on recordings of real instruments or singers, not timed on a phone, not compared with
another stretcher, and no one has judged it by ear. Large stretches of busy material are where a
vocoder of this size is likeliest to sound smeared.
