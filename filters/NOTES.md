Binaural filters from Google's Open Binaural Renderer (github.com/google/obr), unmodified audio data,
unpacked from the embedded arrays into WAV files. 48 kHz, 16-bit, 16 channels (3rd order, ACN, SN3D).
direct: 256 samples. ambient: 8192 samples. l and r are the two ears.
Render: ear = sum over 16 channels of (field channel convolved with filter channel).
The direct front filter peaks at sample 104, so delay any unfiltered path by 104 samples.
Keep LICENSE and PATENTS beside these files.
