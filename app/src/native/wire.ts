// Writes the records the native engine reads (engine/native/protocol.h). `Calls` stands where
// the WebAssembly engine's exports do, so that audio/engine.ts turns settings into engine calls
// the same way for the browser and for the Android app; here each call is written down.
import { FX, HARMATTAN, PARAMS } from '../effects.ts';
import { ENVIRONMENT, type Exports } from '../audio/engine.ts';

export const OP = {
  filters: 1, head: 2, source: 3, removeSource: 4, effects: 5, path: 6, layout: 7, reverb: 8, space: 9,
  removeSpace: 10, master: 11, room: 12, shortFilters: 13, contourListen: 14, environment: 15, sends: 16, box: 17, roomParts: 18, body: 19, listenTo: 20, forgetLoudness: 21, listener: 22, outputs: 23, speakerTrim: 24, speakerCheck: 25, dither: 26,
  load: 32, clips: 33, play: 34, pause: 35, seek: 36, loop: 37, level: 38, timeline: 39,
  monitor: 64, hearing: 65, once: 66, draw: 67,
} as const;

export class Writer {
  private bytes = new Uint8Array(1 << 16);
  private view = new DataView(this.bytes.buffer);
  length = 0;

  private room(n: number): number {
    if (this.length + n > this.bytes.length) {
      const grown = new Uint8Array(Math.max(2 * this.bytes.length, this.length + n));
      grown.set(this.bytes.subarray(0, this.length));
      this.bytes = grown;
      this.view = new DataView(grown.buffer);
    }
    const at = this.length;
    this.length += n;
    return at;
  }

  int(v: number): this {
    // Room first: making it may give a new view.
    const at = this.room(4);
    this.view.setInt32(at, v, true);
    return this;
  }
  float(v: number): this {
    const at = this.room(4);
    this.view.setFloat32(at, v, true);
    return this;
  }
  double(v: number): this {
    const at = this.room(8);
    this.view.setFloat64(at, v, true);
    return this;
  }
  /** The bytes as they are, padded to four. */
  raw(data: ArrayBufferView): this {
    const n = (data.byteLength + 3) & ~3;
    const at = this.room(n);
    this.bytes.fill(0, at, at + n);
    this.bytes.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), at);
    return this;
  }
  text(s: string): this {
    const bytes = new TextEncoder().encode(s);
    return this.int(bytes.length).raw(bytes);
  }

  /** One record: its operation, its length, then what `body` writes. */
  record(op: number, body: () => void = () => {}): this {
    this.int(op).int(0);
    const start = this.length;
    body();
    this.view.setInt32(start - 4, this.length - start, true);
    return this;
  }

  /** Everything written since the last take. */
  take(): Uint8Array<ArrayBuffer> {
    const out = this.bytes.slice(0, this.length);
    this.length = 0;
    return out;
  }
}

/** Frames written before each call of a timeline, or -1 for calls made now. */
export interface Stamp {
  frame: number;
  count: number;
}

const BLOCK = 128;

export class Calls {
  readonly memory = { buffer: new ArrayBuffer(16 << 20) } as WebAssembly.Memory;
  private readonly regions: Record<'spare' | 'effects' | 'path' | 'space' | 'environment' | 'sends', number>;
  private next = 0;
  private bottom = 0;
  private readonly sizes = new Map<number, number>();

  private readonly out: Writer;
  private readonly stamp: Stamp | null;

  constructor(out: Writer, stamp: Stamp | null = null) {
    this.out = out;
    this.stamp = stamp;
    const region = (floats: number) => {
      const at = this.bottom;
      this.bottom += 4 * floats;
      return at;
    };
    this.regions = { spare: region(16 * BLOCK + 8192 + 64), effects: region(FX.length * (2 + PARAMS)), path: region(1024), space: region(HARMATTAN.engine), environment: region(ENVIRONMENT), sends: region(24) };
    this.next = this.bottom;
  }

  private call(op: number, body: () => void): void {
    if (!this.stamp) {
      this.out.record(op, body);
      return;
    }
    this.stamp.count++;
    this.out.double(this.stamp.frame);
    this.out.record(op, body);
  }

  private floats(pointer: number, n: number): Float32Array {
    return new Float32Array(this.memory.buffer, pointer, n);
  }

