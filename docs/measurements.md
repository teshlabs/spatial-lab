# Measurements

[Back to the README](../README.md)

Taken on a Linux development machine on 28 December. None of it was measured on a phone.

## Panner

Standard mode against the EBU ADM Renderer (`ear`), the reference of ITU-R BS.2127: 58,090 places,
sizes and snaps on 10 layouts, furthest apart 0.00000 dB.

Repeat: build the engine (`cmake -S engine -B build && cmake --build build`), install `ear` from
PyPI, then `tools/check_panner.py build/panner_tool`.

## Rooms

Heard through head D1. T30 is the measured decay; C80 is the mean of 500 Hz, 1 kHz and 2 kHz, against
Barron's revised theory at the same distance. Single octaves differ more than the mean: by up to
2.6 dB at 250 Hz in the orchestra hall. Studios and the car are built to their decay times and are not
judged against Barron, whose theory is for large rooms.

| Room | Source, m | Decay asked at 500 Hz, s | T30 at 500 Hz, s | C80, dB | Barron, dB |
| --- | ---: | ---: | ---: | ---: | ---: |
| Studio | 2.8 | 0.33 | 0.34 | 14.4 | 16.1 |
| Small studio | 1.8 | 0.22 | 0.22 | 21.5 | 23.7 |
| Bedroom | 1.3 | 0.40 | 0.43 | 10.8 | 12.8 |
| Living room | 2.0 | 0.50 | 0.48 | 8.4 | 10.0 |
| Car | 0.7 | 0.09, as four cars measure | 0.10 | 60.4 | 61.8 |
| Club | 7.2 | 1.00 | 1.00 | 3.5 | 4.1 |
| Concert hall | 10 | 1.90 | 1.85 | 0.8 | 1.6 |
| Orchestra hall | 10 | 1.80 | 1.85 | 0.2 | 0.5 |
| Church | 10 | 2.60 | 2.62 | -2.1 | -1.5 |
| Cathedral | 10 | 8.40 | 8.40 | -4.7 | -3.8 |

The automated test, `engine/tests/test_rooms.cpp`, holds decay within 10 percent in each octave,
the large rooms' C80 within 1 dB and the late tail's coherence between the ears within 0.1 of the
head's own diffuse field.

Repeat: `tools/measure_rooms.sh`, and `ctest --test-dir build -R test_rooms`.

## Effects

Level, distortion, aliasing and delay of each insert effect: [effects.md](effects.md). Repeat:
`WRITE_EFFECTS=1 npm test` in `app/`.

## Renders

- Two renders of one song give the same bytes (`app/test/exports.test.ts`, and the Android test of
  the demo).
- The Android engine's binaural and stereo files are at most 3 steps of 24 bits from the browser's
  (-126 dB below the mix); speaker and ADM files at most 1 step. The difference is floating-point
  arithmetic compiled two ways.

Repeat: `npm test` in `app/`, and the emulator tests with `tools/emulator-test.sh`.

## Loading and rendering times

Android 15 emulator with 4 cores on a CI machine, build 327, the Phone check's quick song
(8 stems of 10 s). These compare the old path with the new on one machine; they do not say what a
phone takes.

| Work | Old | New |
|---|---|---|
| Loading | 6.31 s | 2.17 s |
| Binaural and stereo | 3.53 s | 4.67 s |
| ADM | 4.70 s | 4.35 s |
| Speakers | 4.56 s | 4.23 s |

Loading is about 2.9 times faster, short of the target of 5. Rendering is not faster, and the
binaural and stereo pair was slower natively here, against a target of 3 times faster.

Repeat: run the emulator tests and read "what the tests measured" in their log, or run Settings,
Phone check on a phone.

On a 4-core x86 build machine, 20 s of the demo renders in 5.2 s natively and 6.0 s in
WebAssembly; on one core the native render takes 5.5 s. The time goes into the effects and rooms
themselves, and what can run side by side within a 128-sample block is too little for more cores
to help much. The target of 3 times faster needs the engine to work sound by sound over long
blocks, which has not been done.

## Not measured

Speed, heat and gaps on the Galaxy S21 FE; anything against Dolby's renderer; acceptance by any
distributor. Settings has a Phone check that records the first of these on the phone itself.
