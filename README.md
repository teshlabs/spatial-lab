# Spatial Lab

A tool from Tesh Labs for mixing stems in three dimensions on headphones.

The sound engine is C++17 with no outside libraries, compiled to WebAssembly for the browser.
Binaural filters come from Google's Open Binaural Renderer (`third_party/obr`, with its licences).

What works today: the engine mixes up to 32 sounds into a third-order sound field, filters it to
two ears by partitioned convolution, keeps a dry stereo path in time with it and ends in a true-peak
limiter. In the browser you can import WAV stems, give each a role and play the song. Stems stay in
the browser's private storage on the device and are read two seconds at a time.

## Build and test

Engine tests, with any C++17 compiler and CMake:

    cmake -S engine -B build && cmake --build build && ctest --test-dir build --output-on-failure

The app needs Node 22 and Emscripten 7.0.5:

    tools/build-engine.sh
    cd app && npm ci && npm test && npm run build && npm run e2e

## Layout

    engine/       sound engine and its tests
    app/          the interface
    docs/         decisions taken and work left for later
    third_party/  binaural filters and their licences
