# Spatial Lab

A tool from Tesh Labs for mixing stems in three dimensions on headphones.

The sound engine is C++17 with no outside libraries, compiled to WebAssembly for the browser.
The head filters are made from the SADIE II measurements (`third_party/sadie`, Apache 2.0) and the
room from Google's Open Binaural Renderer (`third_party/obr`, with its licences). The listener on the
Stage is posed from the MakeHuman body (`third_party/makehuman`, CC0).

What works today: the engine places up to 128 sounds in one of ten environments, from a car to a cathedral, each through the measured filters for the
direction it is in. Reflections and reverb share a third-order sound field filtered to two
ears by partitioned convolution. A dry stereo path is kept in time with both, and the mix ends in a
true-peak limiter. In the browser you can import WAV, FLAC, MP3 and M4A (AAC or Apple Lossless) stems and play the song. Stems stay in
the browser's private storage on the device and are read two seconds at a time.

"Engine check" runs thirty-two moving sounds for ten minutes and reports the time per block and any gaps
in the sound, to show whether a device can mix with the full room.

The app is made for a phone held sideways and also works in a desktop browser. Import stems takes a WAV, FLAC, MP3 or M4A
file for each sound, all starting together, and Load stems lists them to be named, coloured and given
a type before the song opens. Every sound starts in front at one metre.

The transport is one pill: back to the start, play or pause, and record a movement.

Session is the song in time: its sounds down the side and their clips across, with named sections, a
loop, and Move, Cut and Draw tools. Loop part marks a passage to go round, fitted by two grips on the ruler. Clips can be moved, trimmed, cut, copied and deleted without
changing the recording. One sound at a time can open a lane, where Level, Angle, Height, Distance,
Width, Room or an effect's control is drawn over the song. Set the tempo by typing it, tapping it or
taking the one heard in the drums: it draws the bars and steps the snap, and never moves audio. Pinch
to zoom each way.

Stage shows the sounds round your head, in a room seen from behind you or in a plan from above, with
the speakers of the chosen setup, and its subwoofer, where ITU-R BS.2051 puts them. The listener
sits in the middle, wearing headphones when that is the setup. Drag
a sound to place it, set its height, choose Dry, Near, Room or Far, set a width, and record its
movement while the song plays. The ring round a sound is its level, and the shape on the floor shows
where the energy is coming from. You can also listen through virtual 5.1, 7.1 or 7.1.4 speakers. Double tap a sound to put it at an exact place, or to send it to chosen
speakers by percentage and to the subwoofer.
The controls stand along the top and side, clear of the room. Drag empty space to turn it any way, like a globe, and twist it with two fingers; two taps
there put the view back. Lock holds the room still while sounds are moved. Pinch, the + and − buttons or a mouse wheel zoom in, up to eight times. Tap
the chosen sound's name for its controls, where Centre puts it straight ahead and a tap on its angle,
height or distance types it. Sounds opens the list of them.

Hold a finger on a sound, or tap it twice, for its menu: its volume, ready pans (front to back, side
to side, diagonals, a circle, a spiral, up overhead, closer) timed in bars from the playhead, fades,
and recording of both movement and volume while the song plays.

Console is a desk: a strip for each sound, group and return, swiped along sideways, with its effects,
position, headphone mode, fader, meter, mute and solo. Tap a name to rename it or put it in a group,
tap the effects to add, order, replace or copy them, and drag round the dial to turn a sound about
your head. The Headphones strip holds the transport, Stereo | Space, and a headphone level, Dim and
Mono that no export ever hears.

The Stereo | Space switch compares the mix with your own stereo mix at matched loudness. Without one,
Stereo plays the sounds with nothing placed. Undo, or two fingers tapped together, takes back the last
change. Everything saves by itself.

Motion, from the Stage, sends sounds round a shape: circle, figure 8, spiral, pendulum, swarm,
square, rise or one you draw. Any number of them share the path, evenly spaced. They go round in time
with the song, faster and slower with their own loudness, or where your finger leads them, and six
knobs set the size, height, tilt, stretch, spacing and wander.

Edit, with a clip picked, opens it close up: drag its edges and fades, cut it at its hits, take out
its gaps, turn it round, change its pitch, length or throat, and choose which take plays each part.
The recordings are never changed.

The Read button (Touch and Latch on further taps) sets what moving a level, knob or place does while
the song plays. Touch writes the lane while you hold it; Latch goes on writing until you stop.

After a change, one tap records why: Clearer, Wider, Softer, Space for vox or Fun, with an optional
note. On the Console the question mark on a strip asks.

Rack shows the sixteen plugins. Choose a sound, a group or a space return and tap one to add it
and open its face; a lit corner marks those already there. Contour is a sixteen-band equaliser with
cuts, shelves, tilt and bands that move with the level, Danfo a FET-style compressor, Lagoon an
optical leveller, Èkó a delay whose echoes move round the head, and Harmattan a reverb that can ring
longer one way than another. The list of a sound's effects, at the top, switches them, drags its
inserts into any order (up to six), replaces and copies them, freezes the sound, and holds the send
to the room reverb and the older EQ, cut, compressor and saturation. On a face, drag a knob up or
right to raise it (or turn a mouse wheel), use a second finger for finer steps, tap twice to reset,
tap the number to type one. A|B holds two settings to compare. Each effect has a short note beside
its code in `engine/effects`.

