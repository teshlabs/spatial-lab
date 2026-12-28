<p align="center">
  <img src="app/public/icons/icon.svg" width="96" alt="Spatial Lab">
</p>

<h1 align="center">Spatial Lab</h1>

<p align="center">
  An immersive audio workstation for the phone and the desktop.<br>
  Place stems around, above and below the listener, mix them, and render for headphones, speakers or delivery.
</p>

<p align="center">
  <a href="https://teshlabs.github.io/spatial-lab/"><b>Open in the browser</b></a> ·
  <a href="https://teshlabs.github.io/spatial-lab/android.html"><b>Get the Android app</b></a> ·
  <a href="docs/guide.md">User guide</a>
</p>

<p align="center">
  <a href="https://github.com/teshlabs/spatial-lab/actions/workflows/ci.yml"><img src="https://github.com/teshlabs/spatial-lab/actions/workflows/ci.yml/badge.svg?branch=main" alt="Build status"></a>
</p>

![The Stage: every sound placed in a room around the listener](docs/images/stage.jpg)

| Session | Console |
|---|---|
| ![The timeline, with sections, clips and movement](docs/images/session.jpg) | ![The desk, with a strip for each sound and group](docs/images/console.jpg) |
| **Rack** | **Render** |
| ![The effect rack](docs/images/rack.jpg) | ![The files a song can be rendered to](docs/images/render.jpg) |

## What it does

- **Imports** WAV, FLAC, MP3 and M4A (AAC or Apple Lossless) stems, up to 128 sounds in a song.
- **Opens** ADM BWF masters, with each object's position and movement, 5.1, 7.1.4 and ambisonic
  files, and DAWproject and AAF mixes, listing what is not carried over.
- **Records** from a microphone or instrument onto the timeline.
- **Keeps** earlier versions of each song, and backs songs up to a folder you choose on Android.
- **Places** each sound in three dimensions, by dragging it or choosing an exact position, with its
  distance, width and height.
- **Moves** sounds along ready pans, shapes, drawn paths or live recordings, in time with the song.
- **Sends** a sound to chosen speakers by percentage, and to the subwoofer.
- **Edits** clips without altering the recordings: trim, cut, fade, reverse, pitch, stretch and takes.
- **Mixes** on a desk with groups, returns, automation, a patch bay and a true-peak limiter.
- **Simulates** ten rooms, from a car and a bedroom to a concert hall and a cathedral, two of
  them measured in real buildings.
- **Checks** the mix by loudness-matched stereo comparison, reference tracks and blind tests.

## Render formats

All audio is rendered at 48 kHz. WAV and FLAC are 24-bit.

| Render | File | For |
|---|---|---|
| Binaural | WAV, FLAC or 320 kbps MP3, 2 channels | Headphones |
| Stereo | WAV, FLAC or 320 kbps MP3, 2 channels | Ordinary release |
| ADM BWF | WAV with ADM metadata (ITU-R BS.2076), 7.1.2 bed and up to 118 object channels | Immersive delivery through a distributor |
| Ambisonics | WAV, 16 channels, third order AmbiX (ACN, SN3D) | 360 and VR work |
| IAMF | 7.1.4 channel audio or, in version 2, each sound as an object; 24-bit PCM | The open immersive format of the Alliance for Open Media |
| Speakers | WAV, one channel per speaker | Studios and speaker systems |
| Stems | ZIP of WAVs, each with its effects | Any DAW |
| Session | `.spatiallab` | Backup, or moving a song between devices |
| Decisions | JSON | A record of the mix |

Each audio render reports integrated loudness (ITU-R BS.1770) and true peak. The ADM file is held to
-18 LUFS and -1 dBTP, measured on a 5.1 version of the mix.

## Speaker setups

Headphones, stereo, quad, 5.1, 5.1.2, 5.1.4, 7.1, 7.1.2, 7.1.4, 9.1.4, 9.1.6, Auro-3D 9.1,
Auro-3D 11.1 and 22.2. Speakers and subwoofer are drawn where ITU-R BS.2051 puts them, where it has
the layout.

## Effects

