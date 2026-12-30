# Decisions

Choices made while building, with the reason for each.

## Hosting: GitHub Pages
The build is static, so any host works. Pages is free for a public repository, needs no new account
or key, and deploys from the same workflow that runs the tests. The workflow pushes the built site
to the `gh-pages` branch.

## Toolchain: Emscripten 7.0.5, standalone WebAssembly
The engine is built as a plain `.wasm` file with no JavaScript glue, so the audio thread and the
export worker can load the same bytes and call the same C functions.

## A voice for every point
Each point in space (one for a mono sound, two for a stereo or wide one) has its own pair of 256-tap
head filters, the nearest of 2998 measured directions, with no blending while running. All voices
add into shared output spectra, so the mix needs four inverse FFTs however many there are, and a
change of direction cross-fades over one block. There are 256 voices, two for each of 128 stereo sounds. A point past that goes through
the sound field and stays there until it falls silent; the app says how many do.

In a speaker layout each virtual speaker is a fixed voice using the measured filter for its angle.
Placing speakers in the third-order field instead gave a pair at 30 and 90 degrees more level
difference between the ears than the measured pair has.

The head's level is set when it loads, so that a sound ahead is as loud as on the dry path
(K-weighted, equal energy per octave).

## Field filters from the same head
Reflections, echoes, reverb and overflow go through the field. The renderer's field filters start
about 96 samples later than the head filters and hold sound in those samples, so they cannot simply
be moved. Field filters are made from each head instead (`third_party/sadie/field_filters.py`), so
everything starts at the same sample and is one head. Above 2 kHz they match level and not phase,
and about -23 dB of their energy, mostly pre-ringing, falls before time zero and is dropped. Over
all directions they are within about 2 dB of the direct filters in each octave (median).

## The room tail starts 96 samples sooner
The first 96 samples of the renderer's room tail hold no sound (under -55 dB of its energy), so they
are dropped. That keeps the tail where it was against the direct sound.

## The earlier renderer is kept
The engine can still mix everything into the field with the renderer's filters and a 104-sample dry
delay, as before, so the two can be compared blind. Projects made before the head filters sound the
same apart from the filters.

## The room and the direct sound
The renderer's ambient filters are its direct filters at -0.2 dB plus a room tail (the difference
is below -59 dB before the room starts). The engine keeps only the tail from them. Near is the
direct sound alone. Room adds the tail to the direct sound at -0.2 dB, and distance turns the direct
sound down faster than the room.

## Short filters
They drop the room tail and stop computing it. Everything else is unchanged.

## Level of the field renderer
The earlier renderer's output is raised 0.5 dB, so that a sound in front is as loud as on the dry
path (K-weighted pink noise). The room tail keeps that 0.5 dB under the head filters, so the balance
between direct sound and room is what it was.

## Distance
Level is 1/distance with 1 m as unity and no gain above what 0.5 m gives. The room falls 3 dB per
doubling. Past 5 m a one-pole low-pass fades in. Two early reflections arrive from 100 degrees left
and right, 18 dB down, after 25 ms at 0.5 m shortening to 5 ms at 10 m. When the gap changes the
engine cross-fades between taps, so there is no pitch bend.

## Smoothing
Position is smoothed over 25 ms and every gain glides sample by sample across each 128-sample
block. A change of render mode cross-fades over about 8 ms.

## Headphone modes and width
Dry goes straight to the ears. Near, Room and Far go through the head with 0.4, all and 4 dB more
than all of the room (early reflections and tail). Far also filters the direct sound as if it were
twice as distant. Width works in all three: a stereo sound places its two sides apart, and a mono
sound is split into two copies with different all-pass filters, at half power each, fully from 10
degrees up.

## Safety limiter
The last stage, always on. Look-ahead of 2 ms, peaks between samples estimated at 8x with 128 taps,
aiming 0.2 dB under the ceiling. It adds 159 samples of delay; Last Bus Stop in front of it adds 543.

## Stored audio
Imports are converted once to 32-bit float at 48 kHz and read back in two-second pieces. The
converter is a windowed-sinc filter in the engine, flat to 20 kHz from 44.1 kHz. A stereo file
whose two channels are identical (within -80 dB) is stored as mono, because many programs export
mono sounds that way. Files with more than two channels are refused.

## A song is a set of clips
Each sound has its recordings and a list of clips that say which part of which plays when, with a
level and fades. The reader, export, matching and freezing put a sound's clips together into the
same two-second pieces as before, so the audio thread knows nothing of clips. Fades are a raised
cosine, so a fade out under a fade in keeps the sum level. Recordings are never changed.

## Groups and returns
A group gives its sounds one more gain, mute and solo; the sounds are never summed. Reverb is a
return with its own level, which is added to every sound's send. A group is made by choosing New
group for a sound, and goes when its last sound leaves. It stands on the console where its first
member would, its members behind it until opened.

## The console
It has no bar across the top: the strips need the height, and the transport sits among them. The
effect slots of a strip are one button, because four slots of the drawn size are each too small to
touch; it opens a sheet where each effect can be opened, switched, moved, replaced, copied or removed.
A strip draws four slots and counts the rest.

The fader law has unity three quarters of the way up and 12 dB above it in even steps; below, the
level is 40 log10 of the travel over 0.75, silent at the very bottom. The headphone fader stops at
unity.

A group's meter shows its loudest member, since nothing sums them. The room return's meter shows the
peak of the reverb's output. A return has mute but no solo: the engine cannot yet silence the direct
sound and keep the sends. Group and master slots arrive with the plugins that live there.

Headphone level, Dim (20 dB) and Mono are applied after the engine and its meters, on the way out of
the browser, so they are not part of the song and no export hears them.

## Lanes
A lane is a list of points for one control of a sound or group: level, position, width, room, or a
control of one of its effects. Playback and export read it in the same code at the start of every
128-sample block, and the engine glides as it does for any change. Points join in a straight line,
an eased curve or a step, and an angle goes the short way round. A recorded movement path still
decides position over a position lane.

Touch writes a control's lane while it is held and then returns to what the lane said, over 200 ms;
latch holds the last value until the song stops, seeks or goes round its loop. A written gesture is
thinned to the fewest straight joins that stay within 0.4% of the control's travel. The set value is
kept, so removing the lane brings it back. In read, moving a control that has a lane does nothing but
say so: the lane covers the whole song, so a change could not be heard. One undo takes back a whole
pass. A Stage drag writes angle, height and distance; the record button still writes a movement,
which wins over lanes.

## Motion
A movement is one shape with any number of sounds on it, spaced by the Apart angle. Playback, export
and the drawings work the positions out in the same code (`app/src/movement.ts`), once a block, so
they cannot disagree. While a sound is in a movement its recorded path and its position lanes are
kept but not used. A dry sound that joins one becomes Near, since a sound that travels has to be
placed.

No shape brings a sound closer than 0.5 m to the middle of the head: a point that would is lifted
over the top. A lap takes 1, 2, 4 or 8 bars. Until the song has a tempo it is timed at 100 BPM.

By loudness, a sound at its own usual level travels as it would by tempo, faster when louder, and
waits below -34 dB of peak. The levels come from the peaks already kept for drawing the clips, in
50 ms steps, and are worked out again when the clips change. With several sounds on the path they are
led by the loudest at each moment, so they keep their spacing.

By finger, the laps the finger has made are written against song time, and after the last of them the
sounds wait. Leading again from an earlier moment replaces only what that pass covers.

The audio thread does this without allocating, which `app/test/alloc.test.ts` checks with V8's heap
profiler. That is why positions are passed through a typed array and square roots are written out.

With 48 sounds on one path and the processor slowed four times in desktop Chromium, without a
graphics card, Motion held 60 frames a second and the Stage averaged 19 ms a frame.

