# Work: from a feature-rich app to a mixing suite

An item is ticked only when its proof passes. If the work is interrupted, resume from this file:
take the first unticked item, start a branch from main, and open one pull request per idea.

The build measured against is version 227 (25 December 2026). Reproduce a figure before changing
the code it describes.

## Rules that hold throughout
- One idea per pull request, started from main, merged only when every check passes, by fast-forward.
- Choices go in `decisions.md`. No placeholders, fake meters or invented figures.
- Songs made earlier open and sound as they did.
- Everything reaches installed phones through the app's own updater.
- `android/signer.sha256`, the package name, minSdk 29, the page address, `app.json`,
  `spatial-lab.apk`, the `ci` workflow's name and the `android-signing` cache do not change.
- APK under 60 MB.

## 0. Self-update (before step 1)
- [x] Never install while playing, recording, loading, saving or rendering, also in the background
      (InstallGateTest; what counts as work is reported by the page)
- [x] A failed or refused install is reported in plain words, with Try again (app-update browser
      test against a stand-in; a real refusal needs a phone)
- [x] Installed version, available version and download size shown, with Check now
- [x] On mobile data, ask before downloading (screen tested with a stand-in; needs a phone on
      mobile data to confirm)
- [x] A broken download resumes or restarts safely (DownloadTest)
- [x] Emulator test: install version 227, make a song, update over it, the song opens and renders
      the same

## 1. Saving
- [x] Each save has its own handle; saves queue; a repeat press for a file being saved is ignored
- [x] IS_PENDING until complete, size checked, partial files deleted
- [x] Progress, then "Saved to Downloads" with Open and Share; failures give the real reason
- [x] A taken name gets a new one; works in airplane mode
- [x] Unit tests: overlapping, cancelled and full-storage saves
- [x] Emulator: 20 saves across every format, each reopened and checked

## 2. Phone check
- [ ] One tap: stem loading, every render type, long playback on a built-in generated song
- [ ] Records gaps, memory, temperature, buffer size; times old and new paths
- [ ] Report saved to Downloads
- [ ] Runs in the emulator and writes a complete report

## 3. Loading (target 5x)
- [ ] Reproduce the old figures
- [ ] Android imports natively from the picked files: one copy, 16/24 bits kept, four at once,
      Android decoders for compressed audio, mono test during the only read
- [ ] One conversion to the session rate at present quality or better; waveforms in the same read
- [ ] Song opens at once and stems arrive; space needed shown first
- [ ] Read from storage as needed; audio memory for 128 stereo sounds under 60 MB
- [ ] Browser version faster where the browser allows
- [ ] Proof: imported samples match the old path; old and new times reported

## 4. Rendering (target 3x)
- [ ] Reproduce the old figures
- [ ] Native render on Android, shared between cores by sound in long blocks
- [ ] Loudness measured during the render, level applied while writing
- [ ] Several formats share one pass; written directly to Downloads
- [ ] Foreground service with notification and Cancel
- [ ] RF64/BW64 past 4 GB
- [ ] Proof: matches the old render within 24-bit rounding or the difference is measured;
      two renders are identical

## 5. Playback
- [ ] Workers mix ahead into a lock-free queue (about 200 ms); callback only copies; about 40 ms
      while dragging, without clicks
- [ ] Whole sounds per thread for longer stretches; silent sounds skipped
- [ ] Performance Hint API where available; cores not pinned
- [ ] Costly unchanged effects frozen in the background, invisibly and reversibly
- [ ] Meters, playhead and movement corrected for output delay; device changes survived
- [ ] Struggling notice gone from normal use; every gap and step-down in the Phone check log
- [ ] NEON optimisation of the costliest parts, sound unchanged
- [ ] Proof: stress tests with artificial delays, and the allocation test
- [ ] Targets on the S21 FE (only a real phone can tick): 64 stereo stems with effects for
      30 minutes without gaps or quality loss; 128 stereo stems without gaps

## 6. Placement to the standard
- [ ] Standard mode: room box, no level change with distance, size, snap, zone control;
      BS.2127 allocentric panner in C++ with its licence
- [ ] Default for new songs with a speaker setup or for Atmos; Free unchanged; conversion explicit
      and undoable
- [ ] Virtual speakers, speaker files and ADM use the same positions
- [ ] Bed or object per sound, count out of 118
- [ ] Proof: within 0.1 dB of "ear" over a dense grid on every layout it supports

