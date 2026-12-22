# Spatial Lab

A tool from Tesh Labs for mixing stems in three dimensions on headphones.

The sound engine is C++17 with no outside libraries, compiled to WebAssembly for the browser.
Binaural filters come from Google's Open Binaural Renderer (`third_party/obr`, with its licences).

What works today: the engine mixes up to 32 sounds into a third-order sound field, filters it to
two ears by partitioned convolution, keeps a dry stereo path in time with it and ends in a true-peak
limiter. In the browser you can import WAV stems, give each a role and play the song. Stems stay in
the browser's private storage on the device and are read two seconds at a time.

"Engine check" runs sixteen moving sounds for ten minutes and reports the time per block and any gaps
in the sound, to show whether a device can mix with the full room.

## Build and test

You need a C++17 compiler, CMake, Node 22 and Emscripten 7.0.5. Once:

    cd app && npm ci

Then this runs everything CI runs:

    tools/check.sh

## Layout

    engine/       sound engine and its tests
    app/          the interface
    docs/         decisions taken and work left for later
    third_party/  binaural filters and their licences
