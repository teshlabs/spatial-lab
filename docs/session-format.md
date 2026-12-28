# Session format

[Back to the README](../README.md)

## A session file (`.spatiallab`)

A ZIP with every entry stored uncompressed, so that it is read a piece at a time:

| Entry | Holds |
| --- | --- |
| `project.json` | the song, as described below |
| `audio/<id>.flac` | a recording as 24-bit FLAC at 48 kHz |
| `audio/<id>.f32` | a recording that goes past full scale: 32-bit floats, interleaved, 48 kHz |

`<id>` is the id a sound's takes, the reference or a frozen sound name. 16-bit and 24-bit material
comes back bit for bit; anything finer is rounded to 24 bits. Each entry carries its CRC-32, which is
checked on opening. The file is limited to 4 GB.

`version` in `project.json` is one higher than the song's own when the file holds FLAC, so that an
older app refuses it and asks to be updated. Opening a file adds a new song with a new id and leaves
the others alone.

## The song (`project.json`)

The type is `Project` in `app/src/project.ts`, which documents each field. The main ones:

- `sounds`: each with its `takes` (recordings), `clips` (which part of which take plays when),
  place (`azimuth` positive to the left, `elevation`, `distance` in metres), level, effects and sends.
- `groups`, `returns`, `lanes` (automation), `movements`, `patch`.
- `tempo`, `key`, `sections`, `loop`.
- `layout`, `panner` (`standard` is the ITU-R BS.2127 allocentric panner), `environment`, `rooms`.
- `master`, `delivery` (what a delivery file says), `snapshots`, `decisions`, `tests`.

Times are frames at 48 kHz. A field that is absent keeps the behaviour of songs saved before it was
added: `panner`, `rooms`, `near` and `dither` are read this way. `app/src/upgrade.ts` brings an older
song up to date when it is opened.

## In the app's storage

```
projects/<id>/project.json
projects/<id>/audio/<sound id>.f32    32-bit float, 48 kHz, interleaved
projects/<id>/audio/<sound id>.ref    a recording the Android app imported: where it keeps it
projects/<id>/peaks/<sound id>.u8     what the timeline draws
```

Earlier versions of a song are kept beside it (`app/src/storage/versions.ts`).
