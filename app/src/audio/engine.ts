// The one wrapper around the WebAssembly engine. The audio thread and the export worker both
// use it, so what is heard and what is exported go through the same code.
import { BANDS } from '../contour.ts';
import { SIZE as SPECTRUM } from '../spectrum.ts';
import { FX, HARMATTAN, PARAMS, type Effect, type FxType, type Master, type Reverb } from '../effects.ts';
import type { FilterSet, HeadFilters } from './filters.ts';

export const BLOCK = 128;
export const RATE = 48000;
export const MAX_SOUNDS = 128;
/** The numbers that describe an environment, as `Engine::kEnvironment`. */
export const ENVIRONMENT = 16;
/** The sounds, and the stereo mix they are compared with. */
export const MAX_SOURCES = MAX_SOUNDS + 1;
/**
 * The engine reports a level for each sound, then the room reverb's at `RETURN_LEVEL`, then each
 * space return's from `SPACE_LEVEL`, then a sound's own Harmattan.
 */
export const RETURN_LEVEL = MAX_SOURCES;
export const SPACE_LEVEL = MAX_SOURCES + 1;
export const LEVEL_SLOTS = MAX_SOURCES + 4;
/**
 * The master readings: what the limiter held back in dB, how much both ears share (0 to 1, or
 * -1 in silence), then the energy from each of SECTORS directions, anticlockwise from ahead.
 */
export const SECTORS = 36;
/** Short-term and integrated loudness and the range, then each speaker's level, then each sound's fold. */
export const LOUDNESS = 2 + SECTORS;
export const SPEAKER_LEVELS = LOUDNESS + 3;
export const FOLDS = SPEAKER_LEVELS + 24;
export const READINGS = FOLDS + MAX_SOURCES;

export const MODES = ['dry', 'near', 'room', 'far'] as const;
export type Mode = (typeof MODES)[number];

/** As the engine counts them. */
export const FEEDS = ['ears', 'speakers', 'objects', 'check'] as const;
export type Feed = (typeof FEEDS)[number];

export const SIGNALS = ['sine', 'sweep', 'pink noise', 'clicks'] as const;
export type Signal = (typeof SIGNALS)[number];

export const LAYOUTS = [
  'free', '5.1', '7.1', '7.1.4', 'stereo', 'quad', '5.1.2', '5.1.4', '7.1.2', '9.1.4', '9.1.6',
  'auro-9.1', 'auro-11.1', '22.2',
] as const;
/** `heads` hears each sound through the head's own filters; `field` is the earlier renderer. */
export const RENDERERS = ['heads', 'field'] as const;
export type Renderer = (typeof RENDERERS)[number];
export type Layout = (typeof LAYOUTS)[number];

export interface Placement {
  /** Degrees, positive is left. */
  azimuth: number;
  /** Degrees, positive is up. */
  elevation: number;
  /** Metres. */
  distance: number;
  /** Degrees between the two sides of a stereo sound; above 0 it also widens a mono one. */
  width: number;
}

export interface SourceSettings extends Placement {
  /** Fader, mute and solo already applied. */
  gain: number;
  mode: Mode;
  lockLevel: boolean;
  /** Multiplies the mode's share of the room. */
  room: number;
  /** A level for each channel of the layout, when the sound is sent to speakers and not placed. */
  sends?: readonly number[];
  /** The level at which it also goes to the low channel. */
  bass?: number;
  /**
   * Standard mode: the speakers take the sound by its place in a room box, the walls a metre
   * away (`cartesian` in export/adm.ts), at a level that does not change with distance.
   */
  box?: Boxed;
  /** The shares of the room's reflections and tail, where not 1 and 1. */
  parts?: readonly [number, number];
  /** The sound as a thing in space, where anything about it is asked for. */
  body?: Body;
}

