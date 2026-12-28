// The whole engine runs here, on the audio thread. process() reads no files, waits for
// nothing and creates no objects, apart from the short messages it sends now and then and the
// copies it makes when the song's settings change.
import { Automator } from '../automation.ts';
import { CHUNK, endOf, fillInputs, type Chunk, type Loop } from './chunks.ts';
import { BlockTimer } from './block-timer.ts';
import { summarise } from '../check/stats.ts';
import { BLOCK, Engine, LEVEL_SLOTS, READINGS, MAX_SOURCES } from './engine.ts';
import { WINDOW_BLOCKS } from './governor.ts';
import { LateReader } from './late.ts';
import type { FilterSet } from './filters.ts';
import type { FromWorklet, ReaderToWorklet, ToWorklet, WorkletToReader } from './messages.ts';

const FADE_STEP = BLOCK / 480;   // 10 ms in and out, so that play and pause never click

interface Slot {
  index: number;
  data: Chunk | null;
  /** Read before the clips last changed: played until its replacement arrives. */
  stale: boolean;
}

class EngineProcessor extends AudioWorkletProcessor {
  private readonly engine: Engine;
  private reader: MessagePort | null = null;
  private late: LateReader | null = null;
  private timer = new BlockTimer(null);
  private readonly automator = new Automator();
  /** Rooms still going into the engine, and the next part of each. */
  private readonly incoming: ({ channels: Float32Array[]; parts: number; next: number } | null)[] = [null, null, null];
  private readonly slots: Slot[] = [0, 1, 2].map(() => ({ index: -1, data: null, stale: false }));
  private channels: number[] = [];
  /** The numbers of the pieces needed next. */
  private readonly wanted = [0, 0, 0];
  /** How far ahead of the position each sound has been read, then how far ahead it is listened to. */
  private readonly fed = new Int32Array(2 * MAX_SOURCES);
  private sources = 0;
  private length = 0;
  private generation = 0;
  private position = 0;
  private seekTo = -1;
  private playing = false;
  private started = false;
  /** Kept and reused, so that turning the loop on creates nothing in `process`. */
  private readonly region: Loop = { from: 0, to: 0, wrapped: false };
  private loop: Loop | null = null;
  private fade = 0;
  private stalls = 0;
  private waiting = false;
  private blocks = 0;
  private readonly levels = new Float32Array(LEVEL_SLOTS);
  private readonly readings = new Float32Array(READINGS);
  private readonly find = (index: number): Chunk | null => {
    for (const slot of this.slots) if (slot.index === index) return slot.data;
    return null;
  };

  constructor(options: { processorOptions: { wasm: ArrayBuffer; filters: FilterSet } }) {
    super();
    const { wasm, filters } = options.processorOptions;
    this.engine = new Engine(new WebAssembly.Module(wasm), filters);
    this.port.onmessage = (event: MessageEvent<ToWorklet>) => this.receive(event.data);
  }

