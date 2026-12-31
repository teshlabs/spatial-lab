// The Android app's side of playback. Its Java code puts `SpatialNative` into the page: the way
// to the native engine and the few things a WebView cannot do by itself. What is here stands
// where the browser's audio context, audio thread and reader stand, for audio/player.ts.
import type { FilterSet } from '../audio/filters.ts';
import type { FromReader, FromWorklet, ToReader, ToWorklet } from '../audio/messages.ts';
import { RATE } from '../audio/engine.ts';
import type { FxType } from '../effects.ts';
import { spectrum, SIZE } from '../spectrum.ts';
import { audioFile } from '../storage/opfs.ts';
import { PIECE } from '../save/queue.ts';
import { Encoder } from './node.ts';
import type { Track } from '../project.ts';

export interface Bridge {
  /** Whether the phone is silenced or another app is playing. */
  quiet?(): boolean;
  /** Records for the engine, in base64. */
  send(records: string, more: boolean): void;
  /** Where the app's own updating stands, as JSON (see `AppUpdate` in update.svelte.ts). */
  update(): string;
  checkUpdate(): void;
  /** Agrees to fetch the update over mobile data. */
  downloadUpdate(): void;
  installUpdate(): void;
  /** Whether the page is loading, saving, rendering or recording. No update goes in meanwhile. */
  working(working: boolean): void;
  /** Opens every MIDI device and keeps watch for more; returns why not, or an empty string. */
  listenMidi?(): string;
  stopMidi?(): void;
  /** Listens for OSC on the port; why not, or ''. */
  listenOsc?(port: number): string;
  stopOsc?(): void;
  /** Wired outputs with more than two channels, as JSON of `Output[]`. */
  outputs?(): string;
  /** Opens that output with that many channels (0: the phone's own); how many it opened with. */
  setOutput?(device: number, channels: number): number;
  /** The latest meters as JSON; see `Report` in engine/native/host.h. */
  poll(): string;
  /** The last SIZE samples of the two ears' sum, as floats in base64. */
  recent(): string;
  /** A plugin face's reading as JSON, or '' while there is none. */
  drawn(): string;
  /** The stream to the headphones runs only while something is to be heard. */
  start(): void;
  stop(): void;
  latency(): number;
  /** The phone's memory, temperature and audio stream as JSON (see `PhoneFigures`). */
  phone(): string;
  /** A render with this title is this far along, 0 to 100, or with '' none is being made. */
  rendering?(title: string, percent: number): void;
  /** Renders by the app's own engine: made, sent the song, started, watched and closed. */
  renderNew?(): number;
  renderSend?(handle: number, records: string, more: boolean): void;
  renderStart?(handle: number, frames: number, name: string): void;
  renderSurround?(handle: number, frames: number, spec: string, gain: number, head: string, tail: string, name: string): boolean;
  renderPoll?(handle: number): string;
  renderClose?(handle: number): void;
  /** Keeps the screen on. */
  awake(on: boolean): void;
  /**
   * Has the app import the picked file of this name and size itself, as recording `id`. False
   * when the page is to convert it.
   */
  importSound?(name: string, size: number, id: string): boolean;
  /** How far that has come, as JSON (see import/native.ts). */
  importState(id: string): string;
  forget(id: string): void;
  /** For the phone check: writes a piece of a file for the app's import to read. */
  offer?(name: string, data: string, first: boolean): void;
  offered?(on: boolean): void;
  /** Bytes free for the app's songs. */
  freeBytes?(): number;
  /** How many bytes of a recording the app's storage holds, -1 for none. */
  has(id: string): number;
  write(id: string, data: string, first: boolean): void;
  /** Deletes every recording not named. */
  keep(ids: string): void;
  /** Saving to the phone's Downloads, in pieces, each file with its own handle (see save/queue.ts). */
  saveOpen(name: string, type: string, bytes: number): string;
  saveWrite(handle: number, data: string): string;
  saveRendered?(handle: number, render: string, at: number, bytes: number): string;
  /** The bytes of a finished render on the phone, or 0 where there is none. */
  renderedSize?(render: string): number;
  saveClose(handle: number): string;
  saveCancel(handle: number): void;
  /** The same four, into the folder chosen for backups, where a file replaces one of its name. */
  backupOpen?(name: string, type: string, bytes: number): string;
  backupWrite?(handle: number, data: string): string;
  backupClose?(handle: number): string;
  backupCancel?(handle: number): void;
  /** Asks for a folder; `spatial-backup` is dispatched once one is chosen. */
  chooseBackupFolder?(): void;
  /** The chosen folder's name, or ''. */
  backupFolder?(): string;
  /** Hands a saved file to another app. Answers with nothing, or why it could not. */
  openSaved(address: string): string;
  shareSaved(address: string): string;
}

export const bridge = (): Bridge | undefined => (globalThis as { SpatialNative?: Bridge }).SpatialNative;

export function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(text);
}

const fromBase64 = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** A piece of a file in base64, worked out by the browser itself while the screen carries on. */
export const read = (piece: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).slice((reader.result as string).indexOf(',') + 1));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(piece);
  });

let staging: Promise<unknown> = Promise.resolve();