## Songs saved earlier
They are converted when opened. Wide becomes Room with its width. A sound that was Near keeps no
room, which is what Near was, until a mode button is pressed for it. A frozen render is dropped and
can be made again.

## Where a new sound starts
Every sound starts straight ahead at 1 m in Near mode. Guessing a placement from the file name would
put the app's choices into the mixer's decisions. Only the role is guessed, and it can be changed.

## Playback
The audio thread asks for the current piece and the next two. If one is late, the whole song waits,
so sounds never drift apart. Play and pause fade over 10 ms, except from the very start, which is
left exactly as it will be exported.

## Timing on the audio thread
Chrome's audio thread has no clock finer than 1 ms. When the page is cross-origin isolated a
worker writes `performance.now()` (5 µs resolution) into shared memory and the audio thread reads
it. Static hosts cannot send the two headers this needs, so a service worker adds them; they take
effect from the second load. Without them only the average can be judged. The clock worker spins,
so it runs 2 seconds in every 8 to limit the heat it adds.

## When the engine check passes
No gap in the sound, average under half of the 2.67 ms a block has, and 999 blocks in 1000 under
half. The single worst block is shown but does not decide, because a phone interrupts any program
now and then. Gaps come from the browser's own count (`AudioContext.playbackStats`) where it has one.

## What the check plays
Thirty-two moving sounds, eight of them through EQ, cut, compressor and saturation, four with the
spatial delay and all with reverb, because that is closer to a session than bare sounds, with the
tail worker running as playback has it. On the development machine a short run averaged 23% of a
block with 999 in 1000 under 41%. The figures below are from the earlier sixteen-sound check, on a
shared four-core virtual machine, ten-minute runs in headless Chromium:

| Build | Average | 999 of 1000 within | Result |
|---|---|---|---|
| Before the effects | 18% of budget | 50% | passed, just |
| With the effects | 27% of budget | 65% | failed |

The two were run one after the other on an otherwise idle machine. Other runs with the effects read
66% and 141%, so single runs there scatter widely. These are not phone figures. A phone that fails
gets the short filters while mixing, which took about 40% less time when measured natively.

The check can also run 64 or 100 stereo stems with the same mix of effects, to see what a phone does
with a large song. In headless Chromium on the development machine 100 stems averaged about 70% of a
block, over the half the check asks for, so playing that many well needs the work spread over more
than one core. Only the 32-sound run changes which filters are used.

## After a failed check
The device switches to the short filters for mixing. The choice is stored on the device, can be
changed by hand, and never affects an export.

## The Stage views
Both put front away from you and left on the left, show 3, 6 or 10 m, and draw a sound at its real
distance whatever its height. In the room, a finger slides a sound level along the floor, so its
height in metres stays and its angle of elevation follows; on a plane close under the camera the
slide is taken lower down, where it can still be steered. From above, the angle of elevation stays
and the dot's size shows it. The Up slider sets height in both.

The camera is a pinhole, fitted once to the proportions of the design. A sound behind your back and
out of the picture waits at its edge.

A dry sound is not placed in the room. It is listed under the view and drawn, hollow, only while it
is the one selected, so that it can still be steered to one side.

## Levels and the heat layer
The audio thread keeps each sound's highest sample after its inserts and level and before placing, so
distance does not enter it, and reports it every 16 blocks. A ring is full at 0 dB, empty at -48 dB
and falls at 24 dB a second. The heat layer adds up those levels, each weakened by distance and
spread a little round its own direction: it says where the placed sounds put energy, not what
reaches the ears after the head and room.

The Stage redraws only when something in the picture has changed. With 48 sounds playing and the
processor slowed four times in desktop Chromium it held 60 frames a second.

## Recorded movement
Record is a switch, not a button to hold, so the screen still works with one hand. The finger's trail
is sampled every screen frame and reduced to points whose curve stays within 12 cm of every sample
(more only if a path would need over 256 points). Both the engine and the
drawing join them with the same Catmull-Rom curve in x, y and z. Dragging a sound that moves carries
its whole path. Times are those of the audio being heard, corrected for the device's output delay.

A movement bends round the head. Where the straight line between two recorded points would come
within 0.5 m of its middle, the sound goes round instead, its distance gliding from one to the other,
over the top if they are directly opposite. "Through me" on the Stage turns this off for one path, and
paths recorded before this keep their straight lines.

## Speaker layouts
5.1, 7.1 and 7.1.4 use the BS.2051 angles and pan each sound between virtual speakers (VBAP).
5.1 and 7.1 have no height, so a raised sound sits at ear level; 7.1.4 has nothing below ear level,
and a sound overhead is shared by the four height speakers. Dry sounds are not panned, so a layout
does not change them.

## Stereo against Space
Stereo plays the producer's own mix through the engine's dry path, so both sides have the same
delay and limiter. Without one it plays each sound at its fader level with nothing placed: mono in
the centre, stereo as recorded.

Loudness is matched by rendering both sides of the whole song with the engine in a background
worker and measuring them by BS.1770. Only the louder side is turned down. Solo is ignored, mute is
not. Pieces from across the song are rendered first, so a rough match is ready early.

Trims change when the switch is tapped, or to finish a match that was still running at the tap, so
levels do not move while mixing.

## Undo and snapshots
Undo keeps the last 100 changes of the open song; one gesture is one step. Adding sounds or a stereo
mix starts the history again, because it changes files. A snapshot holds placement, level, mode,
mute, solo, movement, groups, returns, lanes and layout, not names, roles or where clips sit.

## The decision file
A JSON array of records with the fields of the study plan's format. One record covers a run of
changes to one sound: `before` is where it stood when the run began, the rest is where it ended. The
run ends when another sound is changed, or at the first change after a reason or note was given.
Recalling a snapshot is a comparison, not a choice, so it is not logged; when the file is saved, any
sound that differs from its last record gets one more, so the file ends with what is heard. Sounds
never touched have no record. Undo removes records with the changes they describe.

`width` is 0 for a dry sound and `room` is the share of the mode's room, 1 unless the song is older
than the modes. `renderer` names the head, `heads-d1`, and with a speaker layout other than Free
ends in `-vbap-` and the layout. A sound turned off has `gain_db` -120.

## Export
The export worker drives the same engine as playback from the first frame, and a test runs the audio
thread's code against it: they agree to within 24-bit rounding. The limiter's look-ahead is cut from
the start, and each file runs half a second past the song so tails are not clipped off. Both files
use the loudness match, ignore solo and respect mute. There is no dither, so the same project gives
the same bytes every time; the rounding noise at 24 bits is far below hearing.

## Effects
A sound has at most one of each effect. Small effects keep their state with the sound; large ones,
like the delay line, come from a pool made with the engine (`core/pool.h`), and when a pool is empty
the app says so instead of adding the effect. Either way the audio thread never allocates. EQ, cut, compressor and saturation are inserts in any order, before the fader.
Delay and reverb are sends after it. There are eight delay lines, so eight sounds can echo at once.
One reverb serves the song and each sound has its own send.

Limiting is on the whole mix only, by Last Bus Stop and the guard behind it. A limiter per sound would
need look-ahead on that sound alone and pull it out of step with the rest.

## Contour's filters are fitted
Each band is designed by a short iterative fit to its analogue curve rather than by a closed form,
because no closed form met the 0.1 dB to 16 kHz aimed for (see `engine/effects/contour/notes.md`).
A design depends only on the band's numbers, so playback from any point and export arrive at the
same filter. A change takes 5 to 120 µs on the development machine, on the audio thread; a moving
band with a range of 24 dB is the dear case.