  private receive(message: ToWorklet) {
    switch (message.type) {
      case 'draw': {
        const { index, fx, buffer } = message;
        this.engine.faceRead(index, fx, buffer);
        this.port.postMessage({ type: 'drawn', index, fx, buffer } satisfies FromWorklet, [buffer.buffer]);
        break;
      }
      case 'listen':
        this.engine.contourListen(message.index, message.band);
        break;
      case 'speakers':
        this.engine.listenTo(message.channels, message.alone);
        break;
      case 'listener':
        this.engine.setListener(message.yaw, message.pitch, message.roll);
        break;
      case 'loudness-again':
        this.engine.forgetLoudness();
        break;
      case 'reader':
        this.reader = message.port;
        this.reader.onmessage = (event: MessageEvent<ReaderToWorklet>) => this.receiveChunk(event.data);
        break;
      case 'late':
        this.late = new LateReader(message.memory, this.engine.roomBus, this.engine.late);
        break;
      case 'clock':
        this.timer = new BlockTimer(message.memory);
        break;
      case 'level':
        this.engine.setHeadTaps(message.level >= 1 ? 128 : 256);
        this.engine.setShortTail(message.level >= 2);
        this.late?.setShort(message.level >= 2);
        break;
      case 'load':
        for (let i = 0; i < this.sources; i++) this.engine.removeSource(i);
        this.engine.reset();
        this.automator.clear();
        if (this.late) {
          this.engine.setLate(true);
          this.late.restart();
        }
        this.sources = 0;
        for (const slot of this.slots) this.release(slot);
        this.generation = message.generation;
        this.channels = message.channels;
        this.length = message.length;
        this.position = this.stalls = this.fade = 0;
        this.seekTo = -1;
        this.playing = false;
        this.loop = null;
        break;
      case 'clips':
        this.generation = message.generation;
        this.length = message.length;
        this.position = Math.min(this.position, Math.max(0, this.length - BLOCK));
        this.fed.fill(0);
        for (const slot of this.slots) {
          slot.stale = slot.index >= 0;
          if (slot.stale) this.need(slot.index);
        }
        break;
      case 'sources': {
        const n = Math.min(message.settings.length, this.channels.length);
        for (let i = 0; i < n; i++) this.engine.setSource(i, this.channels[i]!, message.settings[i]!);
        for (let i = n; i < this.sources; i++) this.engine.removeSource(i);
        this.sources = n;
        this.automator.setSettings(message.settings.slice(0, n));
        break;
      }
      case 'path':
        if (message.index < this.channels.length) this.engine.setPath(message.index, message.packed, message.through);
        break;
      case 'effects':
        if (message.index < this.channels.length) this.engine.setEffects(message.index, message.effects);
        this.automator.setEffects(message.index, message.effects);
        break;
      case 'automation':
        this.automator.setMoves(message.moves);
        break;
      case 'head':
        // Sent only while nothing plays: the engine takes memory to hold it.
        this.engine.setHead(message.head);
        break;
      case 'tilt':
        this.automator.tilt[0] = message.value;
        break;
      case 'room': {
        const parts = this.engine.beginRoom(message.space, message.channels);
        this.incoming[message.space] = parts ? { channels: message.channels!, parts, next: 0 } : null;
        break;
      }
      case 'master':
        this.engine.setReverb(message.reverb);
        this.automator.setSpaces(message.spaces, this.engine);
        this.engine.setMaster(message.master);
        break;
      case 'layout':
        this.engine.setLayout(message.layout);
        break;
      case 'environment':
        this.engine.setEnvironment(message.space);
        break;
      case 'play':
        this.playing = true;
        this.started = false;
        break;
      case 'pause':
        this.playing = false;
        break;
      case 'seek':
        this.seekTo = Math.max(0, Math.min(Math.floor(message.frame), this.length - 1));
        break;
      case 'loop': {
        const to = Math.min(message.to || this.length, this.length);
        this.region.from = Math.max(0, Math.min(message.from, to - BLOCK));
        this.region.to = to;
        this.region.wrapped = false;
        this.loop = message.on && to > BLOCK ? this.region : null;
        this.fed.fill(0);
        break;
      }
      case 'short':
        this.engine.setShortFilters(message.on);
        break;
    }
  }

  private receiveChunk(message: ReaderToWorklet) {
    const slot = this.slots.find((s) => s.index === message.index && (!s.data || s.stale));
    if (!slot || message.generation !== this.generation) return this.give(message.data);
    if (slot.data) this.give(slot.data);
    slot.data = message.data;
    slot.stale = false;
  }

  private need(index: number) {
    this.reader?.postMessage({ type: 'need', generation: this.generation, index } satisfies WorkletToReader);
  }

  private give(data: Chunk) {
    const buffers = data.map((d) => d.buffer as ArrayBuffer);
    this.reader?.postMessage({ type: 'recycle', buffers } satisfies WorkletToReader, buffers);
  }

  private release(slot: Slot) {
    if (slot.data) this.give(slot.data);
    slot.data = null;
    slot.index = -1;
    slot.stale = false;
  }

  /** Keeps the current piece and the next two that will be played on hand. */
  private request() {
    let stop = endOf(this.position, this.length, this.loop);
    let at = this.position;
    const wanted = this.wanted;
    for (let ahead = 0; ahead < wanted.length; ahead++) {
      wanted[ahead] = at < this.length ? Math.floor(at / CHUNK) : -1;
      if (at >= this.length) continue;
      at = (wanted[ahead]! + 1) * CHUNK;
      if (at < stop) continue;
      at = this.loop ? this.loop.from : this.length;
      if (this.loop) stop = this.loop.to;
    }
    for (let ahead = 0; ahead < wanted.length; ahead++) {
      const index = wanted[ahead]!;
      if (index < 0 || this.has(index)) continue;
      for (let s = 0; s < this.slots.length; s++) {
        const slot = this.slots[s]!;
        if (slot.index >= 0 && wanted.indexOf(slot.index) >= 0) continue;
        this.release(slot);
        slot.index = index;
        this.need(index);
        break;
      }
    }
  }

  private has(index: number): boolean {
    for (let s = 0; s < this.slots.length; s++) if (this.slots[s]!.index === index) return true;
    return false;
  }

