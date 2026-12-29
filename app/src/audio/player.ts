// The page's side of playback: owns the audio context, the audio thread and the reader.
import type { SpeakerTrim } from '../control/speaker-out.ts';
import { chain } from '../ears/monitor.ts';
import { NO_CORRECTION, type Correction } from '../ears/filters.ts';
import type { Place } from '../ears/places.ts';
import type { HeadFilters } from './filters.ts';
import { followed } from '../follow.ts';
import { bridge, nativeAudio } from '../native/device.ts';
import { Held } from './held.ts';
import type { Encoder } from '../native/node.ts';
import type { FxType, RoomRef } from '../effects.ts';
import { pack } from '../motion.ts';
import { render, songFrames, tracks, type Project, type Side } from '../project.ts';
import { loadSettings } from '../settings.ts';
import { engineAssets } from './assets.ts';
import { BLOCK, RATE } from './engine.ts';
import { BUDGET_MS, judgeLoad, LEVELS, WINDOW_BLOCKS, type Load } from './governor.ts';
import type { ClockRun } from '../check/clock.worker.ts';
import { startLate } from './start-late.ts';
import type { FromReader, FromWorklet, ToReader, ToWorklet } from './messages.ts';
import { readRoom } from './rooms.ts';
import workletUrl from './worklet.ts?worker&url';

export interface Transport {
  frame: number;
  playing: boolean;
  waiting: boolean;
  stalls: number;
  /** Points going through the shared field because every voice is taken. */
  overflow: number;
  /**
   * Each sound's highest sample since the last report, as a gain, in the order of the sounds,
   * and at `RETURN_LEVEL` what the reverb gave back.
   */
  levels: Float32Array;
  /** The master readings, laid out as READINGS says. */
  readings: Float32Array;
  /** Times the room's late tail was not ready, or -1 while the audio thread does it all itself. */
  lateMisses: number;
  /** Highest output sample since the last report, in dB. */
  peakDb: number;
  /** The same for each ear, left then right. */
  ears: [number, number];
  /** Times the sound has actually broken up since it was last started. */
  dropped: number;
  /** As the Android engine counts them, since its output was opened. */
  drops?: number;
  /** Loudness over the last 400 ms, and highest true peak since the last report, in dB. */
  lufs: number;
  truePeak: number;
}

export const STOPPED: Transport = {
  frame: 0, playing: false, waiting: false, stalls: 0, overflow: 0, lateMisses: -1, dropped: 0,
  peakDb: -120, ears: [-120, -120], lufs: -Infinity, truePeak: -120, levels: new Float32Array(),
  readings: new Float32Array(),
};

/** Bins in the spectrum of what is playing, up to half the sample rate. */
export const SPECTRUM = 4096;

export class Player {
  private context: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private analyser: AnalyserNode | null = null;
  private sides: AnalyserNode[] = [];
  private starting: Promise<void> | null = null;
  private reader = bridge() ? null : new Worker(new URL('./reader.worker.ts', import.meta.url), { type: 'module' });
  /** The Android app's own engine, in place of the audio thread; see native/device.ts. */
  private native: Encoder | null = null;
  private generation = 0;
  private samples = new Float32Array(2048);
  private held = new Held();
  private monitor: GainNode | null = null;
  private speakerCut = { channels: -1, alone: false };
  private headphones = { gain: 1, mono: false };
  private hearing: { correction: Correction; place: Place | null; db: number } = { correction: NO_CORRECTION, place: null, db: 0 };
  private unhear: () => void = () => {};
  private idle: ReturnType<typeof setTimeout> | undefined;
  private loading: Promise<void> = Promise.resolve();
  private wanted = false;
  /**
   * The press the audio thread has not caught up with. A report it sent just before a press
   * arrives just after, and would undo what the screen shows. `since` is when it was told.
   */
  private pressed: { playing: boolean; since: number } | null = null;
  private level = 0;
  private clock: SharedArrayBuffer | null = null;
  private clockWorker: Worker | null = null;
  private timeAgain = 0;
  private superseded: () => void = () => {};
  /** What the audio thread was last told, so unchanged paths are not sent on every touch. */
  private sentPaths: string[] = [];
  private sentEffects: string[] = [];
  private sentLanes = '[]';
  private sentLoop = '';
  /** The loaded room each space was last given. The engine keeps them from song to song. */
  private readonly sentRooms = ['', '', ''];
  /** The song and the channels of its sounds that the audio thread was last set up for. */
  private loaded = '';
  private sought: { frame: number; since: number } | null = null;
  private lastFrame = { frame: 0, at: 0, running: false };

