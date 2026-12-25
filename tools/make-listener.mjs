// Poses the MakeHuman body sitting down, thins it to what a phone draws without noticing, and
// writes it for the Stage. See third_party/makehuman/SOURCE.md.
//
// The file: "LSTN", uint32 vertices, uint32 per part's triangle indices (PARTS of them), then
// int16 x, y, z in millimetres for each vertex and uint16 indices, part after part.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MeshoptSimplifier } from '../app/node_modules/meshoptimizer/index.js';

const source = join(process.argv[2] ?? '', 'makehuman/data');
const read = (name) => readFileSync(join(source, name), 'utf8');
const rig = JSON.parse(read('rigs/default.mhskel'));
const weights = JSON.parse(read('rigs/default_weights.mhw')).weights;

const points = [];
const faces = [];
let group = '';
for (const line of read('3dobjs/base.obj').split('\n')) {
  const [kind, ...rest] = line.split(' ');
  if (kind === 'v') points.push(rest.map(Number));
  else if (kind === 'g') group = rest[0];
  else if (kind === 'f' && group === 'body') faces.push(rest.map((c) => parseInt(c, 10) - 1));
}

// MakeHuman faces +z with +y up and its left at +x, in decimetres.
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => a.map((v) => v / (Math.hypot(...a) || 1));
const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const apply = (m, v) => [0, 1, 2].map((i) => m[3 * i] * v[0] + m[3 * i + 1] * v[1] + m[3 * i + 2] * v[2]);
const times = (a, b) => [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => a[3 * i] * b[j] + a[3 * i + 1] * b[3 + j] + a[3 * i + 2] * b[6 + j]));
/** The shortest rotation that takes direction a to direction b. */
function arc(a, b) {
  const [x, y, z] = cross(a, b);
  const c = dot(a, b);
  const k = 1 / (1 + c);
  return [c + x * x * k, x * y * k - z, x * z * k + y, y * x * k + z, c + y * y * k, y * z * k - x, z * x * k - y, z * y * k + x, c + z * z * k];
}

const joint = (name) => {
  const of = rig.joints[name];
  return of.reduce((sum, i) => add(sum, points[i]), [0, 0, 0]).map((v) => v / of.length);
};

/** Which way a bone points once seated; `side` is +1 for the left. Others follow their parents. */
const SEATED = {
  upperarm01: (side) => [side * 0.16, -1, 0.02],
  upperarm02: (side) => [side * 0.14, -1, 0.08],
  lowerarm01: (side) => [-side * 0.08, -0.42, 1],
  lowerarm02: (side) => [-side * 0.1, -0.36, 1],
  wrist: (side) => [-side * 0.1, -0.2, 1],
  upperleg01: (side) => [side * 0.08, -0.04, 1],
  upperleg02: (side) => [side * 0.08, -0.04, 1],
  lowerleg01: () => [0, -1, 0.06],
  lowerleg02: () => [0, -1, 0.06],
};

const posed = {};
function pose(name) {
  if (posed[name]) return posed[name];
  const bone = rig.bones[name];
  const head = joint(bone.head);
  const parent = bone.parent ? pose(bone.parent) : null;
  let turn = parent ? parent.turn : IDENTITY;
  const at = parent ? add(parent.at, apply(parent.turn, sub(head, parent.head))) : head;
  const [kind, side] = name.split('.');
  if (SEATED[kind]) {
    const rest = unit(sub(joint(bone.tail), head));
    turn = times(arc(unit(apply(turn, rest)), unit(SEATED[kind](side === 'L' ? 1 : -1))), turn);
  } else if (kind === 'foot') turn = IDENTITY; // flat on the floor
  return (posed[name] = { head, at, turn });
}

const moved = points.map(() => [0, 0, 0]);
const total = new Float64Array(points.length);
const main = points.map(() => ({ weight: 0, bone: 'root' }));
for (const [name, list] of Object.entries(weights)) {
  const bone = pose(name);
  for (const [i, w] of list) {
    const to = add(bone.at, apply(bone.turn, sub(points[i], bone.head)));
    moved[i] = add(moved[i], to.map((v) => v * w));
    total[i] += w;
    if (w > main[i].weight) main[i] = { weight: w, bone: name };
  }
}
const body = moved.map((p, i) => (total[i] ? p.map((v) => v / total[i]) : points[i]));

/** Skin, shirt, trousers and shoes. */
const PARTS = 4;
const partOf = (bone) =>
  /^(head|neck|jaw|wrist|finger|metacarpal|lowerarm|eye|orbicularis|oris|levator|temporalis|risorius|special|tongue)/.test(bone) ? 0
  : /^(foot|toe)/.test(bone) ? 3
  : /^(pelvis|upperleg|lowerleg)/.test(bone) ? 2
  : 1;

const used = [...new Set(faces.flat())];
const ears = used.filter((i) => main[i].bone === 'head').reduce((best, i) => (Math.abs(body[i][0]) > Math.abs(body[best][0]) ? i : best), used.find((i) => main[i].bone === 'head'));
const lowest = Math.min(...used.map((i) => body[i][1]));
const [, earUp, earAhead] = body[ears];
/** The floor of the Stage is this far below the ears, in millimetres. */
const scale = 1040 / (earUp - lowest);
const flat = new Float32Array(points.length * 3);
for (let i = 0; i < points.length; i++) {
  const [x, y, z] = body[i];
  flat.set([(z - earAhead) * scale, x * scale, (y - earUp) * scale], i * 3);
}

const parts = Array.from({ length: PARTS }, () => []);
for (const face of faces) {
  const votes = face.map((i) => partOf(main[i].bone));
  const part = votes.sort((a, b) => votes.filter((v) => v === b).length - votes.filter((v) => v === a).length)[0];
  parts[part].push(face[0], face[1], face[2]);
  if (face.length === 4) parts[part].push(face[0], face[2], face[3]);
}

await MeshoptSimplifier.ready;
// The borders are locked so that the parts still meet.
const thinned = parts.map((list) => {
  const indices = new Uint32Array(list);
  return MeshoptSimplifier.simplify(indices, flat, 3, Math.floor(indices.length * 0.26 / 3) * 3, 0.02, ['LockBorder'])[0];
});

const place = new Map();
for (const list of thinned) for (const i of list) if (!place.has(i)) place.set(i, place.size);
const count = thinned.reduce((n, t) => n + t.length, 0);
const out = Buffer.alloc(8 + 4 * PARTS + place.size * 6 + count * 2);
out.write('LSTN', 0);
out.writeUInt32LE(place.size, 4);
thinned.forEach((t, k) => out.writeUInt32LE(t.length, 8 + 4 * k));
let at = 8 + 4 * PARTS;
for (const i of place.keys()) for (let c = 0; c < 3; c++, at += 2) out.writeInt16LE(Math.round(flat[i * 3 + c]), at);
for (const list of thinned) for (const i of list) out.writeUInt16LE(place.get(i), at), (at += 2);
const target = join(import.meta.dirname, '../app/public/models');
mkdirSync(target, { recursive: true });
writeFileSync(join(target, 'listener.bin'), out);
console.log(`${place.size} vertices, ${count / 3} triangles, ${(out.length / 1024).toFixed(0)} KB`);