export interface Body {
  /** Where its front points, in degrees from the line to the listener. */
  facing: number;
  /** The full angle it radiates into at its own level, in degrees; 360 is all round. */
  opening: number;
  /** Something in the way of the direct sound, 0 to 1. */
  muffle: number;
  /** Delayed by its distance, so that moving changes its pitch. */
  doppler: boolean;
  /** Closer than a metre, heard as a head that close would. */
  near: boolean;
}

/** Zone control: which speakers a sound may use, in the order the engine numbers them. */
export const ZONES = ['all', 'no-back', 'no-sides', 'screen', 'surround', 'no-heights'] as const;
export type Zone = (typeof ZONES)[number];

export interface Boxed {
  /** 0 for a point to 1 for the whole room. */
  size: number;
  /** Takes the nearest speaker alone. */
  snap: boolean;
  zones: Zone;
}

export interface Delivery {
  /** Takes the last block: the two output channels, or the 5.1 feed. */
  add(surround: boolean): void;
  /** Integrated, in LUFS; -infinity for silence. */
  lufs(): number;
  /** The highest true peak, in dBTP. */
  peak(): number;
  /** The highest true peak since the last call, as a level. */
  takePeak(): number;
}

/** As many as the largest layout has. */
const MOST_CHANNELS = 24;

export function instantiate(module: WebAssembly.Module): Exports {
  // The C++ library imports a few file functions for its crash message. Nothing calls them
  // while the engine is healthy, so empty ones will do.
  const imports: WebAssembly.Imports = {};
  for (const { module: from, name } of WebAssembly.Module.imports(module)) {
    (imports[from] ??= {})[name] = () => 0;
  }
  const wasm = new WebAssembly.Instance(module, imports).exports as unknown as Exports;
  wasm._initialize();
  return wasm;
}

/** How far apart the channels of a room's part are put, in samples. */
const ROOM_CHUNK = 1024;

