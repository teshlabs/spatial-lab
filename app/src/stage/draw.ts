// The Stage's picture: the room or the plan, the sounds in it and the energy round the head.
import type { Placed } from './labels.ts';
import { ballRadius, project, ROOM, roomUnit, type Lens, type Vec } from './room.ts';

const FONT = "'Plex Condensed', sans-serif";

export interface Ball {
  index: number;
  x: number;
  y: number;
  radius: number;
  depth: number;
  /** The floor under it, in the room view. */
  floor: [number, number] | null;
}

/** The radius of the farthest ring seen from above. */
export const planReach = (width: number, height: number) => Math.min(width, height) / 2 - 16;

const ringStep = (view: number) => (view > 6 ? 2 : 1);

export function drawRoom(g: CanvasRenderingContext2D, lens: Lens, view: number, width: number): void {
  const { floor, ceiling, front, side } = ROOM;
  const line = (a: Vec, b: Vec) => {
    const from = project(lens, a);
    const to = project(lens, b);
    g.moveTo(from.x, from.y);
    g.lineTo(to.x, to.y);
  };
  const near = -3.6;   // as far behind you as the floor is drawn
  const under = project(lens, [0, 0, floor]);
  const lamp = g.createRadialGradient(under.x, under.y, 0, under.x, under.y, width * 0.55);
  lamp.addColorStop(0, '#2ec4b62e');
  lamp.addColorStop(1, '#2ec4b600');
  g.fillStyle = lamp;
  g.beginPath();
  for (const [x, y] of [[near, side], [front, side], [front, -side], [near, -side]] as const) {
    const corner = project(lens, [x, y, floor]);
    g.lineTo(corner.x, corner.y);
  }
  g.fill();
  g.lineWidth = 1;
  g.strokeStyle = '#8793a01f';
  g.beginPath();
  for (let y = -Math.floor(side); y <= side; y++) line([near, y, floor], [front, y, floor]);
  for (let x = Math.ceil(near); x <= front; x++) line([x, -side, floor], [x, side, floor]);
  g.stroke();
  g.strokeStyle = '#8793a055';
  g.beginPath();
  for (const y of [-side, side]) {
    line([front, y, floor], [front, y, ceiling]);
    line([near, y, floor], [front, y, floor]);
    line([near, y, ceiling], [front, y, ceiling]);
  }
  line([front, -side, floor], [front, side, floor]);
  line([front, -side, ceiling], [front, side, ceiling]);
  g.stroke();

  g.fillStyle = '#8793a0';
  g.font = `14px ${FONT}`;
  g.textAlign = 'left';
  g.strokeStyle = '#8793a048';
  for (let m = ringStep(view); m <= view; m += ringStep(view)) {
    const r = m * roomUnit(view);
    g.beginPath();
    let drawing = false;
    for (let i = 0; i <= 96; i++) {
      const a = (i / 96) * 2 * Math.PI;
      const x = r * Math.cos(a);
      // The part of a ring past the front wall is not drawn.
      if (x > front) {
        drawing = false;
        continue;
      }
      const p = project(lens, [x, r * Math.sin(a), floor]);
      if (drawing) g.lineTo(p.x, p.y);
      else g.moveTo(p.x, p.y);
      drawing = true;
    }
    g.stroke();
    const label = project(lens, [-r * 0.17, -r * 0.985, floor]);
    g.fillText(`${m} m`, Math.min(label.x + 5, width - 24), label.y + 4);
  }
  const corner = project(lens, [front, side, ceiling]);
  // Below the buttons when the corner of the wall is behind them.
  g.fillText('front', corner.x + 24, Math.max(corner.y + 22, 108));
}

/** The room from above: rings, and your head in the middle with its nose to the front. */
export function drawPlan(g: CanvasRenderingContext2D, width: number, height: number, view: number): void {
  const [cx, cy] = [width / 2, height / 2];
  const full = planReach(width, height);
  g.strokeStyle = '#515861';
  g.fillStyle = '#8793a0';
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
  g.fillStyle = '#eceef0';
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

/** The listener's head in the room, its ears where the sounds are measured from. */
export function drawHead(g: CanvasRenderingContext2D, lens: Lens): void {
  const head = project(lens, [0, 0, 0]);
  const under = project(lens, [0, 0, ROOM.floor]);
  const r = ballRadius(lens, head.depth) * 0.95;
  drawDrop(g, head.x, head.y, [under.x, under.y], r, '#eceef0');
  g.fillStyle = '#b9b0a0';
  g.beginPath();
  g.arc(head.x, head.y - r - 2, r * 0.35, 0, 2 * Math.PI);
  g.fill();
  g.fillStyle = '#eceef0';
  g.strokeStyle = '#0008';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(head.x, head.y, r, 0, 2 * Math.PI);
  g.stroke();
  g.fill();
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
  g.fillStyle = '#2ec4b61c';
  g.strokeStyle = '#2ec4b655';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(...middle(count - 1));
  for (let i = 0; i < count; i++) g.quadraticCurveTo(...points[i]!, ...middle(i));
  g.fill();
  g.stroke();
}

/** A recorded movement, dotted. */
export function drawPath(g: CanvasRenderingContext2D, points: readonly (readonly [number, number])[]): void {
  g.strokeStyle = '#eceef0';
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
    g.fillStyle = '#eceef026';
    g.beginPath();
    g.arc(b.x, b.y, b.radius + 12, 0, 2 * Math.PI);
    g.fill();
  }
  const r = b.radius * 0.72;
  if (look.level > 0) {
    const glow = g.createRadialGradient(b.x, b.y, r * 0.6, b.x, b.y, r * (1.6 + 1.4 * look.level));
    glow.addColorStop(0, `${look.colour}88`);
    glow.addColorStop(1, `${look.colour}00`);
    g.fillStyle = glow;
    g.beginPath();
    g.arc(b.x, b.y, r * 3, 0, 2 * Math.PI);
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = '#eceef0';
    g.beginPath();
    g.arc(b.x, b.y, r + 4, -Math.PI / 2, -Math.PI / 2 + look.level * 2 * Math.PI);
    g.stroke();
  }
  g.beginPath();
  g.arc(b.x, b.y, r, 0, 2 * Math.PI);
  if (look.dry) g.fillStyle = '#141a20';
  else {
    const lit = g.createRadialGradient(b.x - r * 0.4, b.y - r * 0.45, r * 0.1, b.x, b.y, r);
    lit.addColorStop(0, '#ffffff');
    lit.addColorStop(0.35, look.colour);
    lit.addColorStop(1, `${look.colour}99`);
    g.fillStyle = lit;
  }
  g.fill();
  g.strokeStyle = look.chosen ? '#ffffff' : look.colour;
  g.lineWidth = look.chosen ? 3 : 1.5;
  if (look.dry) g.setLineDash([3, 3]);
  g.stroke();
  g.setLineDash([]);
  g.lineWidth = 1;
  g.fillStyle = look.dry ? '#e4e9ee' : '#0b0e11';
  g.font = `700 12px ${FONT}`;
  g.textAlign = 'center';
  g.fillText(`${b.index + 1}`, b.x, b.y + 4);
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
    g.fillStyle = '#282b30';
    g.fillRect(left, top, across, 26);
  }
  else {
    // Outlined, so that it reads over whatever stands behind it.
    g.strokeStyle = '#000c';
    g.lineWidth = 3;
    g.strokeText(text, left + across / 2, top + 18);
    g.lineWidth = 1;
  }
  g.fillStyle = '#eceef0';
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
