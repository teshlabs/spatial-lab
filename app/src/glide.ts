// Going from one mix to another over time. Places, levels and widths travel; everything else is as
// it was until the glide arrives.
import type { Mix, Project } from './project.ts';

/** The times offered, in seconds; 0 goes at once. */
export const GLIDES = [0, 1, 2, 5, 10] as const;

const TRAVELS = ['azimuth', 'elevation', 'distance', 'width', 'gainDb', 'room'] as const;

/** Sets `p` to `share` of the way from one mix to the other: 0 as it was, 1 there. */
export function glideStep(p: Project, from: Mix, to: Mix, share: number): void {
  // Eased at both ends, so that nothing starts or stops with a jerk.
  const t = share * share * (3 - 2 * share);
  const between = (a: number, b: number) => a + (b - a) * t;
  for (const sound of p.sounds) {
    const a = from.sounds.find((s) => s.id === sound.id);
    const b = to.sounds.find((s) => s.id === sound.id);
    if (!a || !b) continue;
    for (const key of TRAVELS) {
      let target = b[key];
      // The shorter way round the listener.
      if (key === 'azimuth') target = a.azimuth + ((((b.azimuth - a.azimuth + 540) % 360) + 360) % 360) - 180;
      let value = between(a[key], target);
      if (key === 'azimuth') value = ((((value + 180) % 360) + 360) % 360) - 180;
      sound[key] = value;
    }
  }
  for (const list of ['groups', 'returns'] as const) {
    for (const now of p[list]) {
      const a = from[list].find((x) => x.id === now.id);
      const b = to[list].find((x) => x.id === now.id);
      if (a && b) now.gainDb = between(a.gainDb, b.gainDb);
    }
  }
}