export interface Exports {
  memory: WebAssembly.Memory;
  _initialize(): void;
  sl_create(): void;
  sl_alloc(floats: number): number;
  sl_free(pointer: number): void;
  sl_set_filters(dl: number, dr: number, al: number, ar: number): void;
  sl_set_head(directions: number, count: number, taps: number, scale: number, field: number): void;
  sl_set_renderer(renderer: number): void;
  sl_overflow(): number;
  sl_set_head_taps(taps: number): void;
  sl_set_short_tail(on: number): void;
  sl_set_late(on: number): void;
  sl_room_bus(): number;
  sl_late_in(ear: number): number;
  sl_late_new(dl: number, dr: number, al: number, ar: number): number;
  sl_late_input(late: number): number;
  sl_late_output(late: number, ear: number): number;
  sl_late_run(late: number, shortTail: number): void;
  sl_late_reset(late: number): void;
  sl_input(index: number, channel: number): number;
  sl_key(index: number, channel: number): number;
  sl_key_ahead(index: number): number;
  sl_push_key(index: number): void;
  sl_output(ear: number): number;
  sl_set_source(
    index: number, channels: number, azimuth: number, elevation: number,
    distance: number, width: number, gain: number, mode: number, lockLevel: number, room: number,
  ): void;
  sl_sends_buffer(): number;
  sl_set_sends(index: number, bass: number, count: number): void;
  sl_set_box(index: number, on: number, size: number, snap: number, zones: number): void;
  sl_set_room_parts(index: number, early: number, tail: number): void;
  sl_listen_to(channels: number, alone: number): void;
  sl_forget_loudness(): void;
  sl_set_listener(yaw: number, pitch: number, roll: number): void;
  sl_set_body(index: number, facing: number, opening: number, muffle: number, doppler: number, near: number): void;
  sl_remove_source(index: number): void;
  sl_set_short_filters(on: number): void;
  sl_latency(): number;
  sl_lead(index: number): number;
  sl_run_inserts(index: number, count: number): void;
  sl_set_feed_time(index: number, time: number): void;
  sl_tune_curve(audio: number, frames: number, params: number, out: number): void;
  sl_effects_buffer(): number;
  sl_set_effects(index: number, count: number): void;
  sl_set_reverb(seconds: number, damping: number, predelayMs: number): void;
  sl_environment_params(): number;
  sl_set_environment(on: number): void;
  sl_space_params(): number;
  sl_room_begin(space: number, frames: number, channels: number): number;
  sl_room_part_start(space: number, part: number): number;
  sl_room_staging(space: number): number;
  sl_room_take(space: number, part: number): void;
  sl_set_space(slot: number, gain: number): void;
  sl_remove_space(slot: number): void;
  sl_set_master(
    pushDb: number, ceilingDb: number, releaseMs: number, lookMs: number, punch: number, widthKept: number,
    style: number, on: number, width: number, lowsDb: number, airDb: number,
  ): void;
  sl_take_readings(): number;
  sl_set_high_quality(on: number): void;
  sl_momentary_lufs(): number;
  sl_take_true_peak(): number;
  sl_take_levels(): number;
  sl_contour_listen(index: number, band: number): void;
  sl_contour_tap(index: number): void;
  sl_contour_read(): number;
  sl_read_meter(index: number, type: number): number;
  sl_generate(kind: number, out: number, frames: number, level: number): void;
  sl_path_buffer(): number;
  sl_set_path(index: number, count: number, through: number): void;
  sl_set_time(seconds: number): void;
  sl_set_layout(layout: number): void;
  sl_set_feed(feed: number): void;
  sl_set_bedded(index: number): void;
  sl_feed(channel: number): number;
  sl_object(index: number, channel: number): number;
  sl_object_place(index: number, channel: number): number;
  sl_meter_new(): number;
  sl_meter_delete(meter: number): void;
  sl_meter_add_output(meter: number): void;
  sl_meter_restart(meter: number): void;
  sl_meter_lufs(meter: number): number;
  sl_check_new(): number;
  sl_check_delete(check: number): void;
  sl_check_add(check: number, surround: number): void;
  sl_check_lufs(check: number): number;
  sl_check_peak(check: number): number;
  sl_check_take(check: number): number;
  sl_reset(): void;
  sl_process(): void;
  sl_resampler_new(inRate: number): number;
  sl_resampler_delete(handle: number): void;
  sl_resampler_output(handle: number): number;
  sl_resampler_push(handle: number, input: number, frames: number): number;
  sl_resampler_finish(handle: number): number;
}

const RADIANS = Math.PI / 180;

export interface Meter {
  add(): void;
  /** Call before audio that does not follow on from what was added last. */
  restart(): void;
  /** Integrated loudness so far; -Infinity if there has been only silence. */
  lufs(): number;
}

/** Mono test audio at 48 kHz, made by the engine's generator. */
export function testSignal(wasm: Exports, kind: Signal, frames: number, level = 0.25): Float32Array<ArrayBuffer> {
  const pointer = wasm.sl_alloc(frames);
  wasm.sl_generate(SIGNALS.indexOf(kind), pointer, frames, level);
  const out = new Float32Array(wasm.memory.buffer, pointer, frames).slice();
  wasm.sl_free(pointer);
  return out;
}

/** The samples before and after a Contour, then the move of each of its sixteen bands. */
export const CONTOUR_VALUES = 2 * SPECTRUM + BANDS;

export class Engine {
  private readonly wasm: Exports;
  /** Views into the engine's memory, made once so the audio thread never allocates. */
  readonly inputs: [Float32Array, Float32Array][] = [];
  /** Where each sound's read-ahead audio for Give Way goes. */
  readonly keys: [Float32Array, Float32Array][] = [];
  readonly left: Float32Array;
  readonly right: Float32Array;
  /** The room's input for the last block, and where the late part of its tail comes back in. */
  readonly roomBus: Float32Array;
  readonly late: readonly Float32Array[];
  private tapped = -1;
  private readonly pathBuffer: Float32Array;
  private readonly levels: Float32Array;
  private readonly readings: Float32Array;
  private readonly effectBuffer: Float32Array;
  private readonly sendBuffer: Float32Array;
  private readonly meterView: Float32Array;
  private readonly environmentView: Float32Array;
  private readonly spaceView: Float32Array;
  private readonly roomViews: Float32Array[];
  private readonly contourValues: Float32Array;

