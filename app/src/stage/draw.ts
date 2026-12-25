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
const subSpot = (n: number): Vec => [DOME * 0.62, -DOME * (0.55 + 0.22 * n), ROOM.floor + 0.16];

/** A cabinet: a box face turned to the listener, with its cone, and the channel's name. */
function cabinet(g: CanvasRenderingContext2D, lens: Lens, [x, y, z]: Vec, wide: number, tall: number, name: string) {
  const flat = Math.hypot(x, y) || 1;
  // Across the face, level and square to the line from the listener.
  const [ax, ay] = x || y ? [-y / flat, x / flat] : [0, 1];
  const corner = (side: number, up: number) => project(lens, [x + ax * side * wide, y + ay * side * wide, z + up * tall]);
  const points = [corner(-1, 1), corner(1, 1), corner(1, -1), corner(-1, -1)];
  g.beginPath();
  points.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
  g.closePath();
  g.fillStyle = '#2b2016';
  g.fill();
  g.strokeStyle = '#e8b36a';
  g.lineWidth = 1.5;
  g.stroke();
  const middle = project(lens, [x, y, z]);
  const size = Math.max(2, Math.hypot(points[1]!.x - points[0]!.x, points[1]!.y - points[0]!.y) * 0.28);
  g.beginPath();
  g.arc(middle.x, middle.y, size, 0, 2 * Math.PI);
  g.stroke();
  g.fillStyle = '#ffd9a0';
  g.font = `600 13px ${FONT}`;
  g.textAlign = 'center';
  g.fillText(name, middle.x, Math.max(...points.map((p) => p.y)) + 13);
  g.lineWidth = 1;
}

/** The setup's speakers where they stand, farthest first. */
export function drawSpeakers(g: CanvasRenderingContext2D, lens: Lens, speakers: readonly Speaker[]): void {
  let subs = 0;
  const placed = speakers.map((s) => ({ name: s.name, sub: !s.at, spot: s.at ? speakerSpot(s.at) : subSpot(subs++) }));
  for (const s of placed.sort((a, b) => project(lens, b.spot).depth - project(lens, a.spot).depth)) {
    cabinet(g, lens, s.spot, s.sub ? 0.22 : 0.14, s.sub ? 0.16 : 0.2, s.name);
  }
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

export function drawRoom(g: CanvasRenderingContext2D, lens: Lens, view: number, width: number): void {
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

  // The floor, crossed every 45 degrees.
  g.lineWidth = 1;
  g.strokeStyle = '#f0a2432e';
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * 2 * Math.PI;
    line([0, 0, floor], [DOME * Math.cos(a), DOME * Math.sin(a), floor]);
  }
  // The dome: its meridians, and the circles 30 and 60 degrees up.
  for (let i = 0; i < 8; i++) path(over((i / 8) * 2 * Math.PI));
  path(around(Math.PI / 6));
  path(around(Math.PI / 3));
  g.stroke();
  // Ear level, all the way round.
  g.strokeStyle = '#f0a24388';
  g.beginPath();
  path(around(0));
  g.stroke();
  g.fillStyle = '#d9c199';
  g.font = `14px ${FONT}`;
  g.textAlign = 'left';
  g.strokeStyle = '#f0a24370';
  for (let m = ringStep(view); m <= view; m += ringStep(view)) {
    const r = m * roomUnit(view);
    g.beginPath();
    path(Array.from({ length: 97 }, (_, i) => [r * Math.cos((i / 96) * 2 * Math.PI), r * Math.sin((i / 96) * 2 * Math.PI), floor] as Vec));
    g.stroke();
    const label = project(lens, [-r * 0.17, -r * 0.985, floor]);
    g.fillText(`${m} m`, Math.min(label.x + 5, width - 24), label.y - 3);
  }
  const ahead = project(lens, [DOME * 1.02, 0, floor]);
  g.textAlign = 'center';
  g.fillText('front', ahead.x, ahead.y - 4);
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
    g.fillText(`${m} m`, cx + (m / view) * full * 0.71 + 10, cy + (m / view) * full * 0.71 + 8);
  }
  g.fillText('front', cx, cy - full + 14);
  g.fillText('behind', cx, cy + full - 6);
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

/** A rounded limb or a ball of the listener, in metres with the ears at the origin. */
type Part = { from: Vec; to: Vec; wide: number; colour: string };

