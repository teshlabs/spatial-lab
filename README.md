# Spatial Lab

A spatial mixing tool from Tesh Labs.

What is here now is the set of DSP building blocks in `engine/dsp.h`: third-order ambisonic encoding,
a gain ramp, a bell EQ, a compressor, a saturator and a 16-line reverb. `third_party/obr` holds the
binaural filters from Google's Open Binaural Renderer, with their licence.

Run the tests:

    cd engine/tests && g++ -std=c++17 -O2 test_dsp.cpp -o t && ./t