  /** Synchronous, because the audio thread cannot wait. */
  constructor(module: WebAssembly.Module | Exports, filters: FilterSet) {
    // Exports given as they are stand in for the engine, as the Android app's do.
    this.wasm = module instanceof WebAssembly.Module ? instantiate(module) : module;
    this.wasm.sl_create();

    const pointers = [filters.directLeft, filters.directRight, filters.ambientLeft, filters.ambientRight].map(
      (data) => {
        const pointer = this.wasm.sl_alloc(data.length);
        new Float32Array(this.wasm.memory.buffer, pointer, data.length).set(data);
        return pointer;
      },
    ) as [number, number, number, number];
    this.wasm.sl_set_filters(...pointers);
    for (const pointer of pointers) this.wasm.sl_free(pointer);
    this.setHead(filters.head);

    // The memory is a fixed size, so these views stay valid.
    const view = (pointer: number) => new Float32Array(this.wasm.memory.buffer, pointer, BLOCK);
    for (let i = 0; i < MAX_SOURCES; i++) {
      this.inputs.push([view(this.wasm.sl_input(i, 0)), view(this.wasm.sl_input(i, 1))]);
      this.keys.push([view(this.wasm.sl_key(i, 0)), view(this.wasm.sl_key(i, 1))]);
    }
    this.left = view(this.wasm.sl_output(0));
    this.right = view(this.wasm.sl_output(1));
    this.roomBus = new Float32Array(this.wasm.memory.buffer, this.wasm.sl_room_bus(), 16 * BLOCK);
    this.late = [view(this.wasm.sl_late_in(0)), view(this.wasm.sl_late_in(1))];
    this.pathBuffer = new Float32Array(this.wasm.memory.buffer, this.wasm.sl_path_buffer(), 1024);
    this.meterView = new Float32Array(this.wasm.memory.buffer, this.wasm.sl_read_meter(-1, 0), 3);
    this.environmentView = new Float32Array(this.wasm.memory.buffer, this.wasm.sl_environment_params(), ENVIRONMENT);
    this.spaceView = new Float32Array(this.wasm.memory.buffer, this.wasm.sl_space_params(), HARMATTAN.engine);
    this.roomViews = [0, 1, 2].map(
      (space) => new Float32Array(this.wasm.memory.buffer, this.wasm.sl_room_staging(space), 4 * ROOM_CHUNK),
    );
    this.effectBuffer = new Float32Array(this.wasm.memory.buffer, this.wasm.sl_effects_buffer(), FX.length * (2 + PARAMS));
    this.sendBuffer = new Float32Array(this.wasm.memory.buffer, this.wasm.sl_sends_buffer(), MOST_CHANNELS);
    this.levels = new Float32Array(this.wasm.memory.buffer, this.wasm.sl_take_levels(), LEVEL_SLOTS);
    this.readings = new Float32Array(this.wasm.memory.buffer, this.wasm.sl_take_readings(), READINGS);
    this.contourValues = new Float32Array(this.wasm.memory.buffer, this.wasm.sl_contour_read(), CONTOUR_VALUES);
  }

  /** Takes memory and time, so not for while sound is running. */
  setHead(head: HeadFilters): void {
    const copy = (data: Float32Array | Int16Array) => {
      // In floats, because that is what the engine hands out.
      const pointer = this.wasm.sl_alloc(Math.ceil(data.byteLength / 4));
      new Uint8Array(this.wasm.memory.buffer, pointer, data.byteLength).set(
        new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
      );
      return pointer;
    };
    const [directions, taps, field] = [copy(head.directions), copy(head.taps), copy(head.field)];
    this.wasm.sl_set_head(directions, head.directions.length / 3, taps, head.scale, field);
    for (const pointer of [directions, taps, field]) this.wasm.sl_free(pointer);
  }

