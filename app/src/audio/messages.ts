// What the page, the audio thread and the reader worker say to each other.
import type { Chunk } from './chunks.ts';
import type { Layout, SourceSettings } from './engine.ts';
import type { Effect, Master, Reverb } from '../effects.ts';
import type { SpaceSettings } from '../make-space.ts';
import type { AudioRef } from '../project.ts';

export type ToWorklet =
  | { type: 'reader'; port: MessagePort }
  | { type: 'load'; generation: number; channels: number[]; length: number }
  | { type: 'sources'; settings: SourceSettings[] }
  | { type: 'path'; index: number; packed: Float32Array }
  | { type: 'layout'; layout: Layout }
  | { type: 'effects'; index: number; effects: Effect[] }
  | { type: 'master'; reverb: Reverb; master: Master }
  | { type: 'space'; space: SpaceSettings }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'seek'; frame: number }
  | { type: 'loop'; on: boolean }
  | { type: 'short'; on: boolean };

export type FromWorklet =
  | { type: 'position'; frame: number; playing: boolean; waiting: boolean; stalls: number; lufs: number; truePeak: number; overflow: number }
  | { type: 'ended' };

export type ToReader =
  | { type: 'port'; port: MessagePort }
  | { type: 'load'; generation: number; projectId: string; sounds: AudioRef[] };

export type FromReader = { type: 'loaded'; generation: number } | { type: 'failed'; reason: string };

export type WorkletToReader =
  | { type: 'need'; generation: number; index: number }
  | { type: 'recycle'; buffers: ArrayBuffer[] };

export interface ReaderToWorklet {
  generation: number;
  index: number;
  data: Chunk;
}
