// Where each speaker of a setup stands, for drawing: the positions and channel names of
// engine/space/layout.h and setups.ts, which test/speakers.test.ts holds these to.
import type { Layout } from './audio/engine.ts';
import { SETUPS } from './setups.ts';

export interface Speaker {
  /** Its name among the file's channels. */
  name: string;
  /** Degrees, positive to the left, and up from the ears. Null for a low channel: it has no place. */
  at: { azimuth: number; elevation: number } | null;
}

const at = (azimuth: number, elevation = 0) => ({ azimuth, elevation });

/** Each setup's channels in the order a file holds them. */
const PLACES: Record<Exclude<Layout, 'free'>, ReturnType<typeof at>[] | (ReturnType<typeof at> | null)[]> = (() => {
  const [C, L, R] = [at(0), at(30), at(-30)];
  const [Ls5, Rs5, Lr, Rr, Ls, Rs] = [at(110), at(-110), at(135), at(-135), at(90), at(-90)];
  const [Lw, Rw] = [at(60), at(-60)];
  const tops = [at(45, 45), at(-45, 45), at(135, 45), at(-135, 45)];
  const middles = [at(90, 45), at(-90, 45)];
  const F = null;
  const floor = [L, R, C, F, Lr, Rr, Ls, Rs];
  const five = [L, R, C, F, Ls5, Rs5];
  return {
    stereo: [L, R],
    quad: [at(45), at(-45), Lr, Rr],
    '5.1': five,
    '5.1.2': [...five, ...middles],
    '5.1.4': [...five, ...tops],
    '7.1': floor,
    '7.1.2': [...floor, ...middles],
    '7.1.4': [...floor, ...tops],
    '9.1.4': [...floor, ...tops, Lw, Rw],
    '9.1.6': [...floor, ...tops, Lw, Rw, ...middles],
    'auro-9.1': [...five, at(30, 30), at(-30, 30), at(110, 30), at(-110, 30)],
    'auro-11.1': [...five, at(30, 30), at(0, 30), at(-30, 30), at(0, 90), at(110, 30), at(-110, 30)],
    '22.2': [
      at(60), at(-60), C, F, Lr, Rr, L, R, at(180), F, Ls, Rs,
      at(45, 30), at(-45, 30), at(0, 30), at(0, 90), at(135, 30), at(-135, 30), at(90, 30), at(-90, 30), at(180, 30),
      at(0, -30), at(45, -30), at(-45, -30),
    ],
  };
})();

/** The speakers of a setup; none for headphones. */
export function speakersOf(layout: Layout): Speaker[] {
  if (layout === 'free') return [];
  const names = SETUPS[layout].order.split(' ');
  return PLACES[layout].map((place, i) => ({ name: names[i]!, at: place }));
}