  /** Says whether the late part of the room's tail is worked out elsewhere (see late.ts). */
  setLate(on: boolean): void {
    this.wasm.sl_set_late(on ? 1 : 0);
  }

  /** Taps of each head filter used, 256 or 128. */
  setHeadTaps(taps: 128 | 256): void {
    this.wasm.sl_set_head_taps(taps);
  }

  setShortTail(on: boolean): void {
    this.wasm.sl_set_short_tail(on ? 1 : 0);
  }

  setRenderer(renderer: Renderer): void {
    this.wasm.sl_set_renderer(RENDERERS.indexOf(renderer));
  }

  /** Points going through the shared field because every voice is taken. */
  get overflow(): number {
    return this.wasm.sl_overflow();
  }

  /** Samples by which the output trails the song time. */
  get latency(): number {
    return this.wasm.sl_latency();
  }

  /** How far ahead of the song time a sound has to be fed, because its effects make it late. */
  lead(index: number): number {
    return this.wasm.sl_lead(index);
  }

  /**
   * How far ahead of the song time Give Way listens to a sound, or -1 where nothing gives way to
   * it. That much ahead goes into `keys`, and pushKey() takes a block of it that nothing plays.
   */
  keyAhead(index: number): number {
    return this.wasm.sl_key_ahead(index);
  }

  pushKey(index: number): void {
    this.wasm.sl_push_key(index);
  }

  /** The song frame of the next sample to be fed to a sound, for effects that keep step with it. */
  setFeedTime(index: number, frame: number): void {
    this.wasm.sl_set_feed_time(index, frame);
  }

  /** Runs a sound's inserts alone over the first `count` samples of its inputs, in place. */
  runInserts(index: number, count: number): void {
    this.wasm.sl_run_inserts(index, count);
  }

  /** `packed` holds t, x, y, z for each point; empty removes the path. */
  setPath(index: number, packed: Float32Array, through: boolean): void {
    this.pathBuffer.set(packed);
    this.wasm.sl_set_path(index, packed.length / 4, through ? 1 : 0);
  }

  /** Where in the song the next block starts. */
  setTime(frame: number): void {
    this.wasm.sl_set_time(frame / RATE);
  }

  /** What an export for loudspeakers takes in place of the two ears; see Engine::Feed. */
  /** After `setFeed('objects')`: this sound is mixed into the bed. */
  setBedded(index: number): void {
    this.wasm.sl_set_bedded(index);
  }

  setFeed(feed: Feed): void {
    this.wasm.sl_set_feed(FEEDS.indexOf(feed));
  }

  /** The last block of one of the speaker setup’s channels, while the feed is not the ears. */
  feed(channel: number): Float32Array {
    return new Float32Array(this.wasm.memory.buffer, this.wasm.sl_feed(channel), BLOCK);
  }

  /** The last block of a placed sound by itself, while the feed is objects. */
  object(index: number, channel: number): Float32Array {
    return new Float32Array(this.wasm.memory.buffer, this.wasm.sl_object(index, channel), BLOCK);
  }

  /** Where that channel of an object is: azimuth, anticlockwise, and elevation, in degrees. */
  objectPlace(index: number, channel: number): Float32Array {
    return new Float32Array(this.wasm.memory.buffer, this.wasm.sl_object_place(index, channel), 6);
  }

  setLayout(layout: Layout): void {
    this.wasm.sl_set_layout(LAYOUTS.indexOf(layout));
  }