## Danfo's loop is solved, not delayed
A feedback compressor listens to its own output. Taking last sample's output would put a delay in
the loop, and a 20 µs attack is one sample long. So each sample solves for the reduction that the
output it produces would ask for. Only the distortion the gain element adds is oversampled: the
clean signal is left alone, so that a compressor at rest is bit for bit.

## Lagoon starts from a measured unit
Its cell's numbers were fitted to recordings of an LA-2A, and the finished plugin was compared
with them afterwards (`engine/effects/lagoon/notes.md`). The knob's taper is the one the
recordings show, not a straight line in dB. The slow release while levelling is 3 s where the
fit asked for 8 s, so that a release ends within a few seconds.
The detector listens to what comes in, not out: the fit was made that way and it matched to a
few tenths of a dB.

## Oversampling with all-pass half-bands
The saturator ran between two linear-phase filters, which was most of its cost. It now runs between
half-band filters made of two chains of first-order all-passes, and reads tanh and its
antiderivative from a table. Measured on the development machine with a 5 kHz tone driven by 12 dB:

| | Time per sample | Folded back below 20 kHz |
|---|---|---|
| Linear-phase, 2x | 101 ns | -84.1 dB |
| All-pass half-bands, 2x | 27 ns | -84.1 dB |

Six sections did not quite reach the old figure and eight did. The price is a phase that bends near
the top of the band, which is why the dry part of the mix is taken inside the oversampled loop.

Export uses four times the rate where playback uses twice, as before. A saturated sound in the file
therefore differs from playback in what folds back and in the top octave, where averaging for
anti-aliasing loses 0.5 dB at 10 kHz at 2x and 0.1 dB at 4x. Everything else agrees to within 24-bit
rounding.