  /** The exports, as audio/engine.ts calls them. What only reads from the engine reads nothing. */
  exports(): Exports {
    const spare = () => this.regions.spare;
    const exports: Partial<Exports> = {
      memory: this.memory,
      _initialize() {},
      sl_create() {},
      sl_alloc: (floats) => {
        const at = this.next;
        this.next += 4 * floats;
        if (this.next > this.memory.buffer.byteLength) throw new Error('more than the engine takes at once');
        this.sizes.set(at, floats);
        return at;
      },
      sl_free: (pointer) => {
        this.sizes.delete(pointer);
        if (!this.sizes.size) this.next = this.bottom;
      },
      sl_set_filters: (...sets) =>
        this.call(OP.filters, () => {
          for (const p of sets) {
            const n = this.sizes.get(p)!;
            this.out.int(n).raw(this.floats(p, n));
          }
        }),
      sl_set_head: (directions, count, taps, scale, field) =>
        this.call(OP.head, () => {
          const shorts = 2 * this.sizes.get(taps)!;
          const n = this.sizes.get(field)!;
          this.out.int(count).float(scale).int(shorts).int(n);
          this.out.raw(this.floats(directions, 3 * count));
          this.out.raw(new Int16Array(this.memory.buffer, taps, shorts));
          this.out.raw(this.floats(field, n));
        }),
      sl_set_source: (index, channels, azimuth, elevation, distance, width, gain, mode, lock, room) =>
        this.call(OP.source, () => {
          this.out.int(index).int(channels).float(azimuth).float(elevation).float(distance).float(width).float(gain);
          this.out.int(mode).int(lock).float(room);
        }),
      sl_sends_buffer: () => this.regions.sends,
      sl_set_sends: (index, bass, count) =>
        this.call(OP.sends, () => this.out.int(index).float(bass).int(count).raw(this.floats(this.regions.sends, count))),
      sl_set_box: (index, on, size, snap, zones) =>
        this.call(OP.box, () => this.out.int(index).int(on).float(size).float(snap).int(zones)),
      sl_listen_to: (channels, alone) => this.call(OP.listenTo, () => this.out.int(channels).int(alone)),
      sl_forget_loudness: () => this.call(OP.forgetLoudness, () => {}),
      sl_set_listener: (yaw, pitch, roll) => this.call(OP.listener, () => this.out.float(yaw).float(pitch).float(roll)),
      sl_set_body: (index, facing, opening, muffle, doppler, near) =>
        this.call(OP.body, () => this.out.int(index).float(facing).float(opening).float(muffle).int(doppler).int(near)),
      sl_set_room_parts: (index, early, tail) => this.call(OP.roomParts, () => this.out.int(index).float(early).float(tail)),
      sl_remove_source: (index) => this.call(OP.removeSource, () => this.out.int(index)),
      sl_effects_buffer: () => this.regions.effects,
      sl_set_effects: (index, count) =>
        this.call(OP.effects, () => this.out.int(index).int(count).raw(this.floats(this.regions.effects, count * (2 + PARAMS)))),
      sl_path_buffer: () => this.regions.path,
      sl_set_path: (index, count, through) =>
        this.call(OP.path, () => this.out.int(index).int(through).int(count).raw(this.floats(this.regions.path, 4 * count))),
      sl_set_layout: (layout) => this.call(OP.layout, () => this.out.int(layout)),
      sl_set_reverb: (seconds, damping, predelay) => this.call(OP.reverb, () => this.out.float(seconds).float(damping).float(predelay)),
      sl_environment_params: () => this.regions.environment,
      sl_set_environment: (on) =>
        this.call(OP.environment, () => this.out.int(on).raw(this.floats(this.regions.environment, ENVIRONMENT))),
      sl_space_params: () => this.regions.space,
      sl_set_space: (slot, gain) =>
        this.call(OP.space, () => this.out.int(slot).float(gain).int(HARMATTAN.engine).raw(this.floats(this.regions.space, HARMATTAN.engine))),
      sl_remove_space: (slot) => this.call(OP.removeSpace, () => this.out.int(slot)),
      sl_set_master: (push, ceiling, release, look, punch, kept, style, on, width, lows, air) =>
        this.call(OP.master, () => {
          for (const v of [push, ceiling, release, look, punch, kept]) this.out.float(v);
          this.out.int(style).int(on).float(width).float(lows).float(air);
        }),
      sl_set_short_filters: (on) => this.call(OP.shortFilters, () => this.out.int(on)),
      sl_contour_listen: (index, band) => this.call(OP.contourListen, () => this.out.int(index).int(band)),
      sl_input: spare, sl_key: spare, sl_output: spare, sl_room_bus: spare, sl_late_in: spare,
      sl_read_meter: spare, sl_room_staging: spare, sl_take_levels: spare, sl_take_readings: spare, sl_contour_read: spare,
    };
    return exports as Exports;
  }
}