  onTransport: (t: Transport) => void = () => {};
  /** How far playback has stepped down to keep up: an index into the governor's LEVELS. */
  onLevel: (level: number) => void = () => {};
  onError: (reason: string) => void = () => {};

  private start(): Promise<void> {
    this.starting ??= (async () => {
      if (bridge()) return this.startNative();
      const context = new AudioContext({ sampleRate: RATE, latencyHint: 'balanced' });
      const [{ wasm, filters }] = await Promise.all([engineAssets(), context.audioWorklet.addModule(workletUrl)]);
      const node = new AudioWorkletNode(context, 'engine', {
        numberOfInputs: 0,
        outputChannelCount: [2],
        processorOptions: { wasm, filters },
      });
      node.onprocessorerror = () => this.onError('the audio engine stopped');
      node.port.onmessage = (event: MessageEvent<FromWorklet>) => this.fromWorklet(event.data);
      const channel = new MessageChannel();
      node.port.postMessage({ type: 'reader', port: channel.port1 } satisfies ToWorklet, [channel.port1]);
      const late = await startLate(wasm, filters);
      if (late) node.port.postMessage({ type: 'late', memory: late.memory } satisfies ToWorklet);
      if (self.crossOriginIsolated) {
        this.clock = new SharedArrayBuffer(8);
        node.port.postMessage({ type: 'clock', memory: this.clock } satisfies ToWorklet);
      }
      this.reader!.postMessage({ type: 'port', port: channel.port2 } satisfies ToReader, [channel.port2]);
      const analyser = context.createAnalyser();
      analyser.fftSize = SPECTRUM * 2;
      // The headphones' own level and mono come last, so that meters and exports never see them.
      const monitor = context.createGain();
      monitor.channelCountMode = 'explicit';
      node.connect(analyser);
      monitor.connect(context.destination);
      this.monitor = monitor;
      this.analyser = analyser;
      this.context = context;
      this.applyHearing();
      this.applyMonitor();
      const split = context.createChannelSplitter(2);
      node.connect(split);
      this.sides = [0, 1].map((ear) => {
        const meter = context.createAnalyser();
        meter.fftSize = this.samples.length;
        split.connect(meter, ear);
        return meter;
      });
      this.node = node;
    })();
    this.starting.catch(() => (this.starting = null));
    return this.starting;
  }

  private async startNative(): Promise<void> {
    const { filters } = await engineAssets();
    const device = nativeAudio(bridge()!, filters);
    device.node.port.onmessage = (event) => this.fromWorklet(event.data);
    // Each stands in for the part of the browser's graph that the rest of this class uses.
    this.node = device.node as unknown as AudioWorkletNode;
    this.reader = device.reader as unknown as Worker;
    this.analyser = device.analyser as unknown as AnalyserNode;
    this.sides = device.sides as unknown as AnalyserNode[];
    this.context = device.context as unknown as AudioContext;
    this.native = device.encoder;
    this.applyHearing();
    this.applyMonitor();
  }

  /** The headphone correction, and the place the mix is heard in, `db` bringing it to level. */
  setHearing(correction: Correction, place: Place | null, db: number): void {
    this.hearing = { correction, place, db };
    this.applyHearing();
  }

  private applyHearing(): void {
    if (this.native) return this.native.hearing(this.hearing.correction, this.hearing.place, this.hearing.db);
    if (!this.monitor) return;
    this.unhear();
    const { correction, place, db } = this.hearing;
    this.unhear = chain(this.context!, this.analyser!, this.monitor, correction, place, db);
  }

  /** A stretch of sound of its own, corrected like the rest but heard in no place and never in mono. */
  async playOnce(ears: [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>]): Promise<void> {
    await this.start();
    const context = this.context!;
    clearTimeout(this.idle);
    await context.resume();
    if (this.native) {
      const corrected = await correct(ears, this.hearing.correction);
      this.native.once(corrected[0], corrected[1]);
      if (!this.wanted) this.rest();
      return;
    }
    const buffer = context.createBuffer(2, ears[0].length, RATE);
    ears.forEach((ear, i) => buffer.copyToChannel(ear, i));
    const source = context.createBufferSource();
    source.buffer = buffer;
    const undo = chain(context, source, context.destination, this.hearing.correction, null, 0);
    source.onended = () => {
      undo();
      if (!this.wanted) this.rest();
    };
    source.start();
  }