/** Puts a song's recordings where the app's engine reads them, and drops what it no longer needs. */
export function stageAudio(native: Bridge, projectId: string, tracks: readonly Track[]): Promise<void> {
  // One at a time: two renders starting together must not write the same file over each other.
  const next = staging.then(() => stage(native, projectId, tracks));
  staging = next.catch(() => {});
  return next;
}

async function stage(native: Bridge, projectId: string, tracks: readonly Track[]): Promise<void> {
  const ids = [...new Set(tracks.flatMap((t) => t.clips.map((c) => c.audio)))];
  native.keep(ids.join());
  for (const id of ids) {
    const file = await audioFile(projectId, id);
    // The engine reads what the app imported where it already is.
    if (file.imported || native.has(id) === file.size) continue;
    for (let at = 0; at === 0 || at < file.size; at += PIECE) {
      native.write(id, await read(file.slice(at, at + PIECE) as Blob), at === 0);
    }
    if (native.has(id) !== file.size) throw new Error('the phone has no room left');
  }
}

/** The most base64 handed across at once: whole groups of four, so each piece decodes alone. */
export const SPAN = 1 << 20;

/**
 * Hands records across in pieces. A song with movement has tens of megabytes of timed calls, and
 * as one Java string that is more than Android lets an app hold at once.
 */
export function inPieces(records: string, send: (piece: string, more: boolean) => void): void {
  let at = 0;
  do {
    const next = at + SPAN;
    send(records.slice(at, next), next < records.length);
    at = next;
  } while (at < records.length);
}

export function nativeAudio(native: Bridge, filters: FilterSet) {
  const worker = new Worker(new URL('./bake.worker.ts', import.meta.url), { type: 'module' });
  const waiting = new Map<number, () => void>();
  let jobs = 0;
  worker.onmessage = (event: MessageEvent<{ id: number; records: string }>) => {
    inPieces(event.data.records, (piece, more) => native.send(piece, more));
    waiting.get(event.data.id)?.();
    waiting.delete(event.data.id);
  };
  const encoder = new Encoder(
    filters,
    (bytes) => inPieces(toBase64(bytes), (piece, more) => native.send(piece, more)),
    (job, done) => {
      waiting.set(++jobs, done);
      worker.postMessage({ ...job, id: jobs, filters });
    },
  );
  let settling: ReturnType<typeof setTimeout> | undefined;
  const settle = () => {
    clearTimeout(settling);
    settling = undefined;
    encoder.settle();
  };

  const port = {
    onmessage: null as ((event: { data: FromWorklet }) => void) | null,
    postMessage(message: ToWorklet) {
      // Play must not overtake what has yet to be worked out.
      if (message.type === 'play') settle();
      encoder.post(message);
      // Once the changes stop coming: a finger dragging sends one at every step.
      clearTimeout(settling);
      settling = setTimeout(settle, 250);
    },
  };

  const reader = {
    onmessage: null as ((event: { data: FromReader }) => void) | null,
    async postMessage(message: ToReader) {
      if (message.type !== 'load') return;
      try {
        await stageAudio(native, message.projectId, message.tracks);
        encoder.setTracks(message.tracks);
        this.onmessage?.({ data: { type: 'loaded', generation: message.generation } });
      } catch (error) {
        this.onmessage?.({ data: { type: 'failed', reason: (error as Error).message } });
      }
    },
  };

  const peaks = [0, 0];
  const sides = [0, 1].map((ear) => ({ getFloatTimeDomainData: (out: Float32Array) => void out.fill(peaks[ear]!) }));
  const samples = new Float32Array(SIZE);
  const half = new Float32Array(SIZE / 2);
  const analyser = {
    getFloatFrequencyData(out: Float32Array) {
      new Uint8Array(samples.buffer).set(fromBase64(native.recent()));
      spectrum(samples, half);
      // Twice as many bins are asked for as are worked out; the browser's own read about 13 dB lower.
      for (let i = 0; i < out.length; i++) out[i] = half[Math.floor((i * half.length) / out.length)]! - 13;
    },
  };

  let running = false;
  let windows = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  const poll = () => {
    const report = JSON.parse(native.poll()) as Extract<FromWorklet, { type: 'position' }> & {
      ears: [number, number]; load: number; slow: number; windows: number; drops: number; levels: number[]; readings: number[];
    };
    [peaks[0], peaks[1]] = report.ears;
    port.onmessage?.({
      data: { ...report, type: 'position', lateMisses: -1, levels: Float32Array.from(report.levels), readings: Float32Array.from(report.readings) },
    });
    if (report.windows > windows) {
      windows = report.windows;
      port.onmessage?.({ data: { type: 'load', load: { average: report.load, slow: report.slow } } });
    }
    const face = native.drawn();
    if (face) {
      const { index, type, values } = JSON.parse(face) as { index: number; type: FxType; values: number[] };
      port.onmessage?.({ data: { type: 'drawn', index, fx: type, buffer: Float32Array.from(values) } });
    }
  };

  const context = {
    sampleRate: RATE,
    baseLatency: 0,
    get outputLatency() {
      return native.latency();
    },
    get state() {
      return running ? 'running' : 'suspended';
    },
    async resume() {
      running = true;
      native.start();
      timer ??= setInterval(poll, 33);
    },
    async suspend() {
      running = false;
      native.stop();
      clearInterval(timer);
      timer = undefined;
    },
  };

  return { encoder, node: { port }, reader, analyser, sides, context };
}