## Late sounds are read early
Effects that take time (the saturator's filters, and later anything that looks ahead) used to be
made up for by delaying every other sound. Instead the engine says how late each sound will be, and
playback and export read that sound that much ahead. No other sound waits, meters and movement stay
on song time, and nothing is added to what is heard after pressing play. When an effect like this is
added while the song plays, its sound is first run over the few samples this skips.

Stereo keeps each sound's inserts and leaves out delay, reverb and the master push.

## The end of the room's tail runs on a second thread
The 8192-tap room filters were the largest single cost that does not grow with the song: about 5%
of a block on the development machine. When the page has shared memory, the audio thread now
convolves only the first 3072 taps and a worker does the rest in blocks of 1024, so each result is
wanted 43 ms after its input is complete. The two halves add up to the single convolution to within
-130 dB, so export, which does it all in one, matches playback. A piece that is late is faded out
before it is missed, faded back in and counted, and the count is shown. Without shared memory the
audio thread does everything, as before. The reverb network stays on the audio thread: it is
recursive, so it cannot be cut into late pieces, and it is cheap.

## The file's tail is worked out as playback's is
The end of the room's tail is computed in longer pieces than the rest, and two ways of cutting it
up differ in rounding by about one step of 24 bits at loud levels. Where the page has shared
memory, and so playback splits the tail, export splits it the same way, in step, so the two agree
to the rounding of the file.

## Freezing
Freeze renders a sound's inserts once, at export quality, into storage, and playback and export read
that instead. Delay and reverb stay live, because they depend on where the sound is. The render is
named by a hash of the audio and the settings, so freezing the same thing again finds it. A frozen
sound's inserts cannot be edited until it is unfrozen; if an undo or a kept mix changes them, the
sound plays live again by itself. Renders nothing refers to are deleted when the song is next opened.

## Harmattan keeps its sides apart
Each of its sixteen lines has one direction, four to a side, and a side passes very little to the
next, because lines spread all round and mixed with every neighbour level out the decays within a
few hundred milliseconds. There are two returns, made when a sound first sends to them, and one sound
may have its own: three in all, each costing about 2% of the audio budget natively. It stays on the
audio thread, being recursive, and export uses the same sixteen lines.

## Loaded rooms
A response is stored at unit energy and at 48 kHz, cut to 6 s, so that any room sits at the level of
the built ones. Four channels are read as AmbiX. The convolver's memory is taken when the engine
starts, which raised the engine's heap from 64 to 96 MB. While a room is loaded the controls that
only shape the built tail are faded out, and choosing a type takes the room out.

## Stepping down on a slower phone
Playback keeps the average time per block, which costs nothing. Only when that passes 22% of a
block does a worker start a fine clock, for one window, to time each block, because a spinning clock
costs battery, and not again for a minute if the window was fine. If more than one block in a thousand takes over 60% of its time, playback shortens
the head filters to 128 taps (what that drops is 40 dB below the filter over all directions, 20 dB in
the worst one), then the room tail, then offers to freeze the dearest sounds by name.
Without shared memory there is no fine clock and an average over 40% decides. It steps back up only
when playback stops, and export is never affected.

## Give Way
A level detector on one sound, the lead, drives others, so they only change while the lead is heard.
It took the place of "make space for speech", which could only do this to the whole mix at one
strength; songs saved with that have it as the mix's Give Way. A sound is under its own Give Way,
else its group's, else the mix's, never two at once, so that each number on a face is all that
happens. The lead is read from the song ahead of time, so the room is there by the first word.
Down, dip and angle follow a smoothstep over exactly Gives in and Comes back. A sound moves aside by
the angle set if it is at the lead, less the farther round it is, and not at all if opposite. It
applies in Space only, so Stereo stays the plain comparison.

## The whole-mix controls come after the loudness match
The two sides of Stereo | Space are matched as mixes, before Loudness, Width, Lows, Air and Last Bus
Stop, and both then go through them: matched afterwards, the louder side would be turned down and
Loudness would undo itself. A stereo mix of the producer's own gets the same push and limiter, so
the two stay level, but its tone and width are not touched.

The demo song and its speech-like voice are computed from sines and seeded noise, so the repository
holds no audio and nothing needs a licence.

## Working offline
The service worker keeps every file of the app, listed at build time with a version made from their
contents. A new version takes over only when every open page has closed, so a session in progress is
never left asking for files that are gone. The home screen offers the new version once it has been
fetched.

## One landscape layout, scaled
Every screen is drawn for 915 by 412, a phone held sideways, and scaled as a whole to the window, so
controls keep their places and proportions on any phone. Spare width or height goes to the panel that
can use it. A phone held upright is asked to turn. At 780 by 340 the scale is 0.83, so a 40 px
control is 33 px there.

## The look
Warm dark panels, wood down the rail and one amber accent. A flatter, cooler look was tried and set
aside: the warm one is preferred.

## The Stage picture
A dome over rings on the floor, fitted so that all of it is on screen at any size, which a room drawn
with walls and a fixed camera was not. It has the whole window, with the list and the controls laid
over it only while asked for. A finger turns the space like a globe, about whichever axis of the screen lies
across the drag, with no stop over the top or underneath, and two fingers twist it. Two taps put it
back. Where the camera looks down enough to judge distance, a dragged sound
slides level; seen from nearly level it moves across and up and down instead. It zooms up to eight
times about any point, and a sound within 1.5 degrees of straight ahead, behind or a side is held to it. Angle,
height and distance can also be typed.

## The solid things on the Stage
The speakers, the chair, the headphones and the listener are drawn with lights in WebGL, through the
same pinhole as the lines, with no library. The listener is MakeHuman's CC0 body posed sitting and
thinned to 7,000 triangles (61 KB) by `tools/make-listener.mjs`; the rest is built in code. They are
drawn only when the view or the setup changes and laid into the room's picture, so moving sounds
costs what it did before. Sounds stay flat discs shaded as spheres, so that their numbers read and a
finger finds them.

## Fonts
The fonts are served from the app, in three subsets, of which the vietnamese one holds the dotted
letters Yoruba uses, with their licence beside them.

## Loading stems
A name is the file's name without its extension, underscores or track number. The type is left for
the person to say, not guessed, and saying it sets the role written to the decision file. Colours go
round in turn and can be changed.

## A|B
An effect keeps the setting not in use beside the one that is. It takes no part in comparing kept
mixes or in naming a frozen render, since it is not heard.

## The timeline
It is one canvas that draws only what is on screen, from peaks: the highest sample in each 256, kept
beside each recording as one byte and made during import (or the first time they are needed, for
songs saved before). A recording is never read to draw it. Editing clips while the song plays swaps
the clip list under the audio thread without resetting the engine; the old pieces play until the new
ones arrive.

The transport hangs over the middle of the ruler, so the ruler is 34 px tall to leave room to touch
it.

## The loop
The loop is a stretch of the song, or all of it, saved with the song but outside Undo and snapshots,
since it is where the mixer is working and not part of the mix. The sound falls and rises over 2 ms
where the loop joins, so that the jump does not click. Export ignores it.

## Tempo from the drums
The rises in level of the sounds marked as drums are compared with themselves at each lag from 60 to
180 beats a minute, leaning towards 110 to settle half and double tempo, then refined over 4 and 16
beats. It is offered, never applied by itself. Without a tempo the grid and snap are in seconds.

## Interface: Svelte 5, TypeScript, Vite
Small download and little code between a touch and the screen.

## The ceiling is held on a finer meter than the one shown
Last Bus Stop and the guard behind it look for peaks at eight points per sample with a long
filter, and aim a few tenths of a dB under the ceiling asked for. The meter on screen is the
usual BS.1770 one, so it can read a little lower than the guard did. The ceiling runs from -6 to
-1 dBTP; a song saved with a lower one opens at -6.

## The limiter's delay does not follow Look ahead
It is always the delay of the longest look-ahead, so turning the knob never moves the song. Last
Bus Stop has no Freeze: it sits on the finished mix, and there is nothing after it to save.

## The Master screen's readings
"Both ears share" is how alike the two ears' signals are at the same instant, over the last
400 ms: a sound straight ahead reads near 100%, one to a side less. The energy map is drawn from
each sound's level and direction after its distance; the room is left out, as it comes from all
round. A reference song is kept only as its average level in each third of an octave, and the
screen only suggests what Lows and Air would need to move; nothing changes until Match is tapped.

## "Streaming" is a preset, not a loudness promise
How loud a push comes out depends on the song, so no preset names a figure. The screen shows the
loudness as it is.

## What moves a standing
A change starts as a hunch. The mixer may set any standing by hand. A check by ear is four rounds of
the change against what was there before: choosing the change every time makes it Repeated, never
choosing it makes it Rejected, and anything else leaves it (one time in sixteen, guessing alone would
do either). Listeners make it Supported or Rejected only when the exact 95% interval of their
preference lies wholly on one side of one half; with twelve listeners that takes ten who agree. Each
entry records whether a hand or a test set it.

## How a blind test is run
A listener hears one pair of the two versions and one pair of a version against itself. Every four
listeners in a row meet each version as X and each pair first, equally often, in an order drawn for
the test. The interval is for the share who picked the second version among those who picked one; "no
difference" is counted beside it. The two versions are ten seconds rendered off line, with the louder
turned down to the quieter, so neither is clipped. Answers are not undone by Undo.

## Èkó is the spatial delay, grown
It keeps the old delay's five numbers, with Level replaced by Blend, so a song saved with the old
one sounds the same: five echoes, cross-faded when the time changes. The face has a Feedback knob
besides the sixteen-echo Repeats, because Repeats alone does not say how fast echoes die, and a
Glide or Jump switch for changes of time. A note value needs a tempo; the Time knob rests while
one is chosen, and a preset keeps it.

## Third Mainland belongs to a group
It is set on a group and on nothing else: with one sound it would be an ordinary compressor, which
Rack has. It is applied after the inserts and before Give Way and placing, on both sides of
Stereo | Space, and freezing a member leaves it live, since it depends on the others. The slider
from "Move as one" to "Each its own" mixes the two gains in dB.

## Suya mixes each band with itself
Blend mixes each band's curve with that band unshaped, not the whole output with the input: the
crossover turns the phase, and mixing across it would hollow out the sound round the splits. New
ones start with 6 dB of heat in each band, so that adding it is heard.

## Palmwine's circuit runs as a matrix
The wave digital filter tree is linear, so when its parts change it is reduced to the matrix that
takes its five stores and one input to the next five and one output. The result is the same as
walking the tree and the cost about a quarter.

The published work gives the circuit but not its switched capacitors. Where a schematic's values
did not reproduce the measured hardware curves, they were fitted to those curves.

## Gangan's Clip is a percentage
The picture shows it in dB and the specification gives 0 to 100%. It is a percentage: the ceiling
it stands for comes down from far above full scale, so a figure in dB would read oddly at the low
end.

## Owambe's blur keeps the mono fold whole
Making the two sides of a band unlike with separate all-passes broke the phase match of the splits,
and at no width the parts no longer added back flat, by up to 3 dB. Instead one all-passed copy is
added to one side and taken from the other: the two sum to the band untouched, at any blur.

## Owambe's "safe" is measured through the head
The lamp compares what the two ears add to with the sound spread and left in one place, so it
includes what placing the parts to the sides does in mono, not only what the blur does.

## Centre below moves the splits above it
So that Sub and Low keep something to spread however high Centre below is set.


## Keke is not frozen

Freeze renders what a sound's inserts make of it. Keke's work is standing three voices round a
sound, which a rendered file of the sound cannot hold, and the voices are most of what it costs.
It has no Freeze, as Owambe has none.

## Rotary's two speeds are on one button

Rotary pressed again changes the rotor between slow and fast, and says which it is. A rotary
speaker has that one switch, and the face has no room for another.

## Festac solves its tape at four times the rate

The paper it follows runs sixteen times the rate, which a phone cannot afford for more than a
sound or two. At four times, with the bias at a quarter of that rate, two Runge-Kutta steps stay
stable over every setting and the distortion rises with level as it should. The treble the
solution loses is undone by an equaliser, as a machine's recording amplifier does.

## A tap on a named setting steps through them

A knob whose values are names, such as Bias, has no number to type. A tap on its value moves to
the next name instead of opening the number pad.

## Go Slow reads by song time and reads ahead for its skips

Where each step reads is worked out from the song time alone, so a moment sounds the same however
it is reached, and the drawn curve is what is played. A Skip needs sound from ahead of the song, so
the sound is fed that much early, as for effects that make it late. The pattern starts at the start
of the song, and runs at 120 BPM in a song with no tempo.

## Gate is the share of each step that sounds

At 100% every step sounds whole. Lower, each one is cut off early, which gives the stutter.

## Four sounds can have Go Slow

Each keeps eleven seconds of itself, 4 MB, so that a pattern which lags still has what it reads.
The engine's memory went from 96 to 128 MB to hold that.

## Oriki finds the pitch in the engine, reading ahead

The sound is fed 53 ms early, as for other effects that make it late, so playback, export and
freeze need nothing worked out beforehand. The roll runs the same code over the whole phrase. It
draws the knobs as they are set and does not follow their automation.

## Oriki's key is the song's

Choosing a key on its face changes it for the song. A note switched off belongs to that sound.

## Breath sets the level of what has no pitch

At 100% breaths and consonants go through untouched; at nothing they are 24 dB down. The design's
30% is kept for its first preset, which lowers them by about 17 dB.

## Eight sounds can have Oriki

Each unit takes its turn at finding the pitch, so that they do not all do it in the same block.

## The rack is the sixteen, and what each target takes

A sound takes any of them but Third Mainland. A group is a fader over sounds that are never summed,
so it takes the two that work that way, Third Mainland and Give Way. A space return takes
Harmattan. Last Bus Stop belongs to the whole mix, and its tile opens it on Master. A tile that
cannot do anything for the target says why.

## The older effects stay

EQ, low and high cut, compressor and saturation have no tile. They are listed apart in a sound's
effects sheet, since old songs use them and they cost little. The room reverb send is there too.

## The rack keeps the transport

The design shows the rack without the transport bar. It is kept, so that a plugin can be switched
and heard from here; the tiles are a little shorter for it.

## The clip editor works on a phrase, and never on a recording

It opens on the stretch of the song one clip covers. Trim, fades, level, takes and cuts only change
clips. Reverse, pitch, stretch and throat make a new recording of the whole take, stored beside it,
so that the clips can still be trimmed afterwards; those no clip uses are removed when the song is
next opened. A sound marked as a voice is shaped period by period, anything else by phase vocoder.

## Takes share a timeline

A second take is loaded as a file and taken to run side by side with the first: the same moment of
each belongs to the same moment of the song. A part played from another take crosses over in 5 ms.

## Cables add, after the lanes

A control's value is what it is set to, or what its lane says, with every cable to it added and the
result kept inside its ends. A cable at full reaches half of a knob's travel each way, 12 dB of
level, the whole way round, or four times nearer or farther. Sources are worked out from the time in
the song, so an export repeats what was heard. Tilt cannot be, and is taken as level there.

## No cable can feed itself

The follower reads a sound's recording, before its plugins and its fader, and no source reads
anything a cable can change. So there is no loop to forbid and no block of delay to hide. It follows
peaks, rising at once and falling with a 0.2 s time constant, scaled to the sound's own loudest.

## Moves and frozen sounds

A cable is left out where a lane would be: to the place of a sound in a movement, to the inserts of
a frozen sound, and to anything but level and inserts in stereo. Freezing renders the cables to the
inserts in, and changing one marks the render as old.

## The head and the correction belong to the listener

The head chosen on Ears is kept on the device and used by playing, matching and export alike, so
the file is what was heard. Another head gives another file from the same song. Headphone
correction and "Hear it in" come after the engine and its meters, in Web Audio's own nodes, where an
export cannot reach them.

## The head check

Each head plays a burst from each of eight directions round the level, 32 in all and mixed, so the
listener does not know which head is playing. A head is scored by the mean angle between where a
sound was and where it was said to be; exact answers and front-back mistakes are shown beside it.
Eight turns a head is little to go on, so it suggests and does not choose.

## Places are matched on the song itself

A gain worked out beforehand on noise missed by up to 5 dB on a bass-heavy signal. Instead the
K-weighted level going into a place and coming out of it are compared as the song plays, and the
gain follows. It stops short where the loudest sample would clip.

## Places are imitations

They are a few filters and a room made from decaying noise, with a little of each side crossing to
the other where there would be two loudspeakers. None is a measurement of a real car or hall.

## Loudspeaker files leave out what was made for headphones

The 7.1.4 and ADM files carry each sound panned to speakers, with its reflections, echoes and the
spaces, decoded from the sound field. The room of the Near, Room and Far settings is a pair of
filters for two ears and has nothing to say to a speaker, and the listener has a room. The two ears'
master stage and limiter are not in them either. They are at the loudness the two-ear mix is matched
to, turned down as a whole if a peak would pass -1 dBFS.

## 7.1.4 channels follow the WAV mask

ITU-R BS.2051 counts the side speakers before the back ones, and a WAV file with a channel mask has
to hold them the other way about. The plain 7.1.4 file follows the mask, so that players put every
channel in the right place. The ADM file names its channels and has the sides first. The
low-frequency channel is silent.

## The ADM file follows the Dolby Atmos master profile

Distributors' tools read ADM as Dolby shapes it: one 7.1.2 bed, at most 118 objects of one channel
each, cartesian positions converted as BS.2127 section 10 converts them, 48 kHz and 24 bits. A
stereo sound is two objects. A moving object's place is written twenty times a second. Dry sounds,
the widened copies of a mono sound and everything sent to a space are in the bed.
A song with more sounds than that mixes the rest into the bed: moving ones are kept as objects first,
then in the song's order.

The binaural and stereo files are rendered at once, each by its own worker, and so are the two
loudness measurements before them, which is what a phone's spare cores are for.

Dolby's profile document is not public without an account. The names and identifiers were taken from
an open-source writer of the profile, tsln-lab/libear-max, and the file is read without complaint by
the EBU's ADM Renderer (which only remarks that the bed's LFE is named the profile's way). The
profile's own `dbmd` chunk is not published and is not written. No Dolby tool and no distributor has
been given the file, so send one to the distributor before relying on it.

## Stems are taken before the fader

A stem is a sound with its inserts, from the start of the song, neither turned nor placed. One that
would pass full scale is turned down, and its name says by how much.

## The demo song is made in code and kept once

"Sunrise on Third Mainland": thirty-two mono loops of four bars at 100 BPM in A minor, synthesised
when the demo is first opened and stored like any loaded audio. No sample is shipped, so it works
offline and costs nothing to download. Opening the demo again opens the one already there, with
whatever has been done to it; deleting it makes a fresh one. Owambe is left off: measured on the
build machine it cost more than any other plugin in the song. With it gone, and one Èkó and one
Palmwine, a block of the song takes about 1.14 ms of its 2.67 ms in the engine there. The phone has
not been measured.

## The Android app runs the engine natively and keeps the web screens

Android's WebView has not supported the shared memory the browser's threads use, so the app does
not play through Web Audio. The page turns its settings into engine calls with the same code the
browser uses (`app/src/audio/engine.ts`), writes them down as records and hands them to
`engine/native/host.cpp`, which does what the audio thread and the reader do in the browser.
Automation, movements and patch cables are worked out on the page for the whole song and sent as
timed calls, so they land where they do in the browser. A cable driven by tilting the phone holds
the value it had when the song was last changed. Export, freeze and import still run the
WebAssembly engine inside the WebView. A test on Linux plays the demo through the native host and
the web engine and compares them.

## The APK is signed with a test key

The workflow has no right to create repository secrets, so CI signs with a debug key that it
makes once and keeps in the Actions cache. If that cache is dropped, the next build has a new key
and will not install over the old app. It is published on the live site, not as a GitHub release.

## Environments are geometry and decay times
A space is a rectangular room round the listener: six distances and the decay time in three bands.
First and second reflections come from the image-source method, so they move as a sound does, and
are heard from fourteen fixed directions through the head, which costs the same however many sounds
there are. The tail is a sixteen-line feedback delay network set to the decay times, at the level a
diffuse field has against the direct sound. It costs less than the measured room it replaces and
differs from space to space. The decay times are typical of each kind of space, from the books
cited in `app/src/environments.ts`, not measurements of one hall. Songs saved earlier keep the
measured room, which is still on the list.

## Speaker setups
The setups are stereo, quad, 5.1 to 9.1.6, Auro-3D 9.1 and 11.1, and 22.2. Positions are those of
ITU-R BS.2051 where it has the layout, and otherwise those Dolby and Auro publish for home rooms;
they are listed in `engine/space/layout.h`. A sound is panned between the two speakers beside it in
each layer and at constant power between layers, so it is exact on a speaker and mirrors left to
right. A file for speakers is rendered straight to the song's setup, which is better than folding a
larger mix down afterwards. Where a WAV channel mask cannot name the order (9.1.x, 22.2) the mask
is left empty and the order is that of `app/src/setups.ts`. The ADM file's bed is 7.1.2.
Ambisonics is a way of saving the sound field, not a set of speakers, and belongs with the exports.

## Files that can be imported
WAV is read a slice at a time. FLAC, MP3 and AAC are decoded by the browser, at 48 kHz. Browsers
do not decode Apple Lossless, so `app/src/import/alac.ts` does, after Apple's reference decoder
(Apache 2.0), and is tested sample for sample against files ffmpeg encodes. The file picked is
only read.

## The Android app updates itself
Each push to main publishes the APK with `app.json`, its build number and checksum. The app looks
when it comes to the front, downloads a newer one, checks the checksum and that it is signed with
its own key, and offers it on the home screen. Android asks once; after that the app is its own
installer and replaces itself when put away and silent. The whole APK is replaced, so the native
engine updates with the screens. This takes the internet permission, which the first design left
out; the app still works without a connection, and the page inside it is never given the network.
How the signing key is kept is in `docs/android-signing.md`.

## Sounds are shared between cores in the Android app
Most of a block's time goes on work done sound by sound: its inserts, then placing it. The native
host lends the engine up to three threads, and each lane adds into its own buses, which are summed
when all have finished (`engine/core/lanes.h`). Echo lines share their memory, and a sound that steps
aside reads where its lead has got to, so those stay on the audio thread. The audio thread takes a
lane itself and then any a helper has not claimed, so a helper the system has not woken delays
nothing. With 100 stereo sounds and inserts on the development machine, four threads took 58% of a
block where one took 121%. Phones have not been measured. The browser build has no threads to lend,
and exports stay on one, so that a file of objects is the same bytes every time.

## Session files
A song is saved to one `.spatiallab` file: a ZIP, entries stored as they are, of `project.json` and
every recording, each with its checksum. Opening one adds it beside the songs already there, never
over one. It is the way to back a song up and to move it between the browser and the Android app,
which keep separate storage. Other DAWs cannot read it; they take the stems and the ADM file.

## Speaker sends and the low channel
With a speaker setup chosen, a sound can be sent to named speakers at a level each, in place of where
it stands. The levels are gains as set, not shared out to keep power: two speakers at 100% are 3 dB
louder than one, as on a desk's sends. A stereo sound keeps its sides. In an ADM file a sent sound is
mixed into the bed, since an object has a place and not a list of speakers. The subwoofer send is
low-passed at 120 Hz (fourth order) into the LFE channel. On headphones it is heard 10 dB up, as a
room plays that channel (ITU-R BS.775). A stereo fold-down leaves the low channel out.

## The transport
Back to the start, play or pause, and record are three plain buttons in one pill, the same on every
screen. It replaced the mark drawn as a transport, which read as decoration.

## The delivery check
Every render reports its integrated loudness (BS.1770) and true peak. An ADM file is also held to
-18 LUFS and -1 dBTP, the limits published for immersive music delivery, and turned down to them if
it is over. It is never turned up. The figures come from a 5.1 version made by this engine, since
the limits are stated for a 5.1 re-render; Dolby's renderer may fold the objects a little
differently. The stereo, binaural and speaker files have no limit of their own to hold them to.

## FLAC and MP3
Both are made from the finished WAV, so they hold the same mix and need no second render. FLAC is
written by the app's own encoder and is tested to decode to the very samples. MP3 uses lamejs, an
unchanged LGPL port of LAME kept in its own file, since writing a good MP3 encoder is a project of
its own. The speaker, ADM and stem renders stay WAV: they are for further work, and FLAC stops at
eight channels.

## Ambisonics
Third order, AmbiX (ACN order, SN3D weights), since that is what 360 video tools and game engines
take. Sounds are encoded from their own positions, the room and unplaced sounds from the directions
of a 7.1.2 bed. Rendered from the same feed as the ADM file, so the two hold the same mix.

## Session files
The extension is .spatiallab: a ZIP of project.json and the recordings. Recordings were stored as
the 32-bit floats they are worked on in, 23 MB a minute in stereo. They are now FLAC at 24 bits,
exact for 16 and 24-bit stems; finer material is rounded to 24 bits, and a recording past full
scale stays as floats. Older session files still open.

## When playback gives something up
Output is buffered several blocks deep (at least 1024 frames on Android), so the earlier rule, the
slowest block in a thousand over 60% of its time, fired with nothing to hear. It now takes a mean
over 70% of the time, or a slowest block in a thousand at one and a half times it. Not yet tried on
the phone it was reported from.

## Stereo is the mix as it arrived
Stems come in already mixed, so the Stereo side plays them as they are, a mono file at its own level
in both channels, and it is never turned down to meet the Space side. Space is raised or lowered to
match it, by up to 12 dB; the limiter holds the ceiling. The ADM file still keeps to -18 LUFS.

## When an update may go in
Installing closes the app, so it never happens while a song plays, a file is being picked, or the
page reports work in hand: loading, saving, rendering, freezing, recording a movement or a listener
part way through a blind test. A download made while the app is away and idle goes in at once if
Android allows it unasked; otherwise the person taps Install, and if something is under way it
waits for that to finish. A failed or refused install is shown with its reason and is not retried
by itself, so a refusal does not turn into a question asked at every start.

The download is kept under its checksum's name and resumed with a byte range. It starts by itself
only on an unmetered network; on mobile data the app says the size and waits to be told. The check
for a newer version, a few hundred bytes, is made on either.

## Testing an update from the published app
Version 227 is the build that was on phones when this work began. Its APK is kept on the site as
`spatial-lab-227.apk`, fetched by `tools/fetch-227.sh` and pinned by checksum. On every pull request
the emulator installs it, imports a song, installs the new build over it, and requires the song to
open with the same settings and to render the same within -90 dB. It runs only where CI has the
signing key, which is restored from the cache and never leaves the runner.

## The phone check
It runs inside the app and calls the same functions the screens do, so what it times is what a
person waits for; a separate benchmark path would drift from the app. It makes its own song (half
mono and half stereo 24-bit stems, 24 of 30 s, or 8 of 10 s when the automated test asks), so two
runs on two builds load the same bytes. Renders are timed with the loudness still unmeasured, as a
first render is. The song is deleted afterwards. Memory is that of the app's own process and the
phone's free memory: Android gives no way to read the page's process from inside it. When a new
loading or rendering path replaces an old one, the old one stays callable from here only, and both
are timed in the same run.

## How much of a song the Android app holds in memory
The host held three two-second pieces of every sound as 32-bit floats: 295 MB for 128 stereo
sounds. It now holds four quarter-second pieces, 49 MB, which is a second of sound in hand. A
second is far more than the reader takes to fetch the next piece from the phone's storage, and the
samples are the same: a piece is composed the same way whatever its length. The browser's version
keeps two-second pieces. `engine/tests/test_host.cpp` holds the figure under 60 MB.

## Decoding several files at once in the browser
Compressed files were decoded one after another before any was converted, to keep only one decoded
file in hand. Each converting worker now takes a file, decodes it and converts it before taking the
next, so as many are in hand as there are workers, four at most. Eight three-minute MP3 files on a
four-core cloud machine: 15.1 s before, 9.6 s after (`app/e2e/bench-import.mjs`). A phone has not
been timed. The mono test already stopped at the first sample that differs, so a stereo file cost
it next to nothing and it was left alone.

## Importing on Android
The app imports the picked files itself (`Imports.java`, `engine/native/importer.h`), four at once,
with one reading and one copy of each, where the page converted each file to 32-bit float and then
copied it to the engine as base64. The page matches a file to what the chooser answered by name and
size, which is all a page is told of it.
- A 16-bit file at 48 kHz is kept as 16 bits and a 24-bit one as 24, byte for byte. A file at
  another rate is converted once, by the same converter as before, and kept in 24 bits: at most
  half a 24-bit step from the converter's own output. Float files stay float.
- The mono test is made on that one reading. What was written as mono is written again as two
  channels if they part later on.
- Android's decoders take MP3 and AAC. Apple Lossless has none on Android, so the page converts it
  as before.
- FLAC is decoded by dr_flac (`third_party/dr_flac`, public domain). Android's own reading of a
  24-bit FLAC hands back 16 bits of it, which an emulator test caught.
- What a lossy format decodes to can differ between Android's decoder and the browser's.
- The song keeps a small note of each such recording; the page reads it through the app, as floats,
  so rendering, waveforms and session files work unchanged. Songs made earlier are not touched.
  A song with these recordings opens only in the app, or anywhere as a session file.

## Rendering natively on Android
The binaural and stereo renders are made by the app's own engine (`engine/native/render.h`): the
page writes the song down as the records playback sends, and each side is rendered by a host and
engine of its own, on its own thread, at the same quality as before. The engine's C interface keeps
its state per thread so that these can run beside the one playing. A test renders the demo both
ways: the files are at most 3 steps of 24 bits apart (-126 dB below the mix) and two native renders
are identical. The difference is float arithmetic compiled two ways. The web layer's renderer stays
for browsers, and for the phone check to time beside the new one.

Loudness is still measured before rendering when the background match has not finished, now by the
engine too. It cannot be folded into the render: the match sets the level going into the master
limiter, so where the limiter works, applying it afterwards would not give the same file.

The files for speakers and the ADM file are made the same way, in the two passes
`export/surround.ts` makes: the first finds the peak and which objects are heard and where, the
page settles the gain and writes the ADM from that, and the second writes the file, with the 5.1
measurement run beside the first. A test holds both to the web layer's files: at most 1 step of 24
bits apart. Ambisonics, IAMF and stems are still made by the web layer.

## Renders with the screen off
A render starts a foreground service (`RenderService`) that holds a wake lock, keeps the page's
process important and shows a notification with the progress and Cancel. The render is still made
by the page or, for the two-channel renders, by the engine: the service keeps Android from stopping it. Android 14 and older run it as data
sync work, 15 and later as media processing. The notification needs leave from Android 13, asked
at the first render; refused, the render still carries on. An emulator test leaves the app, turns
the screen off and waits for the file.

## Mixing ahead of the headphones
In the Android app a thread of its own mixes into a queue (`engine/native/ahead.h`) and the audio
callback only copies from it: about 200 ms in hand, 40 ms from when a setting changes until half a
second after the last change. The queue shortens by being played out, so there is nothing to click.
A play, pause or seek drops what was queued with a short fade, and a pause takes the song back to
where it had been heard to. The playhead is the song's place at the sample being handed over, and
the meters are held back to match. From Android 13 the thread's deadline is given to the system
through the performance hint interface; no core is pinned. A test drives the queue with blocks of
120 ms and 400 ms and checks that nothing is lost and that the callback allocates nothing.

## Saving to Downloads
The fault: `Bridge.save()` kept one output for every save, so a second press while a render was
still saving itself sent both files' pieces to one stream. Reproduced with the old logic and two
20 MB saves a moment apart: the first stopped short and was never closed, the second held pieces
of both.

Each save now has its own handle (`Saver`), and the page queues them (`save/queue.ts`) so only one
is read and written at a time, which is also all the memory a phone needs for it. A press for a
file with the same name and length as one already queued is ignored. A file is hidden
(`IS_PENDING`) until its length has been checked, and deleted on any failure; one left by a killed
app is removed at the next start. A taken name gets `(2)`, `(3)` and so on. Before writing, the
free space is asked for, with 16 MB to spare. In a browser the file is handed to the browser's own
download, which shows its own progress, so the app adds nothing there.

## Standard mode

The speakers can take a sound by its place in a room box, as ITU-R BS.2127's Cartesian panner
does, which is how Atmos tools place. The panner is ported to C++ (`engine/space/allocentric.h`,
licence in `third_party/ear`). `tools/check_panner.py` compares it with the EBU ADM Renderer on
58,090 places, sizes, snaps and zones over ten layouts; no difference shows at 0.00001 dB, and a
smaller set runs with the engine's tests.

A place is still stored as direction and distance, with the walls a metre from the listener. BS.2127
section 10 converts between the two exactly, so movements, automation and snapshots work in both
modes without a second set of positions, and the ADM file is written from the same conversion the
speakers use. In the box nothing gets quieter with distance. Switching a song between the modes
moves that level into or out of each fader; a movement that changes distance loses its level change
in Standard mode.

New songs are Standard once they have a speaker setup. Songs made earlier stay Free until switched.

The wide speakers of 9.1 are not in the renderer's table of places; they are put where it puts
BS.2051's 60 degree speakers in 22.2. A size is costly to work out, so it is kept while the sound
stays put and worked out again when it has moved by more than 0.004 of the room.

## One signal colour

The app's amber was choosable, blue among the choices. The screens specification gives amber its
own meanings (selected or on, the main action, live speaker light) and allows blue only as the
colour of bass sounds, so the choice is gone.

## The second room model

Songs made before it keep the first one, so they sound as they did. A new song has the second.

- The tail is noise decaying in each octave, made when the room is chosen, and played by
  partitioned convolution. It is shaped by the head in use so that the two ears are as alike in it,
  at each frequency, as they are in a diffuse field. The first model's delay network was far more
  alike at 500 Hz and 1 kHz, which pulled the tail into the middle of the head.
- Its level follows Barron's revised theory, so clarity at a distance is that of a real hall.
- Reflections go to 26 directions, lose treble by the finish of each surface and by the air
  (ISO 9613-1), and give up a fifth of their energy to scattering.
- The concert hall is Jack Lyons Hall and the cathedral York Minster, both measured (OpenAIR,
  CC BY 4.0; third_party/openair). The church is modelled: no licence could be read for the
  measured church that was wanted, so none of it is used.
- The car is its cabin's low notes and the glass and seats round it, with no tail.
- Since four real cars were measured, a new song's car goes on returning dense reflections for about
  a twentieth of a second, so that it decays as they do (third_party/cavemove): the median octave
  times of their responses with windows closed, by the engine's own measure, are 0.24, 0.14, 0.09,
  0.07, 0.06 and 0.05 s from 125 Hz to 4 kHz. The app is within 15 per cent of them except at
  250 Hz, where it rings on (0.21 s), short of the brief's 10 per cent. A song made earlier keeps
  its car until "Use the measured car" is pressed. The recordings are from a mouth simulator at the
  seats to microphones in the cabin, not to a listener's ears, so level and clarity are not taken
  from them.

## The delivery file

Spatial Lab writes a `dbmd` chunk in its ADM files: Off, Near, Mid or Far for each channel (Mid unless chosen), the frame rate, the downmix and hand-set trims. EBU Tech 3285 Supplement 6 defines the chunk and its checksums but leaves the two segments that carry this reserved, so their layout is taken from the MIT project MacinFormat ADM Core. The originator written is Spatial Lab. Dolby's renderer and distributors have not been tried with these files.

Peaks in an ADM file are held by one limiter for the bed and every object, so the picture does not shift. Both passes before the writing one have heard the whole song, so the gain is worked out ahead. The whole file is turned down only for loudness, and nothing is ever turned up. Speaker and ambisonic files are still turned down as a whole.

The LFE is what the sounds send to it, through a fourth-order low-pass at 120 Hz.

The comparison pack is made by `tools/comparison-pack.ts`: eight dry generated sounds, their positions, the ADM file and the 7.1.4 file. It is a script and not a button, since it is for testing the app and not for making songs. The EBU's `ear` renderer (2.1.0) given the pack's ADM file came within 0.55 dB of the 7.1.4 file on every channel, 0.31 dB of which is the ADM file being turned down to -18 LUFS. `ear` warns that the bed's low channel carries the Atmos profile's speaker label and no frequency element, and pans it as a full-range channel; the profile's shape is kept, and this is one thing to hear in Dolby's renderer.

## Mixing tools

- A tempo change sits at the start of a bar. The grid, bar numbers, snapping and the length of a
  move follow it. Effects set in note values and recorded movements keep to the starting tempo:
  following a change would move sound that songs already made depend on.
- A glide moves places, levels and widths. Effect settings change on arrival, since a switch or a
  choice has no half way.
- Templates stay on the phone or computer, with the app's settings. They carry no audio, lanes or
  movements.

## Sound in space

- Facing is measured from the line to the listener, not from the room's front, so a sound that
  moves keeps facing as it did. Behind itself a directional sound is 12 dB down with little treble;
  the room gets the root of the mean power over the whole sphere.
- Close to the head, the correction is the rigid sphere of Duda and Martens (1998), for an 87.5 mm
  radius, taken against the same direction at 1 m and fitted as a shelf for each ear. What the ears
  share goes into the sound's own voice and their difference into a second, so nothing clicks as a
  sound crosses a metre. It costs one more voice for each sound that close. The engine's test holds
  the change between the ears within 1 dB of the sphere from 200 Hz to 9 kHz.
- Songs made before this keep their sound: near-head handling is off in them until switched on.
- Doppler and muffling are per sound and off. Doppler is the true delay, so it also makes a far
  sound late by up to 29 ms; 32 sounds can have it at once.

## Listening to other setups

- A format heard on the Listen screen changes only what is played: renders take the song's own
  setup, and measure their own loudness while another is being heard.
- The stereo fold warning is worked out from the speaker gains by ITU-R BS.775, the heights taken
  down 3 dB as the surrounds are. It is about placement; it does not look for a stereo file whose
  two sides cancel each other.

## Head tracking

- Android has a head tracker sensor type, but since Android 13 only the system's own audio
  processes may read it (the access check is in AOSP's SensorService), so an app cannot use
  earphones' trackers that way. The system applies it to its own spatialiser, which takes
  multichannel audio, not a binaural mix made by an app. So tracking here is from OSC trackers.
- A voice with its own head filter turns in all three axes. The quiet sounds and reflections
  that share a field turn with the yaw alone.

## Loudspeaker output

- The speakers are fed by the mix an export for speakers is made from, so what is heard in a room
  is what the file holds, before any loudness lift.
- The trims belong to the room, not the song: they are kept on the phone by setup.
- It has been tested on the engine's output only. No multichannel interface has been connected.

## Effects, dither and the bed

- Dither is triangular, of one step, made from each sample's place in the file rather than from a
  random source, so renders stay repeatable. Old songs have it off, so that they render as before.
- The bed is linked by giving every sound in it the same EQ, which for a filter is EQ on their sum,
  and one compressor detector. It is not a separate bus: each sound keeps its own place. The bed's
  compressor takes the place of a group's on a sound in both, as a sound has one detector to follow.
- Tape's bias stays at 48 kHz although twice a tone above 12 kHz beats with it (-22 dB against a
  -12 dBFS tone at 15 kHz). Raising it means running the tape at twice the rate, which would cost
  twice the work and change how songs made earlier sound.

## Mix files

- A mix in one file becomes ordinary sounds, so that everything that works on a sound works on it.
- Ambisonics is decoded to the twenty corners of a dodecahedron with the smallest gains that encode
  back to the file exactly, up to third order.
- The low channel of an imported mix, or of an ADM master, is a sound that goes to the LFE of
  speaker files and nowhere else. Before this, a reopened master's LFE went to the front speakers.

## Film

- Dialogue loudness is measured on the voices alone rather than by detecting speech in the whole
  mix: the song already knows which sounds are voices, and BS.1770's gate leaves out the pauses.
- The film is copied into the song's own storage, so that it opens with the song.

## Controllers

- What a control moves is kept on the phone, not in the song, since it belongs to the hardware.
- Android's own MIDI service is used; the web view has no Web MIDI. No permission is needed for it.

## Recording

- The take is moved earlier by the input and output latency the system reports. Systems report it
  roughly or not at all, so an overdub may need a nudge; this has not been measured on a phone.

## IAMF objects

- AOMedia's tools decode IAMF 2.0 objects (iamf-tools 4.2.0, December 2026; libiamf 2.0), so the
  render offers it beside the channel-based file, which older players need.
- Advanced-2 profile: a 7.1.4 channel bed, with the two top sides shared between the front and back
  heights, and up to sixteen sounds as objects. Sounds past sixteen go into the bed, moving ones
  last. Positions are written every 1024 samples. The mix keeps its level; only the ceiling applies.
- The stated loudness is that of the song's own 7.1.4 mix, not of what a given player renders.
- Checked with libiamf's decoder built from its repository (with AOMediaCodec/oar as
  code/dep_external/src/oar, codecs and binauraliser off): build code/test/tools/iamfdec and run
  `IAMFDEC=/path/to/iamfdec npm test`. CI does not build it, so that test is skipped there. No
  player other than this decoder has been tried.

