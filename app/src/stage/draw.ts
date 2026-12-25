// The Stage's picture: the room or the plan, the sounds in it and the energy round the head.
import type { Speaker } from '../speakers.ts';
import type { Placed } from './labels.ts';
import { ballRadius, DOME, onDome, project, ROOM, roomUnit, type Lens, type Vec } from './room.ts';

const FONT = "'Barlow Condensed', sans-serif";

export interface Ball {
  index: number;
  x: number;
  y: number;
  radius: number;
  depth: number;
  /** The floor under it, in the room view. */
  floor: [number, number] | null;
}

const RAD = Math.PI / 180;

/** Where a speaker is drawn in the room: on the dome, in its direction from the ears. */
export const speakerSpot = ({ azimuth, elevation }: NonNullable<Speaker['at']>): Vec => onDome(azimuth * RAD, elevation * RAD);
/** A low channel has no direction; its box stands on the floor, front right, one beside another. */
export const subSpot = (n: number): Vec => [DOME * 0.62, -DOME * (0.55 + 0.22 * n), ROOM.floor + 0.16];

/** The names of the setup's speakers, under where each stands. The cabinets are the scene's. */
export function drawSpeakers(g: CanvasRenderingContext2D, lens: Lens, speakers: readonly Speaker[]): void {
  g.font = `600 13px ${FONT}`;
  g.textAlign = 'center';
  g.fillStyle = '#ffd9a0';
  for (const s of speakerNames(lens, speakers)) g.fillText(s.name, s.x, s.y);
}

function speakerNames(lens: Lens, speakers: readonly Speaker[]): { name: string; x: number; y: number }[] {
  let subs = 0;
  return speakers.map((s) => {
    const under = project(lens, s.at ? speakerSpot(s.at) : subSpot(subs++));
    return { name: s.name, x: under.x, y: under.y + (lens.focal * (s.at ? 0.3 : 0.32)) / under.depth + 12 };
  });
}

/** The same seen from above: each at its angle on the outer ring, the height ones further in. */
export function drawSpeakerPlan(g: CanvasRenderingContext2D, [cx, cy]: [number, number], full: number, speakers: readonly Speaker[]): void {
  let subs = 0;
  g.font = `600 12px ${FONT}`;
  g.textAlign = 'center';
  for (const s of speakers) {
    const up = s.at?.elevation ?? 0;
    const around = (s.at?.azimuth ?? -(35 + 14 * subs++)) * RAD;
    const out = full * (s.at ? Math.max(0.12, Math.cos(up * RAD)) : 0.82);
    g.save();
    g.translate(cx - Math.sin(around) * out, cy - Math.cos(around) * out);
    g.rotate(-around);
    g.fillStyle = up > 0 ? '#4a3218' : '#2b2016';
    g.strokeStyle = '#e8b36a';
    g.lineWidth = 1.5;
    g.beginPath();
    g.rect(s.at ? -9 : -11, -6, s.at ? 18 : 22, s.at ? 12 : 16);
    g.fill();
    g.stroke();
    g.rotate(around);
    g.fillStyle = '#ffd9a0';
    g.fillText(s.name, 0, 4);
    g.restore();
  }
  g.lineWidth = 1;
}

/** The radius of the farthest ring seen from above. */
export const planReach = (width: number, height: number) => Math.min(width, height) / 2 - 16;

const ringStep = (view: number) => (view > 6 ? 2 : 1);

