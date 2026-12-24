// The headphones' end of playback, after the engine and its meters: correction, and the place a
// mix is being heard in. Web Audio's own nodes do the work, and exports never pass through it.
import { bandsOf, coefficients, preampDb, type Band, type Correction } from './filters.ts';
import { impulse, type Place } from './places.ts';

/** The K weighting of ITU-R BS.1770 at 48 kHz, as two filters. */
const WEIGHTING: [number[], number[]][] = [
  [[1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585]],
  [[1, -2, 1], [1, -1.99004745483398, 0.99007225036621]],
];

/** The last level found for each place, which it starts from the next time. */
const found = new Map<string, number>();

/**
 * Holds `level` where it makes what comes out of the place as loud as what went in, going by all
 * that has played since the place was chosen, the last twenty seconds or so counting most. The
 * gain is never raised so far that the loudest sample heard would clip.
 */
function follow(context: AudioContext, dry: AudioNode, wet: AudioNode, level: GainNode, id: string): () => void {
  const nodes: AudioNode[] = [];
  const tap = (from: AudioNode, weighted: boolean) => {
    let last = from;
    if (weighted) {
      for (const [b, a] of WEIGHTING) {
        const next = context.createIIRFilter(b, a);
        last.connect(next);
        nodes.push(next);
        last = next;
      }
    }
    // Each ear by itself, since an analyser would fold the two together.
    const split = context.createChannelSplitter(2);
    last.connect(split);
    nodes.push(split);
    return [0, 1].map((ear) => {
      const meter = context.createAnalyser();
      meter.fftSize = 16384;
      split.connect(meter, ear);
      nodes.push(meter);
      return meter;
    });
  };
  const meters = [tap(dry, true), tap(wet, true)];
  const peaks = tap(wet, false);
  const window = new Float32Array(16384);
  const read = (meter: AnalyserNode) => {
    meter.getFloatTimeDomainData(window);
    return window;
  };
  const power = [0, 0];
  let peak = 0;
  const keep = Math.exp(-window.length / context.sampleRate / 20);
  const timer = setInterval(() => {
    if (context.state !== 'running') return;
    const now = meters.map((pair) => pair.reduce((sum, meter) => sum + read(meter).reduce((s, v) => s + v * v, 0), 0));
    // Silence, and the tail after a stop, say nothing about the level.
    if (now[0]! / (2 * window.length) < 1e-6) return;
    for (const meter of peaks) for (const v of read(meter)) peak = Math.max(peak, Math.abs(v));
    now.forEach((p, i) => (power[i] = power[i]! * keep + p));
    if (!power[1]) return;
    const db = Math.min(10 * Math.log10(power[0]! / power[1]), -20 * Math.log10(Math.max(peak, 1e-6) / 0.98));
    found.set(id, db);
    level.gain.setTargetAtTime(10 ** (db / 20), context.currentTime, 0.3);
  }, (1000 * window.length) / context.sampleRate);
  return () => {
    clearInterval(timer);
    for (const node of nodes) node.disconnect();
  };
}

/** Joins the nodes for a set of bands and a place between `from` and `to`; returns how to undo it. */
function chain(context: BaseAudioContext, from: AudioNode, to: AudioNode, correction: Correction, place: Place | null, level: number): () => void {
  const nodes: AudioNode[] = [];
  let last = from;
  const then = <T extends AudioNode>(node: T): T => {
    last.connect(node);
    nodes.push(node);
    last = node;
    return node;
  };
  const gain = (db: number) => {
    const node = then(context.createGain());
    node.gain.value = 10 ** (db / 20);
    return node;
  };
  let unfollow = () => {};
  const filter = (band: Band) => {
    const [b, a] = coefficients(band, context.sampleRate);
    then(context.createIIRFilter(b, a));
  };
  if (bandsOf(correction).length) {
    gain(preampDb(correction, context.sampleRate));
    bandsOf(correction).forEach(filter);
  }
  if (place) {
    const dry = last;
    if (place.mono) {
      const fold = then(context.createGain());
      fold.channelCount = 1;
      fold.channelCountMode = 'explicit';
      // Back to two ears, which hear the same.
      const spread = then(context.createGain());
      spread.channelCount = 2;
      spread.channelCountMode = 'explicit';
    }
    place.bands.forEach(filter);
    const ir = impulse(place, context.sampleRate);
    if (ir) {
      const buffer = context.createBuffer(4, ir[0]!.length, context.sampleRate);
      ir.forEach((channel, i) => buffer.copyToChannel(channel as Float32Array<ArrayBuffer>, i));
      const room = context.createConvolver();
      room.normalize = false;
      room.buffer = buffer;
      then(room);
    }
    const wet = last;
    const out = gain(found.get(place.id) ?? level);
    // Offline there is no time to follow, and the level given stands.
    if ('suspend' in context && 'baseLatency' in context) unfollow = follow(context as AudioContext, dry, wet, out, place.id);
  }
  last.connect(to);
  const first = nodes[0] ?? to;
  return () => {
    unfollow();
    from.disconnect(first);
    for (const node of nodes) node.disconnect();
  };
}

/** The weighted power of pink noise after the place, rendered faster than it plays. */
async function loudness(place: Place | null): Promise<number> {
  const rate = 48000, frames = 3 * rate;
  const context = new OfflineAudioContext(2, frames, rate);
  const buffer = context.createBuffer(2, frames, rate);
  let seed = 1;
  for (let c = 0; c < 2; c++) {
    const x = buffer.getChannelData(c);
    // Paul Kellet's filter for pink noise.
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < frames; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const white = seed / 0x80000000 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      x[i] = 0.05 * (b0 + b1 + b2 + white * 0.1848);
    }
  }
  const source = context.createBufferSource();
  source.buffer = buffer;
  let last: AudioNode = context.createGain();
  chain(context, source, last, { on: false, bass: 0, middle: 0, treble: 0, file: null }, place, 0);
  for (const [b, a] of WEIGHTING) last = last.connect(context.createIIRFilter(b, a));
  last.connect(context.destination);
  source.start();
  const out = await context.startRendering();
  let power = 0;
  // The first second is left for the room to fill.
  for (let c = 0; c < 2; c++) for (const v of out.getChannelData(c).subarray(rate)) power += v * v;
  return power;
}

const levels = new Map<string, number>();

/** The dB that brings a place to the loudness of the mix as it is. */
export async function matchDb(place: Place): Promise<number> {
  let db = levels.get(place.id);
  if (db === undefined) {
    db = 10 * Math.log10((await loudness(null)) / (await loudness(place)));
    levels.set(place.id, db);
  }
  return db;
}

export { chain };
