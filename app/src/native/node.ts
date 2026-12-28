// Takes what the page would tell the audio thread (audio/messages.ts) and writes it as records
// for the native engine, doing what audio/worklet.ts does with each message.
import { Engine, RATE } from '../audio/engine.ts';
import { bandsOf, coefficients, preampDb, type Band, type Correction } from '../ears/filters.ts';
import { impulse, type Place } from '../ears/places.ts';
import type { FilterSet } from '../audio/filters.ts';
import type { ToWorklet } from '../audio/messages.ts';
import { FX } from '../effects.ts';
import type { Track } from '../project.ts';
import { bake, bakeKey, type Automated, type BakeJob } from './bake.ts';
import { Calls, OP, Writer } from './wire.ts';

export class Encoder {
  private readonly out = new Writer();
  private readonly engine: Engine;
  private state: Automated = { settings: [], effects: [], spaces: [], moves: [] };
  private tracks: Track[] = [];
  private sources = 0;
  private length = 0;
  /** Frames past the song's end that lanes and movements are still wanted for, in a render. */
  tail = 0;
  private tilt = 0;
  private generation = 0;
  /** Set when something a lane reads or writes has changed. */
  private stale = false;
  /** What the engine's timeline was last made from, and the making of a newer one. */
  private baked = '';
  private baking = 0;
  private jobs = 0;
  /** Play, held back until the timeline it needs has arrived. */
  private playing = false;
  /** The last of each setting sent that is often sent again unchanged. */
  private readonly same = new Map<string, string>();

  private readonly filters: FilterSet;
  private readonly send: (bytes: Uint8Array<ArrayBuffer>) => void;
  /** Makes a timeline elsewhere and calls back once it has been sent. */
  private readonly baker: ((job: BakeJob, done: () => void) => void) | undefined;

  constructor(filters: FilterSet, send: (bytes: Uint8Array<ArrayBuffer>) => void, baker?: (job: BakeJob, done: () => void) => void) {
    this.filters = filters;
    this.send = send;
    this.baker = baker;
    this.engine = new Engine(new Calls(this.out).exports(), filters);
    this.flush();
  }

  /** The tracks of the song about to be loaded or changed, which the reader is told. */
  setTracks(tracks: Track[]): void {
    this.tracks = tracks;
  }

  post(message: ToWorklet): void {
    const { engine, out, state } = this;
    if (message.type === 'load' || message.type === 'clips') {
      this.same.clear();
      this.baked = '';
    } else if (message.type === 'layout' || message.type === 'environment' || message.type === 'master') {
      const text = JSON.stringify(message);
      if (this.same.get(message.type) === text) return;
      this.same.set(message.type, text);
    }
    switch (message.type) {
      case 'load':
        this.sources = 0;
        this.length = message.length;
        this.generation = message.generation;
        this.state = { settings: [], effects: [], spaces: state.spaces, moves: [] };
        out.record(OP.load, () => this.writeSong());
        break;
      case 'clips':
        this.length = message.length;
        this.generation = message.generation;
        out.record(OP.clips, () => this.writeSong());
        this.stale = true;
        break;
      case 'sources': {
        const n = Math.min(message.settings.length, this.tracks.length);
        for (let i = 0; i < n; i++) engine.setSource(i, this.tracks[i]!.channels, message.settings[i]!);
        for (let i = n; i < this.sources; i++) engine.removeSource(i);
        this.sources = n;
        this.state = { ...state, settings: message.settings.slice(0, n) };
        this.stale = true;
        break;
      }
      case 'path':
        if (message.index < this.tracks.length) engine.setPath(message.index, message.packed, message.through);
        break;
      case 'effects': {
        if (message.index < this.tracks.length) engine.setEffects(message.index, message.effects);
        const effects = [...state.effects];
        effects[message.index] = message.effects;
        this.state = { ...state, effects };
        this.stale = true;
        break;
      }
      case 'automation':
        this.state = { ...state, moves: message.moves };
        this.stale = true;
        break;
      case 'room': {
        const { space, channels } = message;
        const frames = channels?.[0]?.length ?? 0;
        out.record(OP.room, () => {
          out.int(space).int(frames).int(channels?.length ?? 0);
          for (const c of channels ?? []) out.raw(c);
        });
        break;
      }
      case 'master':
        engine.setReverb(message.reverb);
        message.spaces.forEach((space, slot) => (space ? engine.setSpace(slot, space.p, space.gain) : engine.removeSpace(slot)));
        engine.setMaster(message.master);
        this.state = { ...state, spaces: message.spaces };
        this.stale = true;
        break;
      case 'layout':
        engine.setLayout(message.layout);
        break;
      case 'environment':
        engine.setEnvironment(message.space);
        break;
      case 'head':
        engine.setHead(message.head);
        break;
      case 'short':
        engine.setShortFilters(message.on);
        break;
      case 'listen':
        engine.contourListen(message.index, message.band);
        break;
      case 'speakers':
        engine.listenTo(message.channels, message.alone);
        break;
      case 'listener':
        engine.setListener(message.yaw, message.pitch, message.roll);
        break;
      case 'dither':
        out.record(OP.dither, () => out.int(message.on ? 1 : 0));
        break;
      case 'loudness-again':
        engine.forgetLoudness();
        break;
      case 'play':
        if (this.baking) this.playing = true;
        else out.record(OP.play);
        break;
      case 'pause':
        this.playing = false;
        out.record(OP.pause);
        break;
      case 'seek':
        out.record(OP.seek, () => out.double(message.frame));
        break;
      case 'loop':
        out.record(OP.loop, () => out.double(message.from).double(message.to).int(message.on ? 1 : 0));
        break;
      case 'level':
        out.record(OP.level, () => out.int(message.level));
        break;
      case 'tilt':
        this.tilt = message.value;
        break;
      case 'draw':
        out.record(OP.draw, () => out.int(message.index).int(FX.indexOf(message.fx)));
        break;
      // The reader, the late tail's worker and the clock are the browser's own.
    }
    this.flush();
  }