  setSource(index: number, channels: number, s: SourceSettings): void {
    this.wasm.sl_set_source(
      index, channels, s.azimuth * RADIANS, s.elevation * RADIANS, s.distance,
      s.width * RADIANS, s.gain, MODES.indexOf(s.mode), s.lockLevel ? 1 : 0, s.room,
    );
    const count = s.sends?.length ?? 0;
    for (let i = 0; i < count; i++) this.sendBuffer[i] = s.sends![i]!;
    this.wasm.sl_set_sends(index, s.bass ?? 0, count);
    const b = s.box;
    // Further than the room is across, so that snap finds a speaker from anywhere.
    this.wasm.sl_set_box(index, b ? 1 : 0, b?.size ?? 0, b?.snap ? 4 : -1, b ? ZONES.indexOf(b.zones) : 0);
    this.wasm.sl_set_room_parts(index, s.parts?.[0] ?? 1, s.parts?.[1] ?? 1);
    const body = s.body;
    this.wasm.sl_set_body(
      index, (body?.facing ?? 0) * RADIANS, (body?.opening ?? 360) * RADIANS, body?.muffle ?? 0,
      body?.doppler ? 1 : 0, body?.near ? 1 : 0,
    );
  }

  removeSource(index: number): void {
    this.wasm.sl_remove_source(index);
  }

  setEffects(index: number, effects: readonly Effect[]): void {
    // A plain loop, because automation calls this on the audio thread.
    for (let i = 0; i < effects.length; i++) {
      const effect = effects[i]!;
      const at = i * (2 + PARAMS);
      this.effectBuffer[at] = FX.indexOf(effect.type);
      this.effectBuffer[at + 1] = effect.on ? 1 : 0;
      for (let k = 0; k < PARAMS; k++) this.effectBuffer[at + 2 + k] = effect.p[k] ?? 0;
    }
    this.wasm.sl_set_effects(index, effects.length);
  }

  /** The space the sounds are in (environments.ts), or null for the measured room. */
  setEnvironment(space: readonly number[] | null): void {
    // A plain loop, because this is called on the audio thread.
    for (let k = 0; space && k < ENVIRONMENT; k++) this.environmentView[k] = space[k] ?? 0;
    this.wasm.sl_set_environment(space ? 1 : 0);
  }

  setReverb(r: Reverb): void {
    this.wasm.sl_set_reverb(r.seconds, r.damping, r.predelayMs);
  }

  /** A space return's Harmattan and the gain on what is sent to it. */
  setSpace(slot: number, p: readonly number[], gain: number): void {
    for (let k = 0; k < HARMATTAN.engine; k++) this.spaceView[k] = p[k] ?? 0;
    this.wasm.sl_set_space(slot, gain);
  }

  removeSpace(slot: number): void {
    this.wasm.sl_remove_space(slot);
  }

  /**
   * Starts loading a room, channel by channel, into a space: 0 and 1 are the returns, 2 the
   * sound's own. Returns how many parts it goes in; null or an empty room drops the one there.
   */
  beginRoom(space: number, room: readonly Float32Array[] | null): number {
    return this.wasm.sl_room_begin(space, room?.[0]?.length ?? 0, room?.length ?? 0);
  }

  /** Takes one part of the room. Parts go in order, and it plays once all are in. */
  takeRoomPart(space: number, part: number, room: readonly Float32Array[]): void {
    const start = this.wasm.sl_room_part_start(space, part);
    const view = this.roomViews[space]!;
    for (let c = 0; c < room.length; c++) {
      const from = room[c]!;
      const n = Math.min(ROOM_CHUNK, from.length - start);
      for (let i = 0; i < n; i++) view[c * ROOM_CHUNK + i] = from[start + i]!;
    }
    this.wasm.sl_room_take(space, part);
  }

  setRoom(space: number, room: readonly Float32Array[] | null): void {
    const parts = this.beginRoom(space, room);
    for (let part = 0; part < parts; part++) this.takeRoomPart(space, part, room!);
  }