## DAWproject and AAF

- Both are read in the app, with no library: a ZIP and XML for DAWproject (the format is MIT), a
  compound file and AAF's object properties for AAF.
- Audio tracks and their clips come over. Effects, automation, sends, notes and stretching do not,
  and each kind left behind is named after loading. A pan becomes a direction between the front
  pair. A file used by two tracks is stored once for each.
- AAF test files are written by pyaaf2 (MIT), a separate implementation. Neither format has been
  tried with a file from Pro Tools, Resolve, Nuendo or Bitwig.

## Keeping work safe

- A version is a copy of the song's description; recordings are never rewritten, so nothing else
  needs copying. The newest twenty are kept, then one for each earlier day, at most forty. A
  recording that any kept version plays is not deleted.
- Backups are session files, so they open on any device. Each is written beside the copy it
  replaces and renamed once whole. The folder is chosen with Android's own picker; browsers have no
  backup folder.
- The playback service only keeps the app alive and carries Play and Pause; the engine that makes
  the sound is unchanged.
- Kill tests crash the page's process during loading, after and during changes, and during a render.
  What an interrupted export leaves in Downloads is removed at the next start, which SaverTest
  covers. Backups are tested against a stand-in for the folder, not on a phone's provider.

## Screens: sizes and the Master screen