export function drawRoom(g: CanvasRenderingContext2D, lens: Lens, view: number, width: number, speakers: readonly Speaker[]): void {
  const { floor } = ROOM;
  const line = (a: Vec, b: Vec) => {
    const from = project(lens, a);
    const to = project(lens, b);
    g.moveTo(from.x, from.y);
    g.lineTo(to.x, to.y);
  };
  const path = (points: Vec[]) => points.forEach((p, i) => {
    const at = project(lens, p);
    if (i) g.lineTo(at.x, at.y);
    else g.moveTo(at.x, at.y);
  });
  const around = (up: number) => Array.from({ length: 97 }, (_, i) => onDome((i / 96) * 2 * Math.PI, up));
  const over = (a: number) => Array.from({ length: 33 }, (_, i) => onDome(a, -Math.PI / 2 + (i / 32) * Math.PI));

  // A box of a room, which shows at a glance which way is which however it is turned.
  const half = DOME;
  const { ceiling } = ROOM;
  const square = (z: number): Vec[] => [[half, half, z], [half, -half, z], [-half, -half, z], [-half, half, z], [half, half, z]];
  g.lineWidth = 1;
  g.strokeStyle = '#f0a2432e';
  g.beginPath();
  for (let i = -2; i <= 2; i++) {
    const at = (i * half) / 3;
    line([at, -half, floor], [at, half, floor]);
    line([-half, at, floor], [half, at, floor]);
  }
  // Halfway lines up the walls, which say where the middle of each is.
  for (const [x, y] of [[half, 0], [-half, 0], [0, half], [0, -half]] as const) line([x, y, floor], [x, y, ceiling]);
  g.stroke();
  g.strokeStyle = '#f0a24366';
  g.beginPath();
  path(square(floor));
  path(square(ceiling));
  for (const [x, y] of square(floor)) line([x, y, floor], [x, y, ceiling]);
  g.stroke();
  // Ear level, round the walls.
  g.strokeStyle = '#f0a24388';
  g.setLineDash([4, 5]);
  g.beginPath();
  path(square(0));
  g.stroke();
  g.setLineDash([]);
  g.fillStyle = '#d9c199';
  g.font = `14px ${FONT}`;
  g.textAlign = 'left';
  g.strokeStyle = '#f0a24370';
  // Words on the floor give way to the speakers' names: each takes the first of its places that is free.
  const names = speakerNames(lens, speakers);
  const free = (x: number, y: number) => !names.some((n) => Math.abs(n.x - x) < 34 && Math.abs(n.y - y) < 16);
  for (let m = ringStep(view); m <= view; m += ringStep(view)) {
    const r = m * roomUnit(view);
    g.beginPath();
    path(Array.from({ length: 97 }, (_, i) => [r * Math.cos((i / 96) * 2 * Math.PI), r * Math.sin((i / 96) * 2 * Math.PI), floor] as Vec));
    g.stroke();
    const places = [[-0.17, -0.985], [-0.45, -0.89], [-0.71, -0.71], [0.45, -0.89], [-0.89, -0.45]] as const;
    const spots = places.map(([x, y]) => {
      const at = project(lens, [r * x, r * y, floor]);
      return [Math.min(at.x + 5, width - 24), at.y - 3] as const;
    });
    const [x, y] = spots.find(([x, y]) => free(x + 10, y)) ?? spots[0]!;
    g.fillText(`${m} m`, x, y);
    names.push({ name: '', x: x + 10, y });
  }
  g.textAlign = 'center';
  g.font = `700 13px ${FONT}`;
  g.fillStyle = '#ffd9a0';
  for (const [name, x, y] of [['FRONT', 1, 0], ['BACK', -1, 0], ['LEFT', 0, 1], ['RIGHT', 0, -1]] as const) {
    // Along its wall, from the middle outwards.
    const spots = [0, -0.3, 0.3, -0.55, 0.55].map((along) => {
      const at = project(lens, [(x || along) * DOME, (y || along) * DOME, floor]);
      return [at.x, at.y - 5] as const;
    });
    const spot = spots.find(([x, y]) => free(x, y));
    if (spot) g.fillText(name, ...spot);
  }
}

/** The room from above: rings, and your head in the middle with its nose to the front. */
export function drawPlan(g: CanvasRenderingContext2D, [cx, cy]: [number, number], full: number, view: number): void {
  g.strokeStyle = '#8a6128';
  g.fillStyle = '#d9c199';
  g.font = `14px ${FONT}`;
  g.textAlign = 'center';
  for (let m = ringStep(view); m <= view; m += ringStep(view)) {
    g.beginPath();
    g.arc(cx, cy, (m / view) * full, 0, 2 * Math.PI);
    g.stroke();
    // Low on the right, where no setup has a speaker.
    g.fillText(`${m} m`, cx + (m / view) * full * 0.93, cy + (m / view) * full * 0.37);
  }
  g.fillText('FRONT', cx, cy - full + 24);
  g.fillText('BACK', cx, cy + full - 6);
  g.fillText('LEFT', cx - full + 30, cy - 6);
  g.fillText('RIGHT', cx + full - 34, cy - 6);
  g.fillStyle = '#fff3dd';
  g.beginPath();
  g.arc(cx, cy, 10, 0, 2 * Math.PI);
  g.moveTo(cx - 5, cy - 8);
  g.lineTo(cx, cy - 17);
  g.lineTo(cx + 5, cy - 8);
  g.fill();
}

/** The dotted line to the floor and the shadow that show where something is in the room. */
function drawDrop(g: CanvasRenderingContext2D, x: number, y: number, [fx, fy]: [number, number], r: number, colour: string) {
  const alpha = g.globalAlpha;
  g.strokeStyle = colour;
  g.fillStyle = colour;
  g.lineWidth = 1;
  g.globalAlpha = alpha * 0.6;
  g.setLineDash([2, 4]);
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(fx, fy);
  g.stroke();
  g.setLineDash([]);
  g.beginPath();
  g.ellipse(fx, fy, r * 0.9, r * 0.32, 0, 0, 2 * Math.PI);
  g.stroke();
  g.globalAlpha = alpha * 0.2;
  g.fill();
  g.globalAlpha = alpha;
}


/** A soft closed shape through the points: farther out in a direction, more energy from there. */
export function drawHeat(g: CanvasRenderingContext2D, points: readonly [number, number][]): void {
  const count = points.length;
  const middle = (i: number): [number, number] => {
    const [ax, ay] = points[i % count]!;
    const [bx, by] = points[(i + 1) % count]!;
    return [(ax + bx) / 2, (ay + by) / 2];
  };
  g.fillStyle = '#ffb00024';
  g.strokeStyle = '#ffb00073';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(...middle(count - 1));
  for (let i = 0; i < count; i++) g.quadraticCurveTo(...points[i]!, ...middle(i));
  g.fill();
  g.stroke();
}

