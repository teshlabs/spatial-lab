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
- [x] One tap: stem loading, every render type, long playback on a built-in generated song
- [x] Records gaps, memory, temperature, buffer size; times old and new paths
- [x] Report saved to Downloads
- [x] Runs in the emulator and writes a complete report

## 2a. Design foundations (from the screens specification in section 15; used by every later step)
- [ ] Colour roles in theme.css, no loose hex values in components; contrast tests
- [x] Barlow Condensed, tabular figures; nothing under 14 px at 915 x 412; values 16 to 18, titles 20, time 26
- [ ] 8 px rhythm, controls 44 px (never under 40 real px), main actions 48; touch and text size tests
- [ ] One set of buttons, switches, sliders, knobs, faders, meters, fields, menus, sheets and notices, with rest, pressed, selected, focused, disabled and busy states
- [ ] One drawn icon family, 24 px grid, 1.8 px line, with words
- [x] Motion: press 80 ms, panels 180 ms, screens 220 ms, transform and opacity only, reduced motion honoured; light haptics with a setting
- [x] Every current screen photographed at 915x412, 780x340, 1280x800, 1920x1080 before changing it (kept out of the repository)
- [x] CONTRIBUTING.md allows the muted blue for bass sounds only

## 3. Loading (target 5x)
- [ ] Reproduce the old figures
- [x] Android imports natively from the picked files: one copy, 16/24 bits kept, four at once,
      Android decoders for compressed audio, mono test during the only read
- [x] One conversion to the session rate at present quality or better; waveforms in the same read
- [x] Song opens at once and stems arrive; space needed shown first
- [x] Read from storage as needed; audio memory for 128 stereo sounds under 60 MB
- [x] Browser version faster where the browser allows
- [x] Proof: imported samples match the old path; old and new times reported (emulator times,
      docs/measurements.md; loading is 2.9 times faster there, not 5)

## 4. Rendering (target 3x)
- [ ] Reproduce the old figures
- [ ] Native render on Android, shared between cores by sound in long blocks
- [ ] Loudness measured during the render, level applied while writing
- [ ] Several formats share one pass; written directly to Downloads
- [x] Foreground service with notification and Cancel
- [x] RF64/BW64 past 4 GB
- [x] Proof: matches the old render within 24-bit rounding or the difference is measured;
      two renders are identical

## 5. Playback
- [x] Workers mix ahead into a lock-free queue (about 200 ms); callback only copies; about 40 ms
      while dragging, without clicks
- [x] Silent sounds' head filters skipped (their effects still run, since many keep time or ring)
- [ ] Whole sounds per thread for longer stretches
- [x] Performance Hint API where available; cores not pinned
- [x] Costly unchanged effects frozen in the background, invisibly and reversibly (after a
      break-up, once the song stops)
- [x] Meters, playhead and movement corrected for output delay; device changes survived (the delay the
  system reports; a phone over Bluetooth is not tested)
- [x] Struggling notice gone from normal use; every gap and step-down in the Phone check log
- [ ] NEON optimisation of the costliest parts, sound unchanged
- [x] Proof: stress tests with artificial delays, and the allocation test
- [ ] Targets on the S21 FE (only a real phone can tick): 64 stereo stems with effects for
      30 minutes without gaps or quality loss; 128 stereo stems without gaps

## 6. Placement to the standard
- [x] Standard mode: room box, no level change with distance, size, snap, zone control;
      BS.2127 allocentric panner in C++ with its licence
- [x] Default for new songs with a speaker setup or for Atmos; Free unchanged; conversion explicit
      and undoable
- [x] Virtual speakers, speaker files and ADM use the same positions
- [x] Bed or object per sound, count out of 118
- [x] Proof: within 0.1 dB of "ear" over a dense grid on every layout it supports

## 7. Rooms
- [x] Diffuse-field coherence and spectrum from the chosen head; every tail matches
- [x] ISO 9613-1 air absorption, materials, scattering, more reflection directions, handover
- [x] Measured responses for concert hall, church and cathedral where licences allow (hall and
      cathedral measured; no church could be used, and the app says so)
- [x] Studios to BS.1116 decay with controlled early reflections
- [x] Car: modes, glass and seat reflections, no tail
- [x] Rooms on headphones and in speaker renders; early and tail amount per sound
- [x] Each room shows measured decay, clarity, width and source
- [x] Proof: automated measurement of every room (decay 10% per octave, C80 1 dB, coherence 0.1);
      old songs keep old rooms

