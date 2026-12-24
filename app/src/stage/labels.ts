// Where each sound's name goes beside its ball, so that names neither cover one another nor the
// balls. A name that finds no room beside its ball moves farther out, on a short line.

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Named {
  index: number;
  x: number;
  y: number;
  radius: number;
  /** The width of the name as it is written, without its margin. */
  across: number;
}

export interface Placed extends Box {
  index: number;
  /** Where a line to the ball starts, for a name that stands away from it. */
  line: [number, number] | null;
}

export const HEIGHT = 16;

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Places the names in the order given, so put first those that matter most. */
export function place(sounds: readonly Named[], covered: readonly Box[], width: number, height: number): Placed[] {
  const taken: Box[] = [
    ...covered,
    ...sounds.map((s) => ({ x: s.x - s.radius, y: s.y - s.radius, width: 2 * s.radius, height: 2 * s.radius })),
  ];
  const out: Placed[] = [];
  for (const s of sounds) {
    const w = s.across + 8;
    for (const gap of [3, 16, 34, 54]) {
      const r = s.radius + gap;
      const d = r * 0.7;
      // Below first, where a name reads as the ball's own; then above, the sides and the corners.
      const spots: [number, number][] = [
        [s.x - w / 2, s.y + r], [s.x - w / 2, s.y - r - HEIGHT], [s.x + r, s.y - HEIGHT / 2], [s.x - r - w, s.y - HEIGHT / 2],
        [s.x + d, s.y + d], [s.x - d - w, s.y + d], [s.x + d, s.y - d - HEIGHT], [s.x - d - w, s.y - d - HEIGHT],
      ];
      const found = spots
        .map(([x, y]) => ({ x, y, width: w, height: HEIGHT }))
        .find((b) => b.x >= 0 && b.y >= 0 && b.x + w <= width && b.y + HEIGHT <= height && !taken.some((t) => overlaps(b, t)));
      if (found) {
        taken.push(found);
        out.push({ ...found, index: s.index, line: gap > 3 ? [s.x, s.y] : null });
        break;
      }
    }
  }
  return out;
}