  setMaster(m: Master): void {
    this.wasm.sl_set_master(
      m.pushDb, m.ceilingDb, m.releaseMs, m.lookMs, m.punch, m.widthKept, m.style, m.on ? 1 : 0,
      m.width, m.lowsDb, m.airDb,
    );
  }

  /** The master screen's readings: see `Readings` in messages. */
  takeReadings(into: Float32Array): void {
    this.wasm.sl_take_readings();
    into.set(this.readings);
  }

  /** Each sound's highest sample since the last call, as a gain, then the reverb's. */
  takeLevels(into: Float32Array): void {
    this.wasm.sl_take_levels();
    into.set(this.levels);
  }

  /** Plays only what one band of a sound's Contour hears, or all of it again with -1. */
  contourListen(index: number, band: number): void {
    this.wasm.sl_contour_listen(index, band);
  }

  /**
   * What a plugin's face draws that only the engine knows: for a meter, the most the sound has
   * been turned down since last asked, in dB, and for Lagoon its cell's memory and slow release;
   * for Contour, see `contourRead`.
   */
  faceRead(index: number, fx: FxType, into: Float32Array): void {
    if (fx === 'contour') this.contourRead(index, into);
    else if (index >= 0) {
      this.wasm.sl_read_meter(index, FX.indexOf(fx));
      for (let i = 0; i < into.length && i < 3; i++) into[i] = this.meterView[i]!;
    }
  }

  /**
   * What went into and came out of a sound's Contour lately, and how far its bands' gains have
   * moved, CONTOUR_VALUES numbers in all. The sound asked about last is the one recorded.
   */
  contourRead(index: number, into: Float32Array): void {
    if (index !== this.tapped) this.wasm.sl_contour_tap((this.tapped = index));
    if (index < 0) return;
    this.wasm.sl_contour_read();
    into.set(this.contourValues);
  }

  /** Export uses the finer setting of the effects that have one. */
  setHighQuality(on: boolean): void {
    this.wasm.sl_set_high_quality(on ? 1 : 0);
  }

  /** Loudness of the output over the last 400 ms. */
  /** Which speaker channels are listened to, a bit each; `alone` leaves the room out. */
  listenTo(channels: number, alone: boolean): void {
    this.wasm.sl_listen_to(channels, alone ? 1 : 0);
  }

  /** Which way the head is turned, in degrees: yaw to the left, pitch up, roll right ear down. */
  setListener(yaw: number, pitch: number, roll: number): void {
    this.wasm.sl_set_listener(yaw * RADIANS, pitch * RADIANS, roll * RADIANS);
  }

  forgetLoudness(): void {
    this.wasm.sl_forget_loudness();
  }

  momentaryLufs(): number {
    return this.wasm.sl_momentary_lufs();
  }

  /** The highest true peak of the output since the last call, as a gain. */
  takeTruePeak(): number {
    return this.wasm.sl_take_true_peak();
  }

  setShortFilters(on: boolean): void {
    this.wasm.sl_set_short_filters(on ? 1 : 0);
  }

  reset(): void {
    this.wasm.sl_reset();
  }

  process(): void {
    this.wasm.sl_process();
  }

  /** A loudness meter fed from this engine's output, one processed block at a time. */
  /** Measures what a file is judged by: see engine/effects/meters/delivery.h. */
  delivery(): Delivery {
    const check = this.wasm.sl_check_new();
    return {
      add: (surround) => this.wasm.sl_check_add(check, surround ? 1 : 0),
      lufs: () => this.wasm.sl_check_lufs(check),
      peak: () => this.wasm.sl_check_peak(check),
      takePeak: () => this.wasm.sl_check_take(check),
    };
  }

  meter(): Meter {
    const meter = this.wasm.sl_meter_new();
    return {
      add: () => this.wasm.sl_meter_add_output(meter),
      restart: () => this.wasm.sl_meter_restart(meter),
      lufs: () => this.wasm.sl_meter_lufs(meter),
    };
  }
}
