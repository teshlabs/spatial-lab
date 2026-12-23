# Loudness meter

Integrated loudness as ITU-R BS.1770 defines it. Used to match the Stereo and Space versions of a
song. The test checks the level the standard gives for a 997 Hz sine, that silence and very quiet
passages are gated out, and that pieces pushed with `restart()` between them do not share a window.

# True peak

The highest level between samples as well as on them, at four times the sample rate. The test uses
a sine whose samples all miss its crest by 3 dB.
