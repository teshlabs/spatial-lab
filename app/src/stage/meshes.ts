// The solid shapes of the Stage, built as triangles: cabinets with their drive units, the chair and
// the headphones. Metres, with x ahead, y left and z up.
import type { Vec } from './room.ts';

export interface Mesh {
  /** x, y, z of each corner of each triangle. */
  points: number[];
  /** Which way the surface faces at each of them. */
  normals: number[];
}

const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = ([x, y, z]: Vec): Vec => {
  const n = Math.hypot(x, y, z) || 1;
  return [x / n, y / n, z / n];
};

const empty = (): Mesh => ({ points: [], normals: [] });

/** Triangles over a grid of points, with the normals the points were given. */
function sheet(mesh: Mesh, across: number, down: number, at: (i: number, j: number) => [Vec, Vec]): Mesh {
  for (let i = 0; i < across; i++) {
    for (let j = 0; j < down; j++) {
      const [a, b, c, d] = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
      for (const [point, normal] of [a, b, c, a, c, d]) {
        mesh.points.push(...point);
        mesh.normals.push(...normal);
      }
    }
  }
  return mesh;
}

/** A box of this size about the origin, its edges and corners rounded to `round`. */
export function box(deep: number, wide: number, tall: number, round: number): Mesh {
  const mesh = empty();
  const half: Vec = [deep / 2, wide / 2, tall / 2];
  const r = Math.min(round, ...half);
  // Stations along an edge: close together round the corners, one stretch across the flat.
  const stations = (h: number) => [-h, -h + r * 0.15, -h + r * 0.5, -h + r, h - r, h - r * 0.5, h - r * 0.15, h];
  for (let axis = 0; axis < 3; axis++) {
    for (const side of [-1, 1]) {
      const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
      const [us, vs] = [stations(half[u]!), stations(half[v]!)];
      sheet(mesh, us.length - 1, vs.length - 1, (i, j) => {
        const p: Vec = [0, 0, 0];
        p[axis] = side * half[axis]!;
        p[u] = us[side > 0 ? i : us.length - 1 - i]!;
        p[v] = vs[j]!;
        const core = p.map((x, k) => Math.max(-half[k]! + r, Math.min(half[k]! - r, x))) as Vec;
        const n = unit(sub(p, core));
        return [[core[0] + n[0] * r, core[1] + n[1] * r, core[2] + n[2] * r], n];
      });
    }
  }
  return mesh;
}

/**
 * A surface turned about the x axis from a profile of [radius, x] pairs, given from the middle
 * outwards: a drive unit's dome, cone and surround.
 */
export function lathe(profile: readonly (readonly [number, number])[], segments = 28): Mesh {
  return sheet(empty(), segments, profile.length - 1, (i, j) => {
    const a = (i / segments) * 2 * Math.PI;
    const [r, x] = profile[j]!;
    const [r0, x0] = profile[Math.max(0, j - 1)]!;
    const [r1, x1] = profile[Math.min(profile.length - 1, j + 1)]!;
    // Square to the profile, leaning towards the front.
    const [nx, nr] = [r1 - r0, x0 - x1];
    const n = unit([nx, nr * Math.cos(a), nr * Math.sin(a)]);
    return [[x, r * Math.cos(a), r * Math.sin(a)], n];
  });
}

/** A round rod along a line of points. */
export function tube(path: readonly Vec[], radius: number, segments = 10): Mesh {
  const mesh = sheet(empty(), segments, path.length - 1, (i, j) => {
    const along = unit(sub(path[Math.min(path.length - 1, j + 1)]!, path[Math.max(0, j - 1)]!));
    const first = unit(cross(along, Math.abs(along[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]));
    const second = cross(along, first);
    const a = (i / segments) * 2 * Math.PI;
    const n = [0, 1, 2].map((k) => first[k]! * Math.cos(a) + second[k]! * Math.sin(a)) as Vec;
    const p = path[j]!;
    return [[p[0] + n[0] * radius, p[1] + n[1] * radius, p[2] + n[2] * radius], n];
  });
  return mesh;
}

/** A mesh moved, after being turned so that its x, y and z point along the three given ways. */
export function placed(mesh: Mesh, at: Vec, x: Vec = [1, 0, 0], y: Vec = [0, 1, 0], z: Vec = [0, 0, 1]): Mesh {
  const turn = (list: number[], move: Vec) => {
    const out = new Array<number>(list.length);
    for (let i = 0; i < list.length; i += 3) {
      for (let k = 0; k < 3; k++) out[i + k] = move[k]! + x[k]! * list[i]! + y[k]! * list[i + 1]! + z[k]! * list[i + 2]!;
    }
    return out;
  };
  return { points: turn(mesh.points, at), normals: turn(mesh.normals, [0, 0, 0]) };
}

export const joined = (meshes: Mesh[]): Mesh => ({
  points: meshes.flatMap((m) => m.points),
  normals: meshes.flatMap((m) => m.normals),
});

/** The listener's mesh as tools/make-listener.mjs writes it: skin, shirt, trousers and shoes. */
export function readListener(data: ArrayBuffer): Mesh[] {
  const head = new DataView(data);
  const PARTS = 4;
  const vertices = head.getUint32(4, true);
  const lengths = Array.from({ length: PARTS }, (_, k) => head.getUint32(8 + 4 * k, true));
  const at = new Int16Array(data, 8 + 4 * PARTS, vertices * 3);
  const indices = new Uint16Array(data, 8 + 4 * PARTS + vertices * 6);
  // Each vertex faces the way the triangles round it do on average.
  const facing = new Float32Array(vertices * 3);
  const corner = (i: number): Vec => [at[i * 3]! / 1000, at[i * 3 + 1]! / 1000, at[i * 3 + 2]! / 1000];
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [corner(indices[t]!), corner(indices[t + 1]!), corner(indices[t + 2]!)];
    const n = cross(sub(b, a), sub(c, a));
    for (let k = 0; k < 3; k++) for (let x = 0; x < 3; x++) facing[indices[t + k]! * 3 + x]! += n[x]!;
  }
  let from = 0;
  return lengths.map((length) => {
    const mesh = empty();
    for (let t = from; t < from + length; t++) {
      const i = indices[t]!;
      mesh.points.push(...corner(i));
      mesh.normals.push(...unit([facing[i * 3]!, facing[i * 3 + 1]!, facing[i * 3 + 2]!]));
    }
    from += length;
    return mesh;
  });
}
