# Measured rooms

`engine/space/measured_rooms.h` is made by `prepare_rooms.py` from two responses of the Open
Acoustic Impulse Response Library (OpenAIR, www.openairlib.net), Audiolab, University of York,
both under Creative Commons Attribution 4.0 International
(https://creativecommons.org/licenses/by/4.0/):

- York Minster, measured by Damian T. Murphy:
  https://webfiles.york.ac.uk/OPENAIR/IRs/york-minster/ (`minster1_bformat_48k.wav`, 23.69 m).
- Jack Lyons Concert Hall, University of York, measured by Alex Duffell, Aishwarya Sridhar and
  Zhong Li: https://webfiles.york.ac.uk/OPENAIR/IRs/jack-lyons-concert-hall-university-york/
  (`rir_jack_lyons_lp2_96k.wav`, 10 m).

Changes made: the direct sound removed, the source's and microphone's colour taken out, the level
set against a sound a metre away, the first 80 ms kept, and the rest reduced to each octave's
decay time and energy.

The licence of each was read on 28 December 2026 from the library's page for it as a web search
showed it: the library's own site was answering with an expired certificate and errors.

Not used: Holy Trinity Church (no licence could be read, so the app's church stays a modelled
room), and the Arvedi Auditorium set (Zenodo 20098848, CC BY 4.0), which is the signals of an
eight-capsule array rather than a sound field, one 900 MB archive; the measured concert hall is
Jack Lyons.
