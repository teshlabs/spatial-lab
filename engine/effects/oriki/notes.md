# Oriki

Pitch correction towards the notes of the song's key, with any note switched off. Speed, how fast
the note is reached; Human, how much slower on a held note; Vibrato, how much of the singer's own
is kept; Throat, which moves the vowel's shape without the pitch; Breath, the level of what has no
pitch; Blend.

Pitch is found by YIN (A. de Cheveigné and H. Kawahara, JASA 111, 2002), 69 to 920 Hz, every
5.3 ms, searched at 12 kHz and placed at 48 kHz. The voice is put back together by pitch-synchronous
overlap-add (E. Moulines and F. Charpentier, Speech Communication 9, 1990): two periods round each
mark, laid down as far apart as the note to be heard needs. Marks are placed between samples by
correlation with the period before. Throat reads each grain faster or slower.

The tuning rule is not from a paper. The sung pitch is split into a slow part (80 ms) and the rest.
The slow part is drawn to the nearest allowed note over Speed, more slowly on a note held past
150 ms by up to 600 ms times Human. The rest is kept at Vibrato. A leap of more than 1.2 semitones
starts a new note, and a note is held until another is nearer by 0.2.

With no note to go to and Throat at nothing, pitched sound comes out as it went in; unpitched sound
does too at Breath 100%. It comes out 2560 samples (53 ms) late, which the engine reads ahead.

## Measured

`test_oriki.cpp`, on voices made in the test (harmonics through two resonances, some with noise):
104 of 104 found from 80 to 800 Hz with none an octave out, within 0.1 cent; corrected notes within
0.04 cents of the note; drawn and played curves identical; bit-exact at rest and for noise at Breath
100%; the same in blocks of 61 as of 128.

Natively on a desktop processor, eight mono voices add about 2.5% of a block.

## Not measured

Not tried on a recording of a real singer, not measured on a phone, not compared with another
corrector, and no one has judged it by ear. Creak, strong breathiness and fast slides are where a
detector of this kind is likeliest to go wrong.