  /** The headphone correction and the place the mix is heard in, `db` to start its level from. */
  hearing(correction: Correction, place: Place | null, db: number): void {
    const out = this.out;
    const bands = (list: readonly Band[]) => {
      out.int(list.length);
      for (const band of list) {
        const [b, a] = coefficients(band, RATE);
        for (const v of [b[0]!, b[1]!, b[2]!, a[1]!, a[2]!]) out.float(v / a[0]!);
      }
    };
    out.record(OP.hearing, () => {
      const own = bandsOf(correction);
      out.float(own.length ? 10 ** (preampDb(correction, RATE) / 20) : 1);
      bands(own);
      out.int(place?.mono ? 1 : 0);
      bands(place?.bands ?? []);
      const ir = place && impulse(place, RATE);
      out.int(ir ? ir[0]!.length : 0);
      for (const channel of ir ?? []) out.raw(channel);
      out.float(10 ** (db / 20));
    });
    this.flush();
  }

  /** Feeds that many loudspeakers in place of the two ears; 2 or fewer for headphones. */
  outputs(channels: number): void {
    this.out.record(OP.outputs, () => this.out.int(channels));
  }

  speakerTrim(channel: number, t: { delayMs: number; gainDb: number; lowDb: number; midDb: number; highDb: number }): void {
    this.out.record(OP.speakerTrim, () =>
      this.out.int(channel).float(t.delayMs).float(t.gainDb).float(t.lowDb).float(t.midDb).float(t.highDb),
    );
  }

  speakerCheck(channel: number): void {
    this.out.record(OP.speakerCheck, () => this.out.int(channel));
  }

  monitor(gain: number, mono: boolean): void {
    this.out.record(OP.monitor, () => this.out.float(gain).int(mono ? 1 : 0));
    this.flush();
  }

  /** A stretch of sound of its own, on top of whatever plays. */
  once(left: Float32Array, right: Float32Array): void {
    this.out.record(OP.once, () => this.out.int(left.length).raw(left).raw(right));
    this.flush();
  }

  /** Works the lanes out again if anything they depend on has changed since the last time. */
  settle(): void {
    if (!this.stale) return;
    this.stale = false;
    const job: BakeJob = { state: this.state, channels: this.tracks.map((t) => t.channels), length: this.length + this.tail, tilt: this.tilt };
    const key = bakeKey(job);
    if (key === this.baked) return;
    this.baked = key;
    if (!this.baker) return this.send(bake(job.state, job.channels, job.length, this.filters, job.tilt));
    const id = (this.baking = ++this.jobs);
    this.baker(job, () => {
      // A newer one is on its way, and play waits for that.
      if (id !== this.baking) return;
      this.baking = 0;
      if (this.playing) this.out.record(OP.play);
      this.playing = false;
      this.flush();
    });
  }

  private writeSong(): void {
    const out = this.out;
    out.int(this.generation).int(this.tracks.length).double(this.length);
    for (const track of this.tracks) {
      out.int(track.channels).int(track.clips.length);
      for (const c of track.clips) {
        out.text(c.audio);
        for (const v of [c.start, c.offset, c.length, c.gain, c.fadeIn, c.fadeOut]) out.double(v);
      }
    }
  }

  private flush(): void {
    if (this.out.length) this.send(this.out.take());
  }
}