| Kind | Effects |
|---|---|
| Equalisers | Parametric EQ (16 bands, dynamic), Tube EQ, Tone EQ, Low and high cut |
| Dynamics | FET, optical and bus compressors, Compressor, Transient shaper, Ducking, Limiter |
| Colour | Tape, Multiband saturator, Saturation |
| Space | Directional reverb, Room reverb, Delay, Pitch spreader, Chorus and rotary |
| Time and pitch | Stutter, Pitch correction |

## Using it

1. Open the [app](https://teshlabs.github.io/spatial-lab/) and choose **Play the demo**, or **Choose stems**.
2. On the **Stage**, drag sounds into place. Double tap one for exact positions, pans and speaker sends.
3. Balance on the **Console** and add effects from the **Rack**.
4. Press **Render**.

It works offline after the first visit. **How to use**, on the first screen, explains the steps and the
terms; the [user guide](docs/guide.md) covers each screen, [measurements](docs/measurements.md) what has been
measured, and [session format](docs/session-format.md) how a song is stored.

The Android app needs a 64-bit Arm phone with Android 10 or later. It works with no network and
updates itself; Android asks once to let it install its own updates.

## How it works

The engine is C++17 with no outside libraries. The browser runs it as WebAssembly in an AudioWorklet;
the Android app runs it natively through [Oboe](https://github.com/google/oboe). Playback and export
use the same code.

```mermaid
flowchart LR
  A[Stems] --> B[Clips and inserts]
  B --> C{Placement}
  C -->|headphones| D[Measured head filters<br>and third-order ambisonic room]
  C -->|speakers| E[Speaker panner]
  C -->|delivery| F[ADM bed and objects]
  D --> G[Master and limiter]
  E --> H[Multichannel WAV]
  F --> I[ADM BWF]
  G --> J[Binaural and stereo WAV]
```

## Testing

Every change is built with two compilers and run through engine tests, app tests, browser tests at
phone and desktop sizes, and the Android app in an emulator. They check, among other things, that
sounds arrive at the correct ear and speaker, that an export matches playback, that rendering twice
gives the same bytes, and that the audio thread does not allocate.

## Limits

- It has not been measured across a range of phones. **Engine check** in the app shows what a device can do.
- The ADM file is read by the EBU ADM Renderer. It has not been tried with Dolby's tools or a
  distributor, and another renderer may measure its loudness a little differently.
- Speaker renders have been checked by their channels, not by ear on a speaker system.
- IAMF is written (7.1.4, lossless PCM) and was checked against FFmpeg's decoder, but not against players or distributors. Songs are worked in at 48 kHz.
- A single WAV file is limited to 4 GB.

## Build and test

You need a C++17 compiler, CMake, Node 22 and Emscripten 7.0.5. Once:

    cd app && npm ci

Then this runs everything CI runs:

    tools/check.sh

The Android app is built from the web build, with the Android SDK (platform 36 and NDK
29.0.14206865), JDK 21 and Gradle 8.14: `npm run build` in `app`, then `gradle -p android
assembleDebug`.

| Folder | Contents |
|---|---|
| `engine/` | The sound engine and its tests |
| `app/` | The interface |
| `android/` | The Android app around the engine and the interface |
| `docs/` | The user guide, decisions taken and work left for later |
| `third_party/` | Head and room filters, measured halls, the listener figure, and their licences |

## Credits

- Head filters are made from the [SADIE II](third_party/sadie) measurements, Apache 2.0.
- The measured room comes from Google's [Open Binaural Renderer](third_party/obr), with its licences.
- The listener on the Stage is posed from the [MakeHuman](third_party/makehuman) body, CC0.
- MP3 files are written with [lamejs](third_party/lamejs), LGPL 3.0.
- The Android app reads FLAC with [dr_flac](third_party/dr_flac), public domain.
- The Android app plays through Google's [Oboe](https://github.com/google/oboe), Apache 2.0.

A Tesh Labs project. Copyright Daniel Olumide Omotesho, all rights reserved; the third-party parts keep
their own licences. Dolby, Dolby Atmos, Auro-3D and Android are trademarks of their owners; this
project is not affiliated with or endorsed by them.
