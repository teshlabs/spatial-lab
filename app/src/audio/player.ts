// The page's side of playback: owns the audio context, the audio thread and the reader.
import type { Project } from '../project.ts';
import { pack } from '../motion.ts';
import { songFrames, sourceSettings } from '../project.ts';
import { loadSettings } from '../settings.ts';
import { engineAssets } from './assets.ts';
import { RATE } from './engine.ts';
import type { FromReader, FromWorklet, ToReader, ToWorklet } from './messages.ts';
import workletUrl from './worklet.ts?worker&url';

export interface Transport {
  frame: number;
  playing: boolean;
  waiting: boolean;
  stalls: number;
  /** Highest output sample since the last report, in dB. */
  peakDb: number;
}

export class Player {
  private context: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private analyser: AnalyserNode | null = null;
  private starting: Promise<void> | null = null;
  private reader = new Worker(new URL('./reader.worker.ts', import.meta.url), { type: 'module' });
  private generation = 0;
  private samples = new Float32Array(2048);
  private idle: ReturnType<typeof setTimeout> | undefined;
  private superseded: () => void = () => {};
  /** What the audio thread was last told, so unchanged paths are not sent on every touch. */
  private sentPaths: string[] = [];
  private lastFrame = { frame: 0, at: 0, running: false };

  onTransport: (t: Transport) => void = () => {};
  onError: (reason: string) => void = () => {};

  private start(): Promise<void> {
    this.starting ??= (async () => {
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
      this.reader.postMessage({ type: 'port', port: channel.port2 } satisfies ToReader, [channel.port2]);
      const analyser = context.createAnalyser();
      analyser.fftSize = this.samples.length;
      node.connect(analyser).connect(context.destination);
      this.context = context;
      this.node = node;
      this.analyser = analyser;
    })();
    this.starting.catch(() => (this.starting = null));
    return this.starting;
  }

  private send(message: ToWorklet) {
    this.node?.port.postMessage(message);
  }

  private fromWorklet(message: FromWorklet) {
    if (message.type !== 'position') return;
    this.analyser!.getFloatTimeDomainData(this.samples);
    let peak = 0;
    for (const v of this.samples) peak = Math.max(peak, Math.abs(v));
    this.lastFrame = { frame: message.frame, at: performance.now(), running: message.playing && !message.waiting };
    this.onTransport({ ...message, peakDb: 20 * Math.log10(Math.max(peak, 1e-6)) });
  }

  async load(project: Project): Promise<void> {
    await this.start();
    const generation = ++this.generation;
    await new Promise<void>((resolve, reject) => {
      this.superseded();
      this.superseded = resolve;
      this.reader.onmessage = (event: MessageEvent<FromReader>) => {
        if (event.data.type === 'failed') {
          this.onError(event.data.reason);
          reject(new Error(event.data.reason));
        } else if (event.data.generation === generation) resolve();
      };
      this.reader.postMessage({
        type: 'load',
        generation,
        projectId: project.id,
        sounds: project.sounds.map(({ id, channels, frames }) => ({ id, channels, frames })),
      } satisfies ToReader);
    });
    if (generation !== this.generation) return;
    this.send({ type: 'short', on: loadSettings().shortFilters });
    this.sentPaths = [];
    this.lastFrame = { frame: 0, at: 0, running: false };
    this.send({ type: 'load', generation, channels: project.sounds.map((s) => s.channels), length: songFrames(project) });
    this.apply(project);
  }

  /** Sends the current settings of every sound. Cheap enough to call on every touch. */
  apply(project: Project): void {
    this.send({ type: 'sources', settings: sourceSettings(project) });
    this.send({ type: 'layout', layout: project.layout });
    project.sounds.forEach((sound, index) => {
      const packed = pack(sound.motion ?? []);
      const key = packed.join();
      if ((this.sentPaths[index] ?? '') === key) return;
      this.sentPaths[index] = key;
      this.send({ type: 'path', index, packed });
    });
  }

  /** The frame being heard right now, for drawing and for timing a recorded movement. */
  heardFrame(): number {
    const { frame, at, running } = this.lastFrame;
    if (!running) return frame;
    const delay = (this.context?.outputLatency ?? 0) + (this.context?.baseLatency ?? 0);
    return Math.max(0, frame + Math.min(0.1, (performance.now() - at) / 1000) * RATE - delay * RATE);
  }

  async play(): Promise<void> {
    clearTimeout(this.idle);
    await this.context?.resume();
    this.send({ type: 'play' });
  }

  pause(): void {
    this.send({ type: 'pause' });
    // Let the tails ring out, then stop the audio thread to save the battery.
    clearTimeout(this.idle);
    this.idle = setTimeout(() => void this.context?.suspend(), 3000);
  }

  seek(frame: number): void {
    this.send({ type: 'seek', frame });
  }

  stop(): void {
    this.pause();
    this.seek(0);
  }
}