## 8. Immersive master
- [x] dbmd chunk: binaural modes, trims, downmix, frame rate, truthful originator
- [x] Timecode start and frame rate, trim and downmix settings, band-limited LFE, linked limiter
- [x] Metadata preserved on open and save again
- [x] Pre-render check with fix buttons
- [x] Album export with gapless joins
- [x] Comparison pack
- [x] Proof: round trips, schema checks, "ear" and FFmpeg read the files, dbmd checksums valid

Proof notes: "ear" and FFmpeg read the files; "ear" renders the comparison pack's ADM within 0.55 dB of the 7.1.4 file on every channel. The schema check is "ear" loading the XML; no separate XSD run. Dolby's renderer and distributors are untested.

## 9. Mixing tools
- [x] Redo and history list
- [x] Multiple selection; group move, turn, spread, scale
- [x] Linked and mirrored pairs
- [x] Search and filter
- [x] Templates
- [x] Timed glides between snapshots
- [x] Tempo and time signature changes

## 10. Sound in space
- [x] Direction and opening angle per sound
- [x] Near-head handling under one metre, checked against theory
- [x] Optional Doppler and object muffling, off by default

## 11. Monitoring
- [x] Solo and mute per speaker, height layer, surrounds
- [x] A meter per speaker
- [x] One-tap 7.1.4, 5.1.4, 5.1, stereo, headphones at matched loudness
- [x] Short-term and integrated loudness, range, correlation while playing
- [x] Warnings naming sounds that drop in a stereo fold
- [x] Multichannel USB output, named pink-noise checks, per-speaker delay, level, EQ (engine proved; no interface tried)
- [x] Head tracking from OSC trackers
- [ ] Head tracking from earphones through Android's sensor: Android lets only the system read it (docs/decisions.md)

## 12. Effects
- [x] Gate/expander with filtered detector
- [x] De-esser with listen
- [x] Linked EQ and compression across the bed
- [x] Dither with an off switch
- [x] Every effect tested for response, distortion, aliasing, delay; results published; failures fixed

## 13. Film, formats and creation
- [x] Video in sync, timecode, dialogue loudness
- [x] Import 5.1, 7.1.4, ambisonics
- [ ] 96 kHz sessions
- [x] DAWproject and AAF import, listing what was not carried
- [x] IAMF objects if public tools support version 2, else unchanged
- [x] MIDI and OSC control with learn
- [x] Microphone and instrument recording, permission asked only when used

## 14. Keeping work safe
- [x] Automatic earlier versions with restore
- [x] User-chosen backup folder
- [x] Storage warnings
- [x] Media playback service
- [x] Kill tests during loading, editing, saving, rendering lose nothing saved

## 15. Screens
The full pass over every screen, to the specification the owner gave on 28 December, which replaces
the first step 15. Warm wood, dark metal and lit controls; the sound is the brightest thing on screen.
No stock gradients, glass cards, glow, emojis, robot or sparkle icons, or decoration that means nothing.

Colour: ground #14110E, panel #1C1814, raised #2A241D, wells #0B0907, hairline #463C31, edges that
must be seen at least #8C7D69 on panels; text #F5ECDD, secondary #C9BBA5; rings #E8E6E1 on #0E0E0C;
amber #FFB000 only for selected or on, the one main action and live speaker light, text on it
#1A1208, one filled amber button a screen, selected items amber outline and text on #2B2110; Play
cream, Record red, problem #FF6B57 and good #7FD1A0 with symbol and words; voice #F9E6A3, drum
#E4705D, bass #6F89B6, keys #62BBAD, string #BB91F3, effect #A5CF75, always with number and name,
the same on every screen, changeable. Each room tints the Stage slightly without lowering contrast.

Frame:
- [ ] 915x412 base; main actions near lower corners and side edges; destructive never beside common
- [x] One rail (Session, Stage, Console, Rack, Listen, Render), on the Stage too; the mark opens Songs, Notes, Learn, Settings
- [ ] One top bar: song and format, time and bar, transport, Undo, Redo, Hear; no transport elsewhere
- [ ] Tablet and desktop show Stage with Console or Session with Stage
- [ ] Wood on rail and Home only, brushed metal on Console only, light from top left, no gloss on text
- [ ] Knobs and faders: large touch area, value while moving, fine with second finger, double tap resets, tap number to type
- [ ] Meters green, amber, red with peak hold and numbers, matching the engine
- [ ] A sound flies from its row to its place; a render bar becomes the saved file; nothing loops