- A touch screen is never shrunk below 40/44 of the design size, so a 44 px control stays 40 real
  px. A small phone is given less room instead: the top bar drops the loudness reading and the rack
  goes to four tiles a row.
- Master's row of export buttons is gone: one **Render** button opens the Render window, so there is
  one place that makes files. The window's choices are equal, so none of them is filled amber.
- `app/e2e/design.test.mjs` measures text size, control size, contrast and cut text on the main
  screens at 915 by 412 and 780 by 340.

## Silent voices

A voice whose input has been under -240 dB for longer than its filters are long is not filtered.
The threshold is not zero because the engine leaves a trace of about 10^-19 in a sound to keep its
filters out of denormal numbers. Effects on a silent sound still run: echoes and reverbs ring, and
moving effects keep time with the song.

The rail is on every screen of a song, the Stage included: one way about the app is worth the 56 px
it takes from the space. Notes is used less than the rest and sits behind the mark with Songs, Learn
and Settings, which leaves the rail short enough for a 340 px tall phone.

## The first screen

- What a song is for sets only its starting speaker layout. Film starts on 5.1, the layout dialogue
  is most often checked on; VR starts free, since a sound field is rendered from the free places.
- A copy of a song is made through its session file, so it has recordings of its own and neither
  can take the other's away.
- Earlier versions stay inside the song's settings: restoring one needs the song open.
- The licences moved to Settings, to give the first screen to songs.
