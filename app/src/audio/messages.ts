// What the page, the audio thread and the reader worker say to each other.
import type { HeadFilters } from './filters.ts';
import type { FxType } from '../effects.ts';
import type { Moves } from '../automation.ts';
import type { Chunk } from './chunks.ts';
import type { Layout, SourceSettings } from './engine.ts';
import type { Load } from './governor.ts';
import type { Effect, Master, Reverb } from '../effects.ts';
import type { SpaceRender, Track } from '../project.ts';

export type ToWorklet =
  | { type: 'reader'; port: MessagePort }
  /** Shared memory to a running late-tail worker. Used from the next load on. */
  | { type: 'late'; memory: SharedArrayBuffer }
  | { type: 'clock'; memory: SharedArrayBuffer | null }
  /** How far playback has had to step down (see governor.ts). */
  | { type: 'level'; level: number }
  | { type: 'load'; generation: number; channels: number[]; length: number }
  /** The same sounds with their clips changed: playing carries on. */
  | { type: 'clips'; generation: number; length: number }
  | { type: 'sources'; settings: SourceSettings[] }
  | { type: 'path'; index: number; packed: Float32Array; through: boolean }
  | { type: 'layout'; layout: Layout }
  | { type: 'environment'; space: readonly number[] | null }
  | { type: 'effects'; index: number; effects: Effect[] }
  /** A space's loaded room, channel by channel, or null to drop it. */
  | { type: 'room'; space: number; channels: Float32Array[] | null }
  | { type: 'master'; reverb: Reverb; master: Master; spaces: (SpaceRender | null)[] }
  /** The controls that have lanes, applied block by block over what the other messages set. */
  | { type: 'automation'; moves: Moves[] }
  | { type: 'tilt'; value: number }
  | { type: 'head'; head: HeadFilters }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'seek'; frame: number }
  /** The part to play round and round, or nothing to stop at the end of the song. */
  | { type: 'loop'; from: number; to: number; on: boolean }
  | { type: 'short'; on: boolean }
  /** Which speaker channels are heard, a bit each; `alone` leaves the room out. */
  | { type: 'speakers'; channels: number; alone: boolean }
  | { type: 'loudness-again' }
  /** For a render in the Android app: its samples are dithered to 24 bits. */
  | { type: 'dither'; on: boolean }
  /** Which way the head is turned, in degrees. */
  | { type: 'listener'; yaw: number; pitch: number; roll: number }
  /** A plugin's screen: fill the buffer with what that sound's plugin is doing (-1 for none). */
  | { type: 'draw'; index: number; fx: FxType; buffer: Float32Array }
  | { type: 'listen'; index: number; band: number };

export type FromWorklet =
  | { type: 'position'; frame: number; playing: boolean; waiting: boolean; stalls: number; lufs: number; truePeak: number; overflow: number; levels: Float32Array; readings: Float32Array; lateMisses: number; drops?: number }
  | { type: 'ended' }
  | { type: 'drawn'; index: number; fx: FxType; buffer: Float32Array }
  /** How long blocks took over the last ten seconds of playing. */
  | { type: 'load'; load: Load };

export type ToReader =
  | { type: 'port'; port: MessagePort }
  | { type: 'load'; generation: number; projectId: string; tracks: Track[] };

export type FromReader = { type: 'loaded'; generation: number } | { type: 'failed'; reason: string };

export type WorkletToReader =
  | { type: 'need'; generation: number; index: number }
  | { type: 'recycle'; buffers: ArrayBuffer[] };

export interface ReaderToWorklet {
  generation: number;
  index: number;
  data: Chunk;
}
