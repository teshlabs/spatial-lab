// The sound the head check asks about: three short bursts of noise from one direction, rendered
// with the head in question and matched in level with every other.
import { BLOCK, Engine, RATE } from '../audio/engine.ts';
import type { FilterSet, HeadFilters } from '../audio/filters.ts';

const BURST = Math.round(0.12 * RATE);
const GAP = Math.round(0.08 * RATE);
/** The level the two ears together are brought to, as a root mean square over the bursts. */
export const LEVEL = 0.08;

function noise(): Float32Array {
  const x = new Float32Array(3 * BURST + 2 * GAP);
  let seed = 1;
  const fade = Math.round(0.005 * RATE);
  for (let n = 0; n < 3; n++) {
    for (let i = 0; i < BURST; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const ramp = Math.min(1, i / fade, (BURST - 1 - i) / fade);
      x[n * (BURST + GAP) + i] = 0.1 * ramp * (seed / 0x80000000 - 1);
    }
  }
  return x;
}

export function burst(module: WebAssembly.Module, filters: FilterSet, head: HeadFilters, azimuth: number): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const engine = new Engine(module, { ...filters, head });
  engine.setSource(0, 1, { azimuth, elevation: 0, distance: 1, width: 0, gain: 1, mode: 'near', lockLevel: true, room: 0 });
  const x = noise();
  const frames = Math.ceil((x.length + 2048) / BLOCK) * BLOCK;
  const out: [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] = [new Float32Array(frames), new Float32Array(frames)];
  for (let at = 0; at < frames; at += BLOCK) {
    const input = engine.inputs[0]![0];
    input.fill(0);
    if (at < x.length) input.set(x.subarray(at, at + BLOCK));
    engine.process();
    out[0].set(engine.left, at);
    out[1].set(engine.right, at);
  }
  let energy = 0;
  for (const ear of out) for (const v of ear) energy += v * v;
  const scale = LEVEL / Math.sqrt(energy / (2 * 3 * BURST));
  for (const ear of out) for (let i = 0; i < frames; i++) ear[i]! *= scale;
  return out;
}