Opening:
- [ ] Native vector splash on Android 12+, at most 1000 ms on #0E0E0C, no flash, jump or second logo
- [ ] Rings and six lights, amber lens at 1.0 s, names at 1.2 s, mark shrinks to Home, lights become the dots on song pictures
- [ ] Full version with sound once after install (2.5 s), then 1.2 s and silent with a sound setting; tap skips; never delays loading; no sound over other audio or in silent mode
- [x] Browser: no "Tap to begin"
- [x] App icon (adaptive and single colour) and notification icon redrawn

Screens:
- [ ] Home: New song for Headphones, Atmos music, Film, VR and 360, then Choose stems; song cards with Stage miniatures; hold for rename, copy, back up, earlier versions, delete; demo; Open session or ADM; free space; licences in Settings; demo card when empty
- [ ] Load stems: rows at once with waveform, name, type, colour, bed or object; select many; total progress and space; Open before loading ends
- [ ] Session: tracks, named sections, clips, movement lanes; tools bottom left; side panel with chosen sound and small live Stage; cream playhead
- [ ] Stage: true room box in Standard with named speakers lit by the chosen sound; dome and rings in Free; Room, Top, Rear; height line, level ring, size cloud; names never collide or cover speakers, stacks fan out; panel with position, height, size, headphone mode, Snap, Move; Select and Find; panel can hide
- [ ] Console: name, colour, bed/object badge, effects named properly, place dial, fader with scale, meters, mute, solo; groups in place; object count and speaker meters; listening controls fixed right
- [ ] Rack: Tone, Dynamics, Colour, Space, Time and pitch, Repair; search, favourites, recents; one face layout; bypass, compare, presets, undo in the same place
- [ ] Rooms: drawn picture of each, size, decay, clarity, width, measured or modelled; hear before choosing; early and tail
- [ ] Listen: head and headphones, hear it elsewhere, speaker setup; current choice shown
- [ ] Master: level at each ear, energy map, loudness over time, tone against references, fold-down warnings; "Render"; no duplicate export buttons
- [ ] Render: formats left, "Ready to deliver?" with value and Fix right, one button saying what it does, one progress with Cancel, saved files with Open and Share
- [ ] Notes and blind tests dark, paper only as a detail
- [ ] Learn, Settings (grouped, searchable, version: done), Phone check, dialogs, permissions, notifications, update screen, web download page
- [ ] First-use, empty, loading, long-name, 128-sound, no-space, failed and offline states for every screen
- [ ] Words short and plain, buttons are verbs, one name for each thing; industry words (bed, object, size, snap, binaural render mode, trim, downmix, re-render); TalkBack labels; larger text; five-minute guided first mix

Proof:
- [ ] Three layouts each tried for Home, Stage, Console and Render at phone size with a 42-sound song; reason for the choice recorded
- [ ] Tests for contrast, touch size, text size, overlap, cut text, and screenshots of each main screen and state
- [ ] Home to a saved render is clear without the guide and needs no hidden gesture
- [ ] 60 frames a second on the S21 FE (needs the phone); interface work never disturbs audio
- [ ] Critical review as a mixer, a first-time user and a senior designer; serious points fixed
- [ ] Before and after pictures of every screen in the final report

## Added by the road-to-standard notes
These came with the brief as background. The last three need people, so only they can tick them.
- [x] Load stems suggests bed or object from each file's name (with step 15)
- [ ] Layouts that suit a folding phone (with step 15)
- [ ] Five working mixers finish a first mix without help
- [ ] One finished reference mix from stems cleared for this use
- [ ] Someone with Dolby's renderer compares the comparison pack and reports the result

## 16. Proof and finish
- [x] Measurements page with how to repeat
- [x] Session format documented; later.md, README, guide, in-app help corrected
- [x] tools/check.sh and emulator tests on a clean copy of main; line-by-line comparison (the unticked lines of this file are what the comparison found)
- [x] Live site and APK confirmed; an installed older app updates without losing songs (version 332; the update from 227 in the emulator)
- [x] Final report