The patch bay, reached from the rack or a face, moves controls by themselves: two waves, the
loudness of any sound, a sixteen-step pattern, a slow random drift, four macro knobs and the tip of
the phone. Pull a cable from one to a sound's level or place, a plugin's knob or a space's, and set
how much; up to 32 cables. A cable adds to where the control is set, or to its lane. Export and
freeze hear the same as playing, except for tilt, which they take as level.

Ears helps with the listening end. Its check plays short noise bursts through four measured heads
and asks where each one was, then says which head placed them best. It takes headphone correction
(three trims, and a parametric EQ file as AutoEq writes it) and can imitate a car, a phone speaker,
a church hall and other places at the same loudness. These are for playing only and are never in an
export.

Master prints the two-ear and stereo files, and three for elsewhere: every sound's stem with its
plugins, a 7.1.4 WAV for loudspeakers, and an ADM file in the shape of the
Dolby Atmos master profile (a 7.1.2 bed and moving objects), which the EBU ADM Renderer reads. Each render
shows its loudness and true peak, and the ADM file is turned down to -18 LUFS and -1 dBTP if it
is over. No
Dolby tool or distributor has been tried with it.

Contour's face is its curve over a live spectrum, before and after. Drag a band, pinch for its
width, tap twice for a new one, hold a button to hear the band alone, and start from a preset.
Danfo's is the yellow bus: drive into a fixed threshold, five ratios, and a needle that shows what
is really being taken off. Lagoon's is hammered green paint round a lamp that glows with the
reduction, over a bar showing how much its light cell remembers.

Harmattan runs as one of two returns that sounds send to, or as one sound's own. Pull the handles on
its compass to make one side ring longer, shape the decay at five pitches, or load a room from a WAV
impulse response (mono, stereo or first-order ambisonic).

Master, reached from the Console or the loudness reading, shows the level at each ear and how much the
two share, where the energy comes from, loudness and true peak, and the mix's tone beside the songs you
add as references. Loudness, Width, Lows and Air act on the whole mix, snapshots A to C hold whole mixes
(tap to keep or recall, hold to replace), and Room holds the reverb and the
mix's Give Way. Print makes a
binaural and a stereo file, 24-bit at 48 kHz, at matched loudness, with the full room even on a device
that mixes with the short filters. Decisions writes the changes and their reasons as JSON.

Notes is the notebook: every change with what was done, why, and how far it is to be trusted. "Check by
ear" plays a change both ways without saying which is which. A blind test does the same for other
listeners, at matched loudness, with identical pairs mixed in; the names stay hidden until all have
answered, then it shows counts with exact intervals and saves them as JSON or CSV.

Last Bus Stop, the final limiter, sits on the whole mix: push, a slow and a quick stage, a ceiling held
between samples, and Clear, Warm or Loud. It is opened from Master or the Console.

On a keyboard, space plays, R records, Z undoes, L loops and 1 to 6 change screen.

Give Way makes room for one sound, the lead: while the lead is heard, other sounds are turned down,
dipped where speech is understood and moved aside, each by its own knob, starting just before the
lead does. It goes on one sound, on a group, or on the whole mix. "Play the demo" on the first
screen opens a song of thirty-two sounds made in code, placed and moving, with this switched on, so
there is something to try without importing anything.

Third Mainland is one compressor over a group: a single detector hears its sounds together and one
gain turns each down where it stands, so the group keeps its balance and its places. Both are added
from the group's name on the Console.

Suya is saturation in three bands, with a heat for each, four curves and a second harmonic to add.
Palmwine is a passive valve equaliser, its circuit solved as a wave digital filter. Gangan shapes
the strike and the ring of drums. Owambe spreads a sound by pitch, each band either side of it. Keke adds three moving copies of
a sound, each from its own place beside it. Festac is a tape machine, its magnetisation
solved sample by sample. Go Slow is sixteen steps that play the song on, at half speed, winding
down, backwards or ahead of itself, in time with its tempo. Oriki corrects pitch towards the notes of
the song's key and draws the phrase as sung and as heard.

After one visit the app opens and works without a network, and Chrome can install it from its menu
("Add to Home screen" on Android). Songs are kept by the browser on the device.

## Android

The [Android app](https://teshlabs.github.io/spatial-lab/android.html) is the same screens over the
same engine, run natively through [Oboe](https://github.com/google/oboe) (Apache 2.0). It needs a
64-bit Arm phone with Android 10 or later, works with no network and asks for no permissions.

## Build and test

You need a C++17 compiler, CMake, Node 22 and Emscripten 7.0.5. Once:

    cd app && npm ci

Then this runs everything CI runs:

    tools/check.sh

The Android app is built from the web build, with the Android SDK (platform 36 and NDK
29.0.14206865), JDK 21 and Gradle 8.14: `npm run build` in `app`, then `gradle -p android
assembleDebug`. CI runs it in an emulator, where the demo is played and its native render compared
with the app's export.

## Layout

    engine/       sound engine and its tests
    app/          the interface
    android/      the Android app around the engine and the interface
    docs/         decisions taken and work left for later
    third_party/  head and room filters, the figure the listener is made from, and their licences
