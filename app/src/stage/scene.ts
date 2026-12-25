// The Stage's solid things, drawn with lights: the listener in a chair, the setup's speakers and
// the screen they face. It is drawn only when the view or the setup changes, and laid into the
// room's picture, so that it costs nothing while sounds move.
import type { Speaker } from '../speakers.ts';
import { speakerSpot, subSpot } from './draw.ts';
import { box, cross, joined, lathe, placed, readListener, tube, unit, type Mesh } from './meshes.ts';
import { EYE, ROOM, type Lens, type Vec } from './room.ts';

type Colour = [number, number, number];
interface Item {
  mesh: Mesh;
  colour: Colour;
  /** How tightly a highlight is gathered, and how bright it is. */
  shine?: [number, number];
  /** Less than 1 is seen through. */
  alpha?: number;
}

const CABINET: Colour = [0.2, 0.17, 0.15];
const BAFFLE: Colour = [0.1, 0.09, 0.085];
const CONE: Colour = [0.3, 0.27, 0.24];
const RUBBER: Colour = [0.06, 0.055, 0.05];
const BRASS: Colour = [0.93, 0.66, 0.3];
const SKIN: Colour = [0.55, 0.36, 0.25];
const SHIRT: Colour = [0.55, 0.51, 0.45];
const TROUSERS: Colour = [0.17, 0.19, 0.24];
const SHOES: Colour = [0.08, 0.065, 0.055];
const CHAIR: Colour = [0.25, 0.16, 0.1];
const PHONES: Colour = [0.12, 0.11, 0.1];

/** A drive unit facing x: surround, cone and dust cap, in a trim ring. */
function driver(r: number): Item[] {
  return [
    { mesh: lathe([[r * 1.04, 0], [r * 1.14, r * 0.07], [r * 1.22, 0]]), colour: BRASS, shine: [40, 0.5] },
    { mesh: lathe([[r * 0.8, 0], [r * 0.9, r * 0.14], [r * 1.04, 0]]), colour: RUBBER, shine: [8, 0.2] },
    { mesh: lathe([[r * 0.3, -r * 0.22], [r * 0.5, -r * 0.14], [r * 0.8, 0]]), colour: CONE, shine: [18, 0.35] },
    { mesh: lathe([[0.001, -r * 0.05], [r * 0.17, -r * 0.09], [r * 0.3, -r * 0.22]]), colour: RUBBER, shine: [30, 0.6] },
  ];
}

/** A monitor or a subwoofer with its face at +x, about its own middle. */
function cabinetOf(sub: boolean): Item[] {
  const [deep, wide, tall] = sub ? [0.42, 0.46, 0.46] : [0.24, 0.26, 0.42];
  const face = deep / 2;
  const move = (items: Item[], at: Vec) => items.map((i) => ({ ...i, mesh: placed(i.mesh, at) }));
  return [
    { mesh: box(deep, wide, tall, 0.045), colour: CABINET, shine: [24, 0.25] },
    { mesh: placed(box(0.012, wide * 0.86, tall * 0.9, 0.006), [face, 0, 0]), colour: BAFFLE, shine: [12, 0.15] },
    ...(sub
      ? move(driver(0.15), [face + 0.012, 0, 0])
      : [
          ...move(driver(0.085), [face + 0.012, 0, -0.075]),
          // The tweeter in its waveguide, and the lamp that says it is on.
          { mesh: placed(lathe([[0.001, 0.016], [0.018, 0.012], [0.028, 0]]), [face + 0.006, 0, 0.11]), colour: CONE, shine: [60, 0.8] as [number, number] },
          { mesh: placed(lathe([[0.028, 0], [0.055, 0.012], [0.068, 0.002]]), [face + 0.006, 0, 0.11]), colour: RUBBER, shine: [20, 0.3] as [number, number] },
          { mesh: placed(lathe([[0.001, 0.006], [0.008, 0]], 10), [face + 0.008, 0, -0.185]), colour: BRASS, shine: [8, 1] as [number, number] },
        ]),
  ];
}