  /** Changes the head playback hears with. It stops first, since taking a head takes time. */
  setHead(head: HeadFilters): void {
    this.pause();
    this.send({ type: 'head', head });
  }

  setMonitor(gain: number, mono: boolean): void {
    this.headphones = { gain, mono };
    this.applyMonitor();
  }

  private applyMonitor(): void {
    this.native?.monitor(this.headphones.gain, this.headphones.mono);
    const node = this.monitor;
    if (!node) return;
    // One channel in explicit mode folds the two ears together, and both ears then hear it.
    node.channelCount = this.headphones.mono ? 1 : 2;
    node.gain.setTargetAtTime(this.headphones.gain, node.context.currentTime, 0.015);
  }

  /** Browsers let sound start only from a touch or a key, so the first one does it. */
  wake(): void {
    this.start()
      .then(() => this.context?.resume())
      .then(() => {
        if (!this.wanted) this.rest();
      })
      // Loading a song starts it again and reports what is wrong.
      .catch(() => {});
  }

  /** Lets the tails ring out, then stops the audio thread to save the battery. */
  private rest(): void {
    clearTimeout(this.idle);
    this.idle = setTimeout(() => void this.context?.suspend(), 3000);
  }

  /** Where the answer to `draw` goes. */
  private drawn: ((index: number, buffer: Float32Array, fx: FxType) => void) | null = null;

  /**
   * Asks what a sound's plugin is doing, filling the buffer and handing it back; index -1 ends
   * it. Nothing comes back before sound has been started.
   */
  draw(index: number, fx: FxType, buffer: Float32Array, done: (index: number, buffer: Float32Array, fx: FxType) => void): boolean {
    if (!this.node) return false;
    this.drawn = done;
    this.node.port.postMessage({ type: 'draw', index, fx, buffer } satisfies ToWorklet, [buffer.buffer]);
    return true;
  }

  /** Which speakers are heard, on headphones only; a render has them all. */
  speakers(channels: number, alone: boolean): void {
    this.speakerCut = { channels, alone };
    this.send({ type: 'speakers', channels, alone });
  }

  /** The Android app's loudspeaker feed; see NativeNode. */
  outputs(channels: number): void {
    this.native?.outputs(channels);
  }

  speakerTrim(channel: number, trim: SpeakerTrim): void {
    this.native?.speakerTrim(channel, trim);
  }

  speakerCheck(channel: number): void {
    this.native?.speakerCheck(channel);
  }

  listener(yaw: number, pitch: number, roll: number): void {
    this.send({ type: 'listener', yaw, pitch, roll });
  }

  loudnessAgain(): void {
    this.send({ type: 'loudness-again' });
  }

  listen(index: number, band: number): void {
    // Heard while stopped too, as a tail or a held note would be.
    this.send({ type: 'listen', index, band });
  }

  private send(message: ToWorklet) {
    this.node?.port.postMessage(message);
  }

  /** What a block has taken to make over the last window, or null before the first. */
  lastLoad: Load | null = null;

  private keepUp(load: Load) {
    this.lastLoad = load;
    const next = judgeLoad(load, this.clock !== null);
    if (next === 'time it' && performance.now() >= this.timeAgain) {
      // The clock runs long enough to cover the window now starting. One found to be fine is
      // not timed again for a while, to leave the battery alone.
      this.timeAgain = performance.now() + 60000;
      this.clockWorker ??= new Worker(new URL('../check/clock.worker.ts', import.meta.url), { type: 'module' });
      this.clockWorker.postMessage({ memory: this.clock!, onMs: (WINDOW_BLOCKS * 1000 * BLOCK) / RATE + 1000, offMs: 0 } satisfies ClockRun);
    } else if (next === 'down') {
      this.timeAgain = 0;
      this.setLevel(Math.min(LEVELS.length - 1, this.level + 1));
    }
  }

  private setLevel(level: number) {
    if (level === this.level) return;
    this.level = level;
    this.send({ type: 'level', level });
    this.onLevel(level);
  }

  private dropsBefore = 0;
  /** When playback was last started or moved, after which a gap is to be expected. */
  private stirred = 0;