## 7. Rooms
- [ ] Diffuse-field coherence and spectrum from the chosen head; every tail matches
- [ ] ISO 9613-1 air absorption, materials, scattering, more reflection directions, handover
- [ ] Measured responses for concert hall, church and cathedral where licences allow
- [ ] Studios to BS.1116 decay with controlled early reflections
- [ ] Car: modes, glass and seat reflections, no tail
- [ ] Rooms on headphones and in speaker renders; early and tail amount per sound
- [ ] Each room shows measured decay, clarity, width and source
- [ ] Proof: automated measurement of every room (decay 10% per octave, C80 1 dB, coherence 0.1);
      old songs keep old rooms

## 8. Immersive master
- [ ] dbmd chunk: binaural modes, trims, downmix, frame rate, truthful originator
- [ ] Timecode start and frame rate, trim and downmix settings, band-limited LFE, linked limiter
- [ ] Metadata preserved on open and save again
- [ ] Pre-render check with fix buttons
- [ ] Album export with gapless joins
- [ ] Comparison pack
- [ ] Proof: round trips, schema checks, "ear" and FFmpeg read the files, dbmd checksums valid

## 9. Mixing tools
- [ ] Redo and history list
- [ ] Multiple selection; group move, turn, spread, scale
- [ ] Linked and mirrored pairs
- [ ] Search and filter
- [ ] Templates
- [ ] Timed glides between snapshots
- [ ] Tempo and time signature changes

## 10. Sound in space
- [ ] Direction and opening angle per sound
- [ ] Near-head handling under one metre, checked against theory
- [ ] Optional Doppler and object muffling, off by default

## 11. Monitoring
- [ ] Solo and mute per speaker, height layer, surrounds
- [ ] A meter per speaker
- [ ] One-tap 7.1.4, 5.1.4, 5.1, stereo, headphones at matched loudness
- [ ] Short-term and integrated loudness, range, correlation while playing
- [ ] Warnings naming sounds that drop in a stereo fold
- [ ] Multichannel USB output, named pink-noise checks, per-speaker delay, level, EQ
- [ ] Head tracking (Android head tracker sensor, OSC)

## 12. Effects
- [ ] Gate/expander with filtered detector
- [ ] De-esser with listen
- [ ] Linked EQ and compression across the bed
- [ ] Dither with an off switch
- [ ] Every effect tested for response, distortion, aliasing, delay; results published; failures fixed

## 13. Film, formats and creation
- [ ] Video in sync, timecode, dialogue loudness
- [ ] Import 5.1, 7.1.4, ambisonics
- [ ] 96 kHz sessions
- [ ] DAWproject and AAF import, listing what was not carried
- [ ] IAMF objects if public tools support version 2, else unchanged
- [ ] MIDI and OSC control with learn
- [ ] Microphone and instrument recording, permission asked only when used

## 14. Keeping work safe
- [ ] Automatic earlier versions with restore
- [ ] User-chosen backup folder
- [ ] Storage warnings
- [ ] Media playback service
- [ ] Kill tests during loading, editing, saving, rendering lose nothing saved

## 15. Screens
- [ ] Start: Headphones, Atmos music, Film or VR
- [ ] Load stems: bed/object for many at once
- [ ] Stage: room box, speaker gains, top and rear views, size cloud, one panel
- [ ] Session: bars and timecode, video window
- [ ] Console: bed/object badges, numbers, count, speaker meters
- [ ] Render: tick formats, one button, one progress bar, checks, Saved
- [ ] Industry words
- [ ] 40 px touch targets on the S21 FE, larger text, tablet and desktop, TalkBack labels
- [ ] Five-minute guided first mix; main path uncrowded
- [ ] Screenshots reviewed at phone, tablet and desktop sizes

## Added by the road-to-standard notes
These came with the brief as background. The last three need people, so only they can tick them.
- [ ] Load stems suggests bed or object from each file's name (with step 15)
- [ ] Layouts that suit a folding phone (with step 15)
- [ ] Five working mixers finish a first mix without help
- [ ] One finished reference mix from stems cleared for this use
- [ ] Someone with Dolby's renderer compares the comparison pack and reports the result

## 16. Proof and finish
- [ ] Measurements page with how to repeat
- [ ] Session format documented; later.md, README, guide, in-app help corrected
- [ ] tools/check.sh and emulator tests on a clean copy of main; line-by-line comparison
- [ ] Live site and APK confirmed; an installed older app updates without losing songs
- [ ] Final report