/** Larger than life, so that a speaker across the room reads on a phone. */
const LARGER = 1.25;

function speakers(list: readonly Speaker[]): Item[] {
  let subs = 0;
  return list.flatMap((s) => {
    const sub = !s.at;
    const at = s.at ? speakerSpot(s.at) : subSpot(subs++);
    // Facing the listener's head; one overhead keeps its top towards the front.
    const ahead = unit(sub ? [-at[0], -at[1], 0] : [-at[0], -at[1], -at[2]]);
    const flat = Math.hypot(ahead[0], ahead[1]);
    const left: Vec = flat > 1e-3 ? [-ahead[1] / flat, ahead[0] / flat, 0] : [0, 1, 0];
    const up = cross(ahead, left);
    const scale = (v: Vec): Vec => [v[0] * LARGER, v[1] * LARGER, v[2] * LARGER];
    return cabinetOf(sub).map((i) => ({ ...i, mesh: placed(i.mesh, at, scale(ahead), scale(left), scale(up)) }));
  });
}

function chair(): Item[] {
  const rod = (from: Vec, to: Vec) => tube([from, to], 0.022);
  const legs = [-1, 1].flatMap((side) => [
    rod([-0.24, side * 0.23, ROOM.floor], [-0.2, side * 0.22, -0.66]),
    rod([0.22, side * 0.23, ROOM.floor], [0.18, side * 0.22, -0.66]),
    rod([-0.2, side * 0.22, -0.66], [-0.27, side * 0.21, -0.14]),
  ]);
  return [
    { mesh: joined(legs), colour: CHAIR, shine: [30, 0.35] },
    { mesh: placed(box(0.44, 0.48, 0.06, 0.028), [-0.01, 0, -0.66]), colour: CHAIR, shine: [16, 0.2] },
    { mesh: placed(box(0.05, 0.45, 0.2, 0.024), [-0.268, 0, -0.2]), colour: CHAIR, shine: [16, 0.2] },
  ];
}

/** Over the ears of a head this wide: the band over the crown, a cup and its ring on each side. */
function headphones(half: number): Item[] {
  const band: Vec[] = Array.from({ length: 25 }, (_, i) => {
    const a = -Math.PI / 2 + (i / 24) * Math.PI;
    return [0, Math.sin(a) * (half + 0.022), Math.cos(a) * 0.14];
  });
  const cup = lathe([[0.001, 0.038], [0.03, 0.036], [0.043, 0.02], [0.046, 0]]);
  const ring = lathe([[0.046, 0], [0.051, 0.006], [0.046, 0.012]]);
  const pad = lathe([[0.046, 0], [0.038, -0.02], [0.02, -0.022]]);
  return [
    { mesh: tube(band, 0.012), colour: PHONES, shine: [40, 0.6] },
    ...[-1, 1].flatMap((side): Item[] => {
      const out: Vec = [0, side, 0];
      const along: Vec = [-side, 0, 0];
      const at: Vec = [0, side * (half + 0.016), 0];
      return [
        { mesh: placed(cup, at, out, along), colour: PHONES, shine: [50, 0.7] },
        { mesh: placed(ring, [0, side * (half + 0.026), 0], out, along), colour: BRASS, shine: [60, 0.8] },
        { mesh: placed(pad, at, out, along), colour: RUBBER, shine: [6, 0.15] },
      ];
    }),
  ];
}

/** The screen ahead, which shows which way the room faces. */
function screen(): Item[] {
  return [
    { mesh: placed(box(0.02, 2.3, 1.15, 0.008), [ROOM.front + 0.35, 0, 0.3]), colour: [0.85, 0.82, 0.76], alpha: 0.16 },
    { mesh: placed(lathe([[0.001, 0], [ROOM.side + 0.26, 0]], 64), [0, 0, ROOM.floor - 0.005], [0, 0, 1], [1, 0, 0], [0, 1, 0]), colour: [0.62, 0.45, 0.28], alpha: 0.13 },
  ];
}