  /** The breaks heard since playback started. A start's own gap is not one. */
  private dropped(drops: number | undefined, playing: boolean): number {
    // A browser does not say; there, a block that takes longer than it lasts is the sign.
    if (drops === undefined) return playing && this.lastLoad && this.lastLoad.average > BUDGET_MS ? 1 : 0;
    const settling = performance.now() - this.stirred < 1500;
    if (!playing || settling || drops < this.dropsBefore) this.dropsBefore = drops;
    return drops - this.dropsBefore;
  }

  private fromWorklet(message: FromWorklet) {
    if (message.type === 'load') return this.keepUp(message.load);
    if (message.type === 'drawn') return this.drawn?.(message.index, message.buffer, message.fx);
    if (message.type !== 'position') return;
    const ears = this.sides.map((meter) => {
      meter.getFloatTimeDomainData(this.samples);
      let peak = 0;
      for (const v of this.samples) peak = Math.max(peak, Math.abs(v));
      return 20 * Math.log10(Math.max(peak, 1e-6));
    }) as [number, number];
    // Likewise a report from before a seek would put the playhead back where it was.
    const sought = this.sought;
    if (sought && (Math.abs(message.frame - sought.frame) < RATE || performance.now() - sought.since > 500)) this.sought = null;
    const frame = this.sought ? this.sought.frame : message.frame;
    this.lastFrame = { frame, at: performance.now(), running: message.playing && !message.waiting };
    const press = this.pressed;
    if (press && (message.playing === press.playing || performance.now() - press.since > 500)) this.pressed = null;
    // The Android engine has already held its meters back for the device's delay.
    if (!message.playing) this.held.clear();
    const delay = this.native ? 0 : 1000 * ((this.context?.outputLatency ?? 0) + (this.context?.baseLatency ?? 0));
    const heard = this.held.read({ ears, truePeak: 20 * Math.log10(Math.max(message.truePeak, 1e-6)) }, performance.now(), delay);
    const dropped = this.dropped(message.drops, message.playing);
    this.onTransport({
      ...message,
      dropped,
      frame,
      playing: this.pressed ? this.pressed.playing : message.playing,
      peakDb: Math.max(...heard.ears),
      ears: heard.ears,
      truePeak: heard.truePeak,
    });
  }

  /**
   * Gives the player the song's audio. True when it is the song it already had with the same
   * sounds, so that it is still where it was and still playing if it was.
   */
  load(project: Project): Promise<boolean> {
    const handed = this.hand(project);
    this.loading = handed.then(() => {});
    return handed;
  }

  private async hand(project: Project): Promise<boolean> {
    await this.start();
    const generation = ++this.generation;
    await new Promise<void>((resolve, reject) => {
      this.superseded();
      this.superseded = resolve;
      this.reader!.onmessage = (event: MessageEvent<FromReader>) => {
        if (event.data.type === 'failed') {
          this.onError(event.data.reason);
          reject(new Error(event.data.reason));
        } else if (event.data.generation === generation) resolve();
      };
      this.reader!.postMessage({
        type: 'load',
        generation,
        projectId: project.id,
        tracks: tracks(project),
      } satisfies ToReader);
    });
    if (generation !== this.generation) return false;
    const channels = tracks(project).map((s) => s.channels);
    const loaded = `${project.id}:${channels.join()}`;
    const length = songFrames(project);
    if (loaded === this.loaded) {
      this.send({ type: 'clips', generation, length });
      // The loop's end may have been the song's.
      this.sentLoop = '';
      return true;
    }
    this.loaded = loaded;
    this.send({ type: 'short', on: loadSettings().shortFilters });
    this.sentPaths = [];
    this.sentEffects = [];
    this.sentLanes = '[]';
    this.sentLoop = '';
    this.lastFrame = { frame: 0, at: 0, running: false };
    this.send({ type: 'load', generation, channels, length });
    return false;
  }

  private async sendRooms(projectId: string, rooms: readonly (RoomRef | null)[]): Promise<void> {
    for (const [space, ref] of rooms.entries()) {
      const id = ref?.id ?? '';
      if (this.sentRooms[space] === id) continue;
      this.sentRooms[space] = id;
      try {
        const channels = ref ? await readRoom(projectId, ref) : null;
        // A later choice may have overtaken this one while it was read.
        if (this.sentRooms[space] === id) this.send({ type: 'room', space, channels });
      } catch (error) {
        this.onError(`could not read the room ${ref!.name}: ${(error as Error).message}`);
      }
    }
  }