/** A recorded movement, dotted. */
export function drawPath(g: CanvasRenderingContext2D, points: readonly (readonly [number, number])[]): void {
  g.strokeStyle = '#fff3dd';
  g.setLineDash([1, 7]);
  g.lineWidth = 2.5;
  g.lineCap = 'round';
  g.beginPath();
  points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.stroke();
  g.setLineDash([]);
  g.lineWidth = 1;
  g.lineCap = 'butt';
}

export interface Look {
  colour: string;
  chosen: boolean;
  /** Drawn hollow: heard from the side it is on, not from a place. */
  dry: boolean;
  mute: boolean;
  /** Its level for the ring: 0 is silent, 1 a full turn. */
  level: number;
}

export function drawBall(g: CanvasRenderingContext2D, b: Ball, look: Look): void {
  g.globalAlpha = look.mute ? 0.4 : 1;
  if (b.floor) drawDrop(g, b.x, b.y, b.floor, b.radius, look.colour);
  if (look.chosen) {
    g.fillStyle = '#fff3dd26';
    g.beginPath();
    g.arc(b.x, b.y, b.radius + 12, 0, 2 * Math.PI);
    g.fill();
  }
  g.lineWidth = 4;
  g.strokeStyle = '#0009';
  g.beginPath();
  g.arc(b.x, b.y, b.radius + 4, 0, 2 * Math.PI);
  g.stroke();
  if (look.level > 0) {
    g.strokeStyle = '#fff3dd';
    g.beginPath();
    g.arc(b.x, b.y, b.radius + 4, -Math.PI / 2, -Math.PI / 2 + look.level * 2 * Math.PI);
    g.stroke();
  }
  g.beginPath();
  g.arc(b.x, b.y, b.radius, 0, 2 * Math.PI);
  g.fillStyle = look.dry ? '#211d18' : look.colour;
  g.fill();
  if (!look.dry) {
    // Lit from the upper left, as the room's solid things are.
    const light = g.createRadialGradient(b.x - b.radius * 0.4, b.y - b.radius * 0.45, b.radius * 0.1, b.x, b.y, b.radius);
    light.addColorStop(0, '#ffffffb0');
    light.addColorStop(0.45, '#ffffff00');
    light.addColorStop(1, '#00000070');
    g.fillStyle = light;
    g.fill();
  }
  if (look.dry || look.chosen) {
    g.strokeStyle = look.dry ? look.colour : '#fff3dd';
    g.lineWidth = look.dry ? 2 : 2.5;
    g.stroke();
  }
  g.lineWidth = 1;
  g.fillStyle = look.dry ? look.colour : '#17100a';
  g.font = `700 15px ${FONT}`;
  g.textAlign = 'center';
  g.fillText(`${b.index + 1}`, b.x, b.y + 5.5);
  g.globalAlpha = 1;
}

/**
 * A ball's name over it. While it is dragged the label is boxed and floats well above the finger,
 * so the finger never hides what is being placed.
 */
export function drawLabel(g: CanvasRenderingContext2D, b: Ball, text: string, width: number, dragged: boolean): void {
  g.font = `600 15px ${FONT}`;
  g.textAlign = 'center';
  const across = Math.min(width, g.measureText(text).width + 16);
  const left = Math.min(width - across, Math.max(0, b.x - across / 2));
  const top = dragged ? (b.y > 90 ? b.y - 78 : b.y + 46) : b.y - b.radius - 36;
  if (dragged) {
    g.fillStyle = '#322d26';
    g.fillRect(left, top, across, 26);
  }
  else {
    // Outlined, so that it reads over whatever stands behind it.
    g.strokeStyle = '#000c';
    g.lineWidth = 3;
    g.strokeText(text, left + across / 2, top + 18);
    g.lineWidth = 1;
  }
  g.fillStyle = '#fff3dd';
  g.fillText(text, left + across / 2, top + 18);
}

/** Each sound's name by its ball, on a dark plate so that it reads over anything. */
export function drawNames(g: CanvasRenderingContext2D, names: readonly Placed[], text: (index: number) => string, chosen: number): void {
  g.font = `600 13px ${FONT}`;
  g.textAlign = 'center';
  for (const n of names) {
    if (n.line) {
      g.strokeStyle = '#eceef066';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(...n.line);
      g.lineTo(Math.max(n.x, Math.min(n.line[0], n.x + n.width)), Math.max(n.y, Math.min(n.line[1], n.y + n.height)));
      g.stroke();
    }
    g.fillStyle = n.index === chosen ? '#eceef0' : '#0b0c0ed9';
    g.fillRect(n.x, n.y, n.width, n.height);
    g.fillStyle = n.index === chosen ? '#0f1012' : '#eceef0';
    g.fillText(text(n.index), n.x + n.width / 2, n.y + 12);
  }
}

/** The width of a name as `drawNames` writes it. */
export function nameWidth(g: CanvasRenderingContext2D, text: string): number {
  g.font = `600 13px ${FONT}`;
  return g.measureText(text).width;
}
