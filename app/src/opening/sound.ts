// The opening sound, made here rather than recorded: a low swell, a chord whose notes come in
// one after another and travel round the head, and two bells, in a hall of seeded noise.

export const LENGTH = 4.2;
const RATE = 48000;

/** Where a note is along its way round: azimuth in degrees (positive left) at a time. */
type Way = [time: number, azimuth: number, distance: number][];

export async function openingSound(): Promise<AudioBuffer> {
  const context = new OfflineAudioContext(2, LENGTH * RATE, RATE);
  const out = context.createGain();
  out.gain.setValueAtTime(1.4, 0);
  out.gain.setValueAtTime(1.4, LENGTH - 0.6);
  out.gain.linearRampToValueAtTime(0, LENGTH - 0.02);
  out.connect(context.destination);

  const hall = context.createConvolver();
  const tail = context.createBuffer(2, 2 * RATE, RATE);
  let seed = 7;
  for (let c = 0; c < 2; c++) {
    const data = tail.getChannelData(c);
    for (let i = 0; i < data.length; i++) {
      seed = (seed * 16807) % 2147483647;
      data[i] = (seed / 2147483647 - 0.5) * Math.exp((-6.9 * i) / data.length);
    }
  }
  hall.buffer = tail;
  const wet = context.createGain();
  wet.gain.value = 0.35;
  hall.connect(wet).connect(out);

  /** A source placed round the head with the browser's own head filters. */
  const placed = (way: Way): AudioNode => {
    const panner = new PannerNode(context, { panningModel: 'HRTF', distanceModel: 'inverse', refDistance: 1.5 });
    way.forEach(([time, azimuth, distance], i) => {
      const a = (azimuth * Math.PI) / 180;
      const at = [-Math.sin(a) * distance, 0, -Math.cos(a) * distance];
      [panner.positionX, panner.positionY, panner.positionZ].forEach((p, k) =>
        i ? p.linearRampToValueAtTime(at[k]!, time) : p.setValueAtTime(at[k]!, time));
    });
    panner.connect(out);
    panner.connect(hall);
    return panner;
  };

  const tone = (frequency: number, from: number, level: number, rise: number, fall: number, to: AudioNode, detune = 0) => {
    const osc = new OscillatorNode(context, { frequency, detune });
    const gain = new GainNode(context, { gain: 0 });
    gain.gain.setValueAtTime(0, from);
    gain.gain.linearRampToValueAtTime(level, from + rise);
    gain.gain.setTargetAtTime(0, from + rise, fall / 4);
    osc.connect(gain).connect(to);
    osc.start(from);
  };

  // The swell, straight ahead.
  const low = placed([[0, 0, 1.5]]);
  tone(65.41, 0, 0.22, 1.3, 2.4, low);
  tone(98, 0.1, 0.1, 1.4, 2.2, low);

  // C, G, D, E and B above: each arrives behind and swings to its own place in front.
  [130.81, 196, 293.66, 329.63, 493.88].forEach((frequency, i) => {
    const side = i % 2 ? -1 : 1;
    const from = 0.25 + i * 0.2;
    const voice = placed([[0, side * 170, 3], [from, side * 160, 3], [from + 1.1, side * (75 - i * 9), 1.6], [LENGTH, side * (20 + i * 8), 1.4]]);
    const soften = new BiquadFilterNode(context, { type: 'lowpass', frequency: 300, Q: 0.5 });
    soften.frequency.setValueAtTime(300, from);
    soften.frequency.exponentialRampToValueAtTime(5000, from + 1.5);
    soften.connect(voice);
    for (const detune of [-6, 6]) {
      tone(frequency, from, 0.05, 0.7, 2.4, soften, detune);
      tone(frequency * 2, from, 0.012, 0.9, 1.6, soften, -detune);
    }
  });

  // The bells, one to each side, when the rings meet.
  for (const [frequency, at, azimuth] of [[1318.5, 1.55, 55], [1975.5, 1.8, -55]] as const) {
    const bell = placed([[0, azimuth, 1.5]]);
    for (const [ratio, level, fall] of [[1, 0.07, 1.8], [2.76, 0.025, 0.8], [5.4, 0.01, 0.4]] as const) tone(frequency * ratio, at, level, 0.005, fall, bell);
  }

  return context.startRendering();
}