const SKIN = '#fff3dd';
const SHIRT = '#b9b0a0';
const LEGS = '#8d8476';
const CHAIR = '#6b5a45';
const PHONES = '#ffb000';
/** The head is drawn a third larger than life, so that it reads at the size of the room. */
const HEAD = 0.15;

function listener(phones: boolean): Part[] {
  const limb = (from: Vec, to: Vec, wide: number, colour: string): Part => ({ from, to, wide, colour });
  const parts = [
    limb([0, 0, 0], [0, 0, 0], HEAD * 2, SKIN),
    // The nose, which says which way the listener faces from any side.
    limb([HEAD * 0.8, 0, -0.01], [HEAD * 1.2, 0, -0.03], 0.05, SKIN),
    limb([-0.02, 0, -0.13], [-0.02, 0, -0.21], 0.09, SKIN),
    limb([-0.03, -0.17, -0.27], [-0.03, 0.17, -0.27], 0.13, SHIRT),
    limb([-0.04, 0, -0.29], [-0.06, 0, -0.56], 0.26, SHIRT),
  ];
  for (const side of [-1, 1]) {
    parts.push(
      limb([-0.03, side * 0.2, -0.28], [0.03, side * 0.24, -0.52], 0.085, SHIRT),
      limb([0.03, side * 0.24, -0.52], [0.27, side * 0.13, -0.57], 0.07, SKIN),
      limb([-0.04, side * 0.1, -0.6], [0.36, side * 0.12, -0.6], 0.13, LEGS),
      limb([0.36, side * 0.12, -0.6], [0.4, side * 0.12, -1.0], 0.1, LEGS),
      limb([0.4, side * 0.12, -1.02], [0.52, side * 0.12, -1.02], 0.07, CHAIR),
      // The chair: a leg at each corner, the sides of its seat and the posts of its back.
      limb([-0.2, side * 0.21, -0.68], [-0.2, side * 0.21, ROOM.floor], 0.03, CHAIR),
      limb([0.18, side * 0.21, -0.68], [0.18, side * 0.21, ROOM.floor], 0.03, CHAIR),
      limb([-0.2, side * 0.21, -0.68], [0.18, side * 0.21, -0.68], 0.04, CHAIR),
      limb([-0.2, side * 0.21, -0.68], [-0.22, side * 0.21, -0.22], 0.03, CHAIR),
    );
  }
  parts.push(limb([-0.22, -0.21, -0.22], [-0.22, 0.21, -0.22], 0.05, CHAIR), limb([-0.2, -0.21, -0.68], [-0.2, 0.21, -0.68], 0.04, CHAIR));
  if (phones) {
    const over = (a: number): Vec => [0, Math.sin(a) * HEAD * 1.22, Math.cos(a) * HEAD * 1.22];
    for (let i = -4; i < 4; i++) parts.push(limb(over((i / 4) * 1.45), over(((i + 1) / 4) * 1.45), 0.035, PHONES));
    for (const side of [-1, 1]) parts.push(limb([0, side * HEAD, -0.01], [0, side * HEAD * 1.3, -0.01], 0.13, PHONES));
  }
  return parts;
}

/** The listener seated at the middle of the room, turned with it, and wearing headphones in that mode. */
export function drawHead(g: CanvasRenderingContext2D, lens: Lens, phones = false): void {
  const seen = listener(phones).map((part) => ({ part, a: project(lens, part.from), b: project(lens, part.to) }));
  // Farthest first, so that the nearer side of the body covers the farther.
  seen.sort((p, q) => q.a.depth + q.b.depth - p.a.depth - p.b.depth);
  g.lineCap = 'round';
  for (const { part, a, b } of seen) {
    const wide = (part.wide * lens.focal * 2) / (a.depth + b.depth);
    // A dark edge parts each limb from the one behind it.
    // The band is one piece, so it has no edge to cut it into its parts.
    const edged = part.colour === PHONES ? ([[0, PHONES]] as const) : ([[2.5, '#0009'], [0, part.colour]] as const);
    for (const [extra, colour] of edged) {
      g.strokeStyle = colour;
      g.lineWidth = wide + extra;
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(b.x + 0.01, b.y);
      g.stroke();
    }
  }
  g.lineCap = 'butt';
  g.lineWidth = 1;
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