const VERTEX = `
attribute vec3 point, normal;
uniform mat3 turn;
uniform vec4 lens;    // focal, x, y, and the far depth
uniform vec4 frame;   // width, height, and the eye: away, rise
varying vec3 facing, seen;
void main() {
  vec3 v = turn * point + vec3(frame.z, 0.0, frame.w);
  facing = turn * normal;
  seen = v;
  float depth = v.x;
  float near = 0.5, far = lens.w;
  gl_Position = vec4(
    (lens.y * depth - lens.x * v.y) / frame.x * 2.0 - depth,
    depth - (lens.z * depth - lens.x * v.z) / frame.y * 2.0,
    (far + near) / (far - near) * depth - 2.0 * far * near / (far - near),
    depth);
}`;

// A key light over the left shoulder of the camera, a softer one from the right, light from the sky
// above and the floor below, and a rim that parts dark things from the dark.
const FRAGMENT = `
precision mediump float;
uniform vec3 colour;
uniform vec3 shine;   // how tight, how bright, and how solid
varying vec3 facing, seen;
void main() {
  vec3 n = normalize(facing);
  vec3 to = normalize(-seen);
  if (dot(n, to) < 0.0) n = -n;
  vec3 key = normalize(vec3(-0.55, 0.45, 0.7));
  vec3 fill = normalize(vec3(-0.4, -0.8, 0.1));
  float sky = 0.5 + 0.5 * n.z;
  vec3 lit = colour * (mix(vec3(0.22, 0.17, 0.14), vec3(0.48, 0.46, 0.46), sky)
    + vec3(1.05, 0.93, 0.8) * max(dot(n, key), 0.0)
    + vec3(0.28, 0.3, 0.38) * max(dot(n, fill), 0.0));
  lit += vec3(1.0, 0.92, 0.8) * shine.y * pow(max(dot(n, normalize(key + to)), 0.0), shine.x);
  lit += vec3(0.95, 0.68, 0.4) * 0.3 * pow(1.0 - max(dot(n, to), 0.0), 3.0);
  gl_FragColor = vec4(lit * shine.z, shine.z);
}`;

interface Drawn {
  buffer: WebGLBuffer;
  count: number;
  colour: Colour;
  shine: [number, number];
  alpha: number;
}