  private silenceInputs() {
    // What comes next does not follow on, so sounds read ahead start that again.
    this.fed.fill(0);
    for (let s = 0; s < this.sources; s++) {
      this.engine.inputs[s]![0].fill(0);
      this.engine.inputs[s]![1].fill(0);
      this.engine.keys[s]![0].fill(0);
      this.engine.keys[s]![1].fill(0);
    }
  }

  private fillFromSong() {
    if (this.seekTo >= 0 && this.fade === 0) {
      this.position = this.seekTo;
      this.seekTo = -1;
      this.started = false;
      this.fed.fill(0);
      this.region.wrapped = false;
    }
    if (this.length === 0 || this.sources === 0) return this.silenceInputs();
    this.request();
    const target = this.playing && this.seekTo < 0 ? 1 : 0;
    this.waiting = false;
    if (target === 0 && this.fade === 0) return this.silenceInputs();
    if (!fillInputs(this.engine, this.channels, this.find, this.position, this.length, this.loop, this.fed)) {
      // The piece has not arrived. Waiting keeps every sound in step.
      if (this.started) this.stalls++;
      this.started = false;
      this.waiting = true;
      this.fade = 0;
      return this.silenceInputs();
    }
    this.started = true;
    // A song played from the very start comes out exactly as it is exported.
    const from = this.position === 0 && this.fade === 0 && target === 1 ? 1 : this.fade;
    const to = target === 1 ? Math.min(1, from + FADE_STEP) : Math.max(0, from - FADE_STEP);
    this.fade = to;
    if (from !== 1 || to !== 1) {
      for (let s = 0; s < this.sources; s++) {
        for (let c = 0; c < this.channels[s]!; c++) {
          const input = this.engine.inputs[s]![c]!;
          for (let i = 0; i < BLOCK; i++) input[i]! *= from + ((to - from) * (i + 1)) / BLOCK;
        }
      }
    }
    const end = endOf(this.position, this.length, this.loop);
    this.position += BLOCK;
    if (this.position >= end) {
      if (this.loop) {
        this.position = this.loop.from + ((this.position - end) % (this.loop.to - this.loop.from));
        this.loop.wrapped = true;
      } else {
        this.position = 0;
        this.playing = false;
        this.fade = 0;
        this.fed.fill(0);
        this.port.postMessage({ type: 'ended' } satisfies FromWorklet);
      }
    }
  }

  private measure(): void {
    this.timer.stop();
    if (this.timer.coarseCount < WINDOW_BLOCKS) return;
    const { coarseSum, coarseCount, timing } = this.timer;
    // Only a window timed nearly throughout says anything about its slowest blocks.
    const slow = timing.count > 0.8 * coarseCount ? summarise(timing).slowMs : null;
    this.port.postMessage({ type: 'load', load: { average: coarseSum / coarseCount, slow } } satisfies FromWorklet);
    this.timer.clear();
  }

  // Two parts a quantum, so that a room coming in costs a small part of the block.
  private takeRooms(): void {
    let left = 2;
    for (let space = 0; space < this.incoming.length && left; space++) {
      const room = this.incoming[space];
      if (!room) continue;
      for (; left && room.next < room.parts; left--) this.engine.takeRoomPart(space, room.next++, room.channels);
      if (room.next === room.parts) this.incoming[space] = null;
    }
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    // Paths and lanes are read at the song time of the block about to be filled.
    const time = this.seekTo >= 0 && this.fade === 0 ? this.seekTo : this.position;
    this.engine.setTime(time);
    this.automator.apply(this.engine, this.channels, time);
    this.takeRooms();
    if (this.playing) this.timer.start();
    this.fillFromSong();
    this.late?.before();
    this.engine.process();
    this.late?.after();
    if (this.playing) this.measure();
    const output = outputs[0]!;
    output[0]!.set(this.engine.left);
    output[1]!.set(this.engine.right);
    if (++this.blocks >= 16) {
      this.blocks = 0;
      this.engine.takeLevels(this.levels);
      this.engine.takeReadings(this.readings);
      this.port.postMessage({
        type: 'position',
        frame: this.seekTo >= 0 ? this.seekTo : this.position,
        playing: this.playing,
        waiting: this.waiting,
        stalls: this.stalls,
        lufs: this.engine.momentaryLufs(),
        truePeak: this.engine.takeTruePeak(),
        overflow: this.engine.overflow,
        levels: this.levels,
        readings: this.readings,
        lateMisses: this.late?.misses ?? -1,
      } satisfies FromWorklet);
    }
    return true;
  }
}

registerProcessor('engine', EngineProcessor);