  /** How far the phone is tipped, for the cables that follow it. */
  tilt(value: number): void {
    this.send({ type: 'tilt', value });
  }

  /** Sends the current settings of every sound. Cheap enough to call on every touch. */
  apply(project: Project, side: Side, trimDb: number, held?: ReadonlySet<string>): void {
    const { layout, environment, settings, paths, through, effects, reverb, spaces, rooms, master, moves } = render(project, side, trimDb, held, followed(project));
    if (this.node) void this.sendRooms(project.id, rooms);
    const cables = (m: (typeof moves)[number]) => m.wires?.map((w) => [w.control, w.amount, w.signal.kind]);
    const lanes = JSON.stringify(moves.map((m) => [m.source, m.lanes, m.group, cables(m)]));
    // Effects a lane has been changing are sent again when the lanes change.
    if (lanes !== this.sentLanes) this.sentEffects = [];
    this.send({ type: 'sources', settings });
    this.send({ type: 'layout', layout });
    this.send({ type: 'environment', space: environment });
    this.send({ type: 'master', reverb, master, spaces });
    const loop = JSON.stringify(project.loop);
    // Only when it changes, since it makes sounds that are read ahead start that again.
    if (loop !== this.sentLoop) this.send({ type: 'loop', ...project.loop });
    this.sentLoop = loop;
    effects.forEach((list, index) => {
      const key = JSON.stringify(list);
      if ((this.sentEffects[index] ?? '[]') === key) return;
      this.sentEffects[index] = key;
      this.send({ type: 'effects', index, effects: list });
    });
    // Sent every time, for the levels the lanes work from; the audio thread copies only then.
    if (moves.length || this.sentLanes !== '[]') this.send({ type: 'automation', moves });
    this.sentLanes = lanes;
    paths.forEach((path, index) => {
      const packed = pack(path ?? []);
      const past = through[index] ?? false;
      const key = path?.length ? `${past},${packed.join()}` : '';
      if ((this.sentPaths[index] ?? '') === key) return;
      this.sentPaths[index] = key;
      this.send({ type: 'path', index, packed, through: past });
    });
  }

  /** The frame being heard right now, for drawing and for timing a recorded movement. */
  heardFrame(): number {
    const { frame, at, running } = this.lastFrame;
    if (!running) return frame;
    const delay = (this.context?.outputLatency ?? 0) + (this.context?.baseLatency ?? 0);
    return Math.max(0, frame + Math.min(0.1, (performance.now() - at) / 1000) * RATE - delay * RATE);
  }

  /** The level at each frequency of what is playing, in dB, for drawing. */
  spectrum(out: Float32Array<ArrayBuffer>): boolean {
    this.analyser?.getFloatFrequencyData(out);
    return !!this.analyser;
  }

  /** Starts once the song that is loading has reached the audio thread. */
  async play(): Promise<void> {
    this.wanted = true;
    this.pressed = { playing: true, since: Infinity };
    clearTimeout(this.idle);
    await this.loading.catch(() => {});
    if (!this.wanted) return;
    await this.context?.resume();
    // Paused while the context was waking: the pause stands.
    if (!this.wanted) return this.rest();
    this.pressed = { playing: true, since: performance.now() };
    this.stirred = performance.now();
    this.send({ type: 'play' });
  }

  pause(): void {
    this.wanted = false;
    this.pressed = { playing: false, since: performance.now() };
    this.setLevel(0);
    this.send({ type: 'pause' });
    this.rest();
  }

  seek(frame: number): void {
    this.sought = { frame, since: performance.now() };
    this.stirred = performance.now();
    this.send({ type: 'seek', frame });
  }

  stop(): void {
    // Whatever is loaded next starts afresh, with nothing left ringing.
    this.loaded = '';
    this.pause();
    this.seek(0);
  }
}

/** Two ears' worth of sound through the headphone correction, worked out without playing it. */
async function correct(ears: [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>], correction: Correction) {
  const context = new OfflineAudioContext(2, ears[0].length, RATE);
  const buffer = context.createBuffer(2, ears[0].length, RATE);
  ears.forEach((ear, i) => buffer.copyToChannel(ear, i));
  const source = context.createBufferSource();
  source.buffer = buffer;
  chain(context, source, context.destination, correction, null, 0);
  source.start();
  const out = await context.startRendering();
  return [out.getChannelData(0), out.getChannelData(1)] as const;
}