function build3d() {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl', { antialias: true, premultipliedAlpha: true });
  if (!gl) return null;

  let program: WebGLProgram;
  let held = new Map<string, Drawn[]>();
  const build = () => {
    program = gl.createProgram()!;
    for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(kind)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.bindAttribLocation(program, 0, 'point');
    gl.bindAttribLocation(program, 1, 'normal');
    gl.linkProgram(program);
    held = new Map();
  };
  build();
  // A phone takes the picture's memory back when it needs it; it is built again on the next draw.
  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
  canvas.addEventListener('webglcontextrestored', build);

  let listener: Mesh[] | null = null;

  function upload(items: Item[]): Drawn[] {
    return items.map(({ mesh, colour, shine = [1, 0], alpha = 1 }) => {
      const data = new Float32Array(mesh.points.length * 2);
      for (let i = 0; i < mesh.points.length; i += 3) {
        data.set(mesh.points.slice(i, i + 3), i * 2);
        data.set(mesh.normals.slice(i, i + 3), i * 2 + 3);
      }
      const buffer = gl!.createBuffer()!;
      gl!.bindBuffer(gl!.ARRAY_BUFFER, buffer);
      gl!.bufferData(gl!.ARRAY_BUFFER, data, gl!.STATIC_DRAW);
      return { buffer, count: mesh.points.length / 3, colour, shine, alpha };
    });
  }

  function kept(key: string, make: () => Item[]): Drawn[] {
    let found = held.get(key);
    if (!found) held.set(key, (found = upload(make())));
    return found;
  }

  function person(phones: boolean): Item[] {
    const [skin, shirt, trousers, shoes] = listener!;
    // The head's width at the ears, which the headphones have to fit.
    let half = 0;
    for (let i = 0; i < skin!.points.length; i += 3) {
      const [x, y, z] = [skin!.points[i]!, skin!.points[i + 1]!, skin!.points[i + 2]!];
      if (Math.abs(z) < 0.02 && Math.abs(x) < 0.02) half = Math.max(half, Math.abs(y));
    }
    return [
      { mesh: skin!, colour: SKIN, shine: [14, 0.14] },
      { mesh: shirt!, colour: SHIRT, shine: [6, 0.06] },
      { mesh: trousers!, colour: TROUSERS, shine: [6, 0.06] },
      { mesh: shoes!, colour: SHOES, shine: [30, 0.3] },
      ...(phones ? headphones(half) : []),
    ];
  }

  return {
    /** The listener's mesh has arrived. */
    seat(data: ArrayBuffer) {
      listener = readListener(data);
      held = new Map();
    },

    /** The solid things as this view sees them, on a canvas of its own. */
    draw(lens: Lens, width: number, height: number, ratio: number, list: readonly Speaker[], phones: boolean): HTMLCanvasElement {
      const [wide, tall] = [Math.round(width * ratio), Math.round(height * ratio)];
      if (canvas.width !== wide || canvas.height !== tall) [canvas.width, canvas.height] = [wide, tall];
      gl.viewport(0, 0, wide, tall);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(program);
      gl.enable(gl.DEPTH_TEST);
      gl.enableVertexAttribArray(0);
      gl.enableVertexAttribArray(1);
      const uniform = (name: string) => gl.getUniformLocation(program, name);
      const m = lens.turn;
      gl.uniformMatrix3fv(uniform('turn'), false, [m[0]!, m[3]!, m[6]!, m[1]!, m[4]!, m[7]!, m[2]!, m[5]!, m[8]!]);
      gl.uniform4f(uniform('lens'), lens.focal, lens.x, lens.y, 40);
      gl.uniform4f(uniform('frame'), width, height, EYE.away, EYE.rise);

      const items = [
        ...kept('screen', screen),
        ...kept(`speakers ${list.map((s) => s.name)}`, () => speakers(list)),
        ...kept('chair', chair),
        ...(listener ? kept(`person ${phones}`, () => person(phones)) : []),
      ];
      // Solid things first, then what is seen through, which hides nothing.
      for (const solid of [true, false]) {
        if (!solid) {
          gl.enable(gl.BLEND);
          gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
          gl.depthMask(false);
        }
        for (const item of items) {
          if (item.alpha === 1 !== solid) continue;
          gl.bindBuffer(gl.ARRAY_BUFFER, item.buffer);
          gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
          gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
          gl.uniform3f(uniform('colour'), ...item.colour);
          gl.uniform3f(uniform('shine'), item.shine[0], item.shine[1], item.alpha);
          gl.drawArrays(gl.TRIANGLES, 0, item.count);
        }
      }
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      return canvas;
    },
  };
}

let one: ReturnType<typeof build3d> | undefined;
let mesh: Promise<void> | undefined;
let seated = false;

/**
 * The one scene, since a phone allows only a few drawing contexts. `arrived` is called once the
 * listener's mesh is in, so that the picture can be made again with them in it.
 */
export function scene3d(arrived: () => void) {
  if (one === undefined) one = build3d();
  if (one && !seated) {
    mesh ??= fetch(new URL('models/listener.bin', document.baseURI))
      .then((r) => r.arrayBuffer())
      .then((data) => {
        one!.seat(data);
        seated = true;
      })
      // Without it the chair stands empty, and everything else works.
      .catch(() => void (mesh = undefined));
    void mesh.then(arrived);
  }
  return one;
}
