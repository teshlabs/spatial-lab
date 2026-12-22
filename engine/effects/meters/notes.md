# Loudness meter

Integrated loudness as ITU-R BS.1770 defines it. Used to match the Stereo and Space versions of a
song. The test checks the level the standard gives for a 997 Hz sine, that silence and very quiet
passages are gated out, and that pieces pushed with `restart()` between them do not share a window.
