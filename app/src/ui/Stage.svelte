<script lang="ts">
  import { tap } from '../haptics.ts';
  import { setPanner, type Panner } from '../project.ts';
  import { PLACES_EXACT } from '../places.ts';
  import { ENVIRONMENTS, type Environment, type EnvironmentId } from '../environments.ts';
  import { ROOM_FIGURES } from '../roomFigures.ts';
  import { copy } from '../copy.ts';
  import { hasLane, hint, letGo, shown, steer, steerAll, whereAt } from '../steer.svelte.ts';
  import { movementOf } from '../movement.ts';
  import { onMount } from 'svelte';
  import { ORDER, SETUPS } from '../setups.ts';
  import { speakersOf } from '../speakers.ts';
  import { MODES, RATE, type Layout, type Mode } from '../audio/engine.ts';
  import { describe, FARTHEST, fromXyz, NEAREST, pathAt, shift, simplify, smooth, stretch, toXyz, type MotionPoint, type Spot } from '../motion.ts';
  import type { Sound } from '../project.ts';
  import { place as placeNames, type Placed } from '../stage/labels.ts';
  import { settings } from '../settings.svelte.ts';
  import { drawBall, drawHeat, drawLabel, drawNames, nameWidth, drawPath, drawPlan, drawRoom, drawSpeakerPlan, drawSpeakers, planReach, type Ball } from '../stage/draw.ts';
  import { energy, Meters, SECTORS } from '../stage/meters.ts';
  import { scene3d } from '../stage/scene.ts';
  import { ballRadius, hold, inRoom, lensFor, project, rolled, ROOM, slide, turnOf, twisted, type Lens, type Vec } from '../stage/room.ts';
  import { clearPart, app, edit, pick, player, toggle, undo } from '../state.svelte.ts';
  import NumberPad from './NumberPad.svelte';
  import Pane from './Pane.svelte';
  import GroupPanel from './GroupPanel.svelte';
  import ObjectList from './ObjectList.svelte';
  import Reasons from './Reasons.svelte';
  import RenderDialog from './RenderDialog.svelte';
  import Switch from './Switch.svelte';
  import SoundMenu from './SoundMenu.svelte';
  import Transport from './Transport.svelte';
  import { screen as device } from './screen.svelte.ts';

  const HIT = 22;   // the radius a finger gets, however small the ball is drawn
  const EDGE = 14;
  const VIEWS = [3, 6, 10];
  const MOST_ZOOM = 8;
  /** A finger this near straight ahead, behind or the side, in degrees, is taken to mean it. */
  const SNAP = 1.5;
  let heldTo: number | undefined;

  let canvas = $state<HTMLCanvasElement>();
  let width = $state(497);
  let height = $state(412);
  // A screen with room to spare, as a laptop has, shows two flat views beside the room. The sizes
  // are the window's own, since every screen is drawn as the phone's and scaled.
  const panes = $derived(device.width * device.scale >= 1200 && device.height * device.scale >= 640);

  const sounds = $derived(app.project?.sounds ?? []);
  const index = $derived(Math.min(app.selected, sounds.length - 1));
  const sound = $derived(sounds[index]);
  const view = $derived(app.stage.view);
  const above = $derived(app.stage.mode === 'above');
  let pathOpen = $state(false);
  let rendering = $state(false);
  // Looking level, from behind and from the right, a finger moves a sound across and up and down.
  const ANGLES = turnOf();
  const FROM_BEHIND = turnOf(0, 0);
  const FROM_SIDE = turnOf(-Math.PI / 2, 0);
  const looking = (turn: readonly number[]) => turn.every((v, i) => Math.abs(v - app.stage.turn[i]!) < 1e-6);
  function look(turn: readonly number[]) {
    app.stage.mode = 'room';
    app.stage.turn = turn;
  }
  const layout = $derived(app.project?.layout ?? 'free');
  const speakers = $derived(speakersOf(layout));

  const meters = new Meters();
  const heard = new Float32Array(SECTORS);

  const inMovement = (s: Sound) => movementOf(app.project!.movements, s.id);

  /** Where a sound is now: the finger has one being dragged; a playing one is where it has got to. */
  function xyzNow(s: Sound): Vec {
    return whereAt(app.project!, s, app.transport.playing ? player.heardFrame() : app.transport.frame);
  }

  const reach = () => planReach(width, height) * app.stage.zoom;
  /** Where the listener's head is, seen from above. */
  const middle = (): [number, number] => [(width / 2) * app.stage.zoom + app.stage.panX, (height / 2) * app.stage.zoom + app.stage.panY];
  /** The room's camera, zoomed and moved as the person has it. */
  function camera(): Lens {
    const { zoom, panX, panY, turn } = app.stage;
    const lens = lensFor(width, height, turn);
    return { turn, focal: lens.focal * zoom, x: lens.x * zoom + panX, y: lens.y * zoom + panY };
  }

  /** Zooms so that what is at this point on screen stays there. */
  function zoomAt(x: number, y: number, to: number) {
    const zoom = Math.min(MOST_ZOOM, Math.max(1, to));
    const by = zoom / app.stage.zoom;
    app.stage.zoom = zoom;
    pan(x - (x - app.stage.panX) * by, y - (y - app.stage.panY) * by);
  }

  /** Moves the zoomed picture, never off its own edges. */
  function pan(x: number, y: number) {
    const spare = 1 - app.stage.zoom;
    app.stage.panX = Math.min(0, Math.max(width * spare, x));
    app.stage.panY = Math.min(0, Math.max(height * spare, y));
  }

  /** The buttons zoom on the sound in hand. */
  function zoomBy(factor: number) {
    const ball = balls().find((b) => b.index === index);
    zoomAt(ball?.x ?? width / 2, ball?.y ?? height / 2, app.stage.zoom * factor);
  }

  function wheel(event: WheelEvent) {
    event.preventDefault();
    // With Shift, the wheel raises and lowers the sound in hand.
    if (event.shiftKey && sound) {
      const turn = event.deltaY || event.deltaX;
      const up = fromXyz(...xyzNow(sound)).elevation - Math.sign(turn) * 3;
      return setElevation(Math.min(90, Math.max(-90, up)));
    }
    if (app.stage.locked) return;
    const [x, y] = local(event);
    zoomAt(x, y, app.stage.zoom * Math.exp(-event.deltaY * 0.0015));
  }

  const degrees = (v: number) => `${v}°`;
  const TYPED = {
    azimuth: { label: 'Angle, left positive', min: -180, max: 180, step: 1, initial: 0, format: degrees },
    elevation: { label: 'Height', min: -90, max: 90, step: 1, initial: 0, format: degrees },
    distance: { label: 'Distance in metres', min: NEAREST, max: FARTHEST, step: 0.01, initial: 1, format: (v: number) => `${v} m` },
  };
  let typing = $state<keyof typeof TYPED | null>(null);

  function typeIn(which: keyof typeof TYPED, value: number) {
    const s = sound!;
    if (inMovement(s)) return hint(`${s.name} travels in Motion. Change its path there.`);
    const from = { start: xyzNow(s), path: s.motion ? copy(s.motion) : null, trail: null } as Drag;
    place(index, toXyz({ ...fromXyz(...xyzNow(s)), [which]: value }), from, `typed:${index}`, 0);
  }

  /** Straight ahead at ear height, the distance as it is. */
  /** One tap to a named place, at the distance it already is. A recorded movement is taken off. */
  function putAt(azimuth: number, elevation: number) {
    const distance = fromXyz(...xyzNow(sound!)).distance;
    edit((p) => Object.assign(p.sounds[index]!, { azimuth, elevation, distance, motion: null, sends: undefined }));
  }

  /** Sounds still where they arrived, straight ahead at a metre. */
  const piled = $derived(
    sounds.flatMap((s, i) =>
      !s.motion && !inMovement(s) && s.mode !== 'dry' && s.azimuth === 0 && s.elevation === 0 && s.distance === 1 ? [i] : [],
    ),
  );

  /** Fans them out round the front, then the sides and behind, and a tier higher for each full turn. */
  function spread() {
    const round = [0, 30, -30, 60, -60, 90, -90, 120, -120, 150, -150, 180];
    const which = piled.slice();
    edit((p) => {
      which.forEach((i, n) => {
        const tier = Math.floor(n / round.length) % 3;
        Object.assign(p.sounds[i]!, { azimuth: round[n % round.length]!, elevation: tier * 30, sends: undefined });
      });
    });
    // At a metre they stand close about the head, so come in to see them apart.
    if (!app.stage.locked) zoomAt(width / 2, height / 2, Math.max(app.stage.zoom, 2.2));
  }

  function centre() {
    const s = sound!;
    if (inMovement(s)) return hint(`${s.name} travels in Motion. Change its path there.`);
    const from = { start: xyzNow(s), path: s.motion ? copy(s.motion) : null, trail: null } as Drag;
    place(index, toXyz({ azimuth: 0, elevation: 0, distance: fromXyz(...xyzNow(s)).distance }), from, `centre:${index}`, 0);
  }

  // Seen from above, front is up and left is left, and distance on screen is real distance
  // whatever the height.
  function fromTop([x, y, z]: Vec): [number, number] {
    const spot = Math.hypot(x, y, z);
    const flat = Math.hypot(x, y);
    const r = (Math.min(spot, view) / view) * reach();
    const a = flat ? Math.atan2(y, x) : 0;
    return [middle()[0] - r * Math.sin(a), middle()[1] - r * Math.cos(a)];
  }

  function ball(i: number, at: Vec): Ball {
    if (above) {
      const [x, y] = fromTop(at);
      // Higher sounds are drawn larger, lower ones smaller.
      return { index: i, x, y, radius: 14 + (fromXyz(...at).elevation / 90) * 6, depth: 0, floor: null };
    }
    const lens = camera();
    const p = inRoom(at, view);
    const seen = project(lens, p);
    const under = project(lens, [p[0], p[1], ROOM.floor]);
    return {
      index: i,
      // A sound behind your back and out of the picture waits at its edge.
      x: Math.min(width - EDGE, Math.max(EDGE, seen.x)),
      y: Math.min(height - EDGE, Math.max(EDGE, seen.y)),
      radius: ballRadius(lens, seen.depth),
      depth: seen.depth,
      floor: [under.x, under.y],
    };
  }

  // A dry sound is not placed in the room, so it is only shown while it is the one in hand.
  const balls = () =>
    sounds.flatMap((s, i) => (s.mode !== 'dry' || i === index ? [ball(i, xyzNow(s))] : []))
      .sort((a, b) => (a.index === index ? 1 : b.index === index ? -1 : b.depth - a.depth));

  /** A finger's place on the canvas, in its own units whatever the screen is scaled by. */
  function local(event: MouseEvent): [number, number] {
    const box = canvas!.getBoundingClientRect();
    const scale = width / box.width;
    return [(event.clientX - box.left) * scale, (event.clientY - box.top) * scale];
  }

  interface Drag {
    pointer: number;
    index: number;
    /** From the finger to what it moves, so nothing jumps when touched. */
    grab: [number, number];
    start: Vec;
    path: MotionPoint[] | null;
    trail: MotionPoint[] | null;
    /** Where the finger has the sound. */
    at: Vec;
    moved: boolean;
    x: number;
    y: number;
    /** The others taken with it, each from where it was. */
    others?: { index: number; from: Drag }[];
    /** It was already taken: a tap without a drag lets it go. */
    taken?: boolean;
  }
  let drag: Drag | null = null;
  let gesture = 0;
  /** One key for everything a finger does between touching and lifting. */
  const dragKey = () => `drag:${gesture}`;
  let lastTap = { index: -1, at: 0 };
  /** The sound whose options are open, and where. */
  let menu = $state<{ index: number; x: number; y: number } | null>(null);
  let held: ReturnType<typeof setTimeout> | undefined;

  function open(i: number, x: number, y: number) {
    clearTimeout(held);
    drag = null;
    app.selected = i;
    lastTap.index = -1;
    menu = { index: i, x, y };
  }

  function rightClick(event: MouseEvent) {
    event.preventDefault();
    const [x, y] = local(event);
    const i = hit(x, y);
    if (i >= 0) open(i, x, y);
  }

  function place(i: number, xyz: Vec, from: Drag, key = dragKey(), within = Infinity) {
    // A sound that stays put takes its new place control by control, so that it can be written.
    if (!from.path && !from.trail) {
      const { azimuth, elevation, distance } = fromXyz(...xyz);
      return steerAll(sounds[i]!.id, { azimuth, elevation, distance }, key, within);
    }
    edit((p) => {
      const s = p.sounds[i]!;
      if (from.path && !from.trail) {
        // Dragging a moving sound carries its whole path with it.
        s.motion = shift(from.path, xyz[0] - from.start[0], xyz[1] - from.start[1], xyz[2] - from.start[2]);
        Object.assign(s, fromXyz(s.motion[0]!.x, s.motion[0]!.y, s.motion[0]!.z));
      } else {
        Object.assign(s, fromXyz(...xyz));
      }
    }, key, within);
  }

  /** The sound whose name is under the finger, with a little to spare above and below. */
  const named = (x: number, y: number) =>
    plates.find((p) => x >= p.x && x <= p.x + p.width && y >= p.y - 3 && y <= p.y + p.height + 3 && sounds[p.index])?.index;

  function hit(x: number, y: number): number {
    // Sounds piled on one spot can still each be had by name.
    const byName = named(x, y);
    if (byName !== undefined) return byName;
    let best = -1;
    let nearest = HIT;
    for (const b of balls()) {
      // The selected sound wins when several sit on top of each other.
      const d = Math.hypot(x - b.x, y - b.y) - (b.index === index ? 8 : 0);
      if (d <= nearest) {
        nearest = d;
        best = b.index;
      }
    }
    return best;
  }

  /** The point on screen that the finger takes hold of. */
  const grip = (at: Vec) => (above ? fromTop(at) : hold(camera(), at, view));

  /** Holds a sound to the straight lines through the head when it comes very close to one. */
  function snapped(at: Vec): Vec {
    const spot = fromXyz(...at);
    const line = [-180, -90, 0, 90, 180].find((a) => Math.abs(spot.azimuth - a) <= SNAP);
    // Felt as the sound arrives on a line, not all the while it rests there.
    if (line !== undefined && heldTo === undefined) tap();
    heldTo = line;
    return line === undefined ? at : toXyz({ ...spot, azimuth: line });
  }

  /** Where the sound goes when what the finger holds is brought to this point on screen. */
  function dropped(x: number, y: number, from: Vec): Vec {
    // In the room a sound slides level; from above it keeps its angle of elevation.
    if (!above) return snapped(slide(camera(), x, y, from, view, NEAREST));
    const dx = middle()[0] - x;
    const dy = middle()[1] - y;
    const distance = Math.min(FARTHEST, Math.max(NEAREST, (Math.hypot(dx, dy) / reach()) * view));
    const azimuth = (Math.atan2(dx, dy) * 180) / Math.PI;
    return snapped(toXyz({ azimuth, elevation: fromXyz(...from).elevation, distance }));
  }

  function down(event: PointerEvent) {
    // The right button opens the options.
    if (event.button > 1) return;
    const [x, y] = local(event);
    // Held however it ends, so that no finger is taken to be down after it has gone.
    canvas!.setPointerCapture(event.pointerId);
    fingers.set(event.pointerId, [x, y]);
    if (fingers.size === 2) return startPinch();
    if (drag || pinch) return;
    const i = event.button ? -1 : hit(x, y);
    if (i < 0) return startTurn(event, x, y);
    app.selected = i;
    const taken = app.picking && app.picked.includes(sounds[i]!.id);
    if (app.picking && !taken) pick(sounds[i]!.id);
    clearTimeout(held);
    held = setTimeout(() => {
      if (!drag?.moved && !app.recording && !app.picking) open(i, x, y);
    }, settings.hold);
    if (inMovement(sounds[i]!)) return hint(`${sounds[i]!.name} travels in Motion. Change its path there.`);
    gesture++;
    const s = sounds[i]!;
    const start = xyzNow(s);
    const [sx, sy] = grip(start);
    drag = {
      pointer: event.pointerId, index: i, grab: [sx - x, sy - y], start,
      path: s.motion ? copy(s.motion) : null, trail: null, at: start, moved: false, x, y, taken,
    };
    if (app.picking) {
      drag.others = sounds.flatMap((o, k) =>
        k !== i && app.picked.includes(o.id) && !inMovement(o)
          ? [{ index: k, from: { start: xyzNow(o), path: o.motion ? copy(o.motion) : null, trail: null } as Drag }]
          : [],
      );
    }
    if (app.recording && !app.picking) {
      if (!app.transport.playing) toggle();
      drag.trail = [];
      // While recording, the finger decides where the sound is, not the old path.
      edit((p) => (p.sounds[i]!.motion = null), dragKey(), Infinity);
    }
  }

  /**
   * A finger on empty space swings the room round and over, any way; seen from above, or with
   * the middle button, it moves the picture. Two taps there undo it all. Two fingers zoom and
   * move together.
   */
  let turning: { pointer: number; x: number; y: number; lastX: number; lastY: number; panX: number; panY: number; move: boolean } | null = null;
  let lastEmpty = 0;
  const fingers = new Map<number, [number, number]>();
  let pinch: { apart: number; angle: number; x: number; y: number } | null = null;
  /** How far a finger goes, in pixels, to turn the room one radian. */
  const SWING = 110;

  function startTurn(event: PointerEvent, x: number, y: number) {
    app.stage.options = false;
    pathOpen = false;
    if (app.stage.locked) return;
    if (event.timeStamp - lastEmpty < 350) {
      app.stage.turn = turnOf();
      zoomAt(0, 0, 1);
    }
    lastEmpty = event.timeStamp;
    const { panX, panY } = app.stage;
    turning = { pointer: event.pointerId, x, y, lastX: x, lastY: y, panX, panY, move: above || event.button === 1 };
  }

  function two(): { apart: number; angle: number; x: number; y: number } {
    const [[ax, ay], [bx, by]] = [...fingers.values()] as [[number, number], [number, number]];
    return { apart: Math.max(10, Math.hypot(ax - bx, ay - by)), angle: Math.atan2(by - ay, bx - ax), x: (ax + bx) / 2, y: (ay + by) / 2 };
  }

  /** A second finger means zoom and twist: whatever the first was doing stops where it is. */
  function startPinch() {
    clearTimeout(held);
    if (drag) {
      letGo(sounds[drag.index]!.id, 'azimuth', 'elevation', 'distance');
      drag = null;
    }
    turning = null;
    lastEmpty = 0;
    pinch = two();
  }

  function move(event: PointerEvent) {
    if (fingers.has(event.pointerId)) fingers.set(event.pointerId, local(event));
    if (pinch) {
      if (fingers.size < 2 || app.stage.locked) return;
      const now = two();
      pan(app.stage.panX + now.x - pinch.x, app.stage.panY + now.y - pinch.y);
      zoomAt(now.x, now.y, app.stage.zoom * (now.apart / pinch.apart));
      // The shorter way round, so that the fingers passing level does not spin the space.
      const twist = Math.atan2(Math.sin(now.angle - pinch.angle), Math.cos(now.angle - pinch.angle));
      if (!above && twist) app.stage.turn = twisted(app.stage.turn, twist);
      pinch = now;
      return;
    }
    if (turning?.pointer === event.pointerId) {
      const [x, y] = local(event);
      if (Math.hypot(x - turning.x, y - turning.y) > 4) lastEmpty = 0;
      if (turning.move) pan(turning.panX + x - turning.x, turning.panY + y - turning.y);
      else {
        app.stage.turn = rolled(app.stage.turn, (x - turning.lastX) / SWING, (y - turning.lastY) / SWING);
        [turning.lastX, turning.lastY] = [x, y];
      }
      return;
    }
    if (!drag || event.pointerId !== drag.pointer) return;
    const [x, y] = local(event);
    if (!drag.moved && Math.hypot(x - drag.x, y - drag.y) < 4) return;
    drag.moved = true;
    clearTimeout(held);
    drag.x = x;
    drag.y = y;
    const from = drag.path && !drag.trail ? drag.start : toXyz(sounds[drag.index]!);
    drag.at = dropped(x + drag.grab[0], y + drag.grab[1], from);
    place(drag.index, drag.at, drag);
    // The rest go by the same step as the one under the finger.
    for (const other of drag.others ?? []) {
      const to = other.from.start.map((v, k) => v + drag!.at[k]! - drag!.start[k]!) as Vec;
      place(other.index, to, other.from);
    }
  }

  // Sampled on every frame, not on finger movement, so that holding still is recorded too.
  function sample() {
    if (!drag?.trail || !app.transport.playing) return;
    const t = player.heardFrame() / RATE;
    const last = drag.trail.at(-1);
    // A recording stops where the song loops, so its times only ever rise.
    if (last && t <= last.t) return;
    const [x, y, z] = drag.at;
    drag.trail.push({ t, x, y, z });
  }

  function up(event: PointerEvent) {
    clearTimeout(held);
    fingers.delete(event.pointerId);
    if (turning?.pointer === event.pointerId) turning = null;
    // The finger left after a pinch does nothing until it is lifted too.
    if (!fingers.size) pinch = null;
    if (!drag || event.pointerId !== drag.pointer) return;
    sample();
    const done = drag;
    drag = null;
    for (const i of [done.index, ...(done.others ?? []).map((o) => o.index)]) letGo(sounds[i]!.id, 'azimuth', 'elevation', 'distance');
    if (app.picking) {
      if (!done.moved && done.taken && event.type === 'pointerup') pick(sounds[done.index]!.id);
      return;
    }
    if (done.trail) {
      // A tap while Record is on leaves the sound as it was.
      const points = done.moved ? simplify(done.trail) : [];
      edit((p) => {
        const s = p.sounds[done.index]!;
        s.motion = points.length > 1 ? points : done.path;
        // A new recording goes round the head until told otherwise.
        if (points.length > 1) s.through = false;
        if (points.length > 1) Object.assign(s, fromXyz(points[0]!.x, points[0]!.y, points[0]!.z));
      }, dragKey(), Infinity);
      if (points.length > 1) app.recording = false;
      return;
    }
    if (done.moved || event.type !== 'pointerup') return;
    if (lastTap.index === done.index && event.timeStamp - lastTap.at < 350) {
      open(done.index, done.x, done.y);
    } else lastTap = { index: done.index, at: event.timeStamp };
  }

  // What the flat views show and how they move a sound.
  const dots = $derived.by(() => {
    void app.transport.frame;
    return sounds.flatMap((s, i) => (s.mode !== 'dry' || i === index ? [{ index: i, at: xyzNow(s), colour: s.colour }] : []));
  });
  let taken: Drag | null = null;
  function take(i: number): boolean {
    const s = sounds[i]!;
    app.selected = i;
    if (inMovement(s)) {
      hint(`${s.name} travels in Motion. Change its path there.`);
      return false;
    }
    gesture++;
    taken = { start: xyzNow(s), path: s.motion ? copy(s.motion) : null, trail: null } as Drag;
    return true;
  }
  const carry = (i: number, at: Vec) => place(i, at, taken!);
  function release(i: number) {
    taken = null;
    letGo(sounds[i]!.id, 'azimuth', 'elevation', 'distance');
  }

  function setElevation(elevation: number) {
    const s = sound!;
    if (inMovement(s)) return hint(`${s.name} travels in Motion. Change its path there.`);
    const now = fromXyz(...xyzNow(s));
    const from = { start: xyzNow(s), path: s.motion ? copy(s.motion) : null, trail: null } as Drag;
    place(index, toXyz({ ...now, elevation }), from, `height:${index}`, 1000);
  }

  // Twice over is as sharp as the eye can tell here, and a third of the pixels of a phone's own.
  const ratio = () => Math.min(2, (window.devicePixelRatio || 1) * device.scale);

  function sized(c: HTMLCanvasElement, r: number): CanvasRenderingContext2D {
    const wide = Math.round(width * r);
    const tall = Math.round(height * r);
    if (c.width !== wide || c.height !== tall) [c.width, c.height] = [wide, tall];
    const g = c.getContext('2d')!;
    g.setTransform(r, 0, 0, r, 0, 0);
    g.clearRect(0, 0, width, height);
    return g;
  }

  // The room or the plan itself, which only changes with its size, the view and its distance.
  const behind = document.createElement('canvas');
  let behindKey = '';
  let lastRoom = '';

  /** The energy round the head as points on screen, on the floor of the room. */
  function heatPoints(): [number, number][] {
    const lens = camera();
    return Array.from(heard, (e, k) => {
      const a = (k / SECTORS) * 2 * Math.PI;
      if (above) {
        const r = e * reach() * 0.66;
        return [middle()[0] - Math.sin(a) * r, middle()[1] - Math.cos(a) * r];
      }
      const p = project(lens, [Math.cos(a) * e * 2, Math.sin(a) * e * 2, ROOM.floor]);
      return [p.x, p.y];
    });
  }

  function pathPoints(path: MotionPoint[], through: boolean): [number, number][] {
    const lens = camera();
    const start = path[0]!.t;
    const length = path.at(-1)!.t - start;
    return Array.from({ length: 101 }, (_, i) => {
      const at = pathAt(path, start + (length * i) / 100, through);
      if (above) return fromTop(at);
      const p = project(lens, inRoom(at, view));
      return [p.x, p.y];
    });
  }

  let drawn = '';
  /** Where the names are written, so that a sound can be taken by its name. */
  let plates: Placed[] = [];
  const short = (i: number) => {
    const { name } = sounds[i]!;
    return name.length > 11 ? `${name.slice(0, 10)}…` : name;
  };

  let drawnOn: HTMLCanvasElement | undefined;
  /** Counts what has arrived since the first drawing: fonts, and the listener's mesh. */
  let arrived = 0;
  const world = scene3d(() => arrived++);

  // Draws only when something that shows has changed.
  function draw() {
    // Nothing to draw on while the phone is held upright and the screen is hidden.
    if (!canvas || reach() <= 0) return;
    meters.update(app.transport.levels, sounds.length, performance.now() / 1000);
    energy(
      app.stage.heat
        ? sounds.flatMap((s, i) => {
            if (s.mode === 'dry' || meters.fill(i) === 0) return [];
            const { azimuth, distance } = fromXyz(...xyzNow(s));
            return [{ azimuth, distance, fill: meters.fill(i), lockLevel: s.lockLevel }];
          })
        : [],
      heard,
    );
    const all = balls();
    const dragged = drag?.moved ? all.find((b) => b.index === drag!.index) : undefined;
    const text = dragged ? `${sounds[dragged.index]!.name}: ${describe(fromXyz(...xyzNow(sounds[dragged.index]!)))}` : '';
    const r = ratio();
    const room = `${width},${height},${r},${app.stage.mode},${view},${app.stage.turn.map((v) => v.toFixed(3))},${app.stage.zoom.toFixed(3)},${app.stage.panX.toFixed(1)},${app.stage.panY.toFixed(1)},${layout},${arrived}`;
    const path = sound && !inMovement(sound) ? sound.motion : null;
    const key = [
      room, index, sound?.name, text, app.picking ? app.picked.join() : '',
      path ? path.reduce((sum, p) => sum + p.x * 3 + p.y * 5 + p.z * 7 + p.t, path.length) : '',
      ...all.map((b) => {
        const s = sounds[b.index]!;
        return `${b.index},${b.x.toFixed(1)},${b.y.toFixed(1)},${b.radius.toFixed(1)},${(meters.fill(b.index) * 90).toFixed(0)},${s.mode},${s.mute},${s.solo},${s.colour},${s.name}`;
      }),
      ...Array.from(heard, (e) => (e * 100).toFixed(0)),
    ].join('|');
    if (key === drawn && canvas === drawnOn) return;
    drawn = key;
    drawnOn = canvas;

    const g = sized(canvas, r);
    const scene = (on: CanvasRenderingContext2D) => {
      if (above) {
        drawPlan(on, middle(), reach(), view);
        drawSpeakerPlan(on, middle(), reach(), speakers);
      } else {
        drawRoom(on, camera(), view, width, speakers);
        const solid = world?.draw(camera(), width, height, r, speakers, layout === 'free');
        if (solid) on.drawImage(solid, 0, 0, width, height);
        drawSpeakers(on, camera(), speakers);
      }
    };
    // While the view is swinging the room is drawn straight on; once it is still it is kept,
    // so that only the sounds are drawn again.
    if (room !== lastRoom) {
      lastRoom = room;
      scene(g);
    } else {
      if (room !== behindKey) {
        behindKey = room;
        scene(sized(behind, r));
      }
      g.drawImage(behind, 0, 0, width, height);
    }
    if (app.stage.heat) drawHeat(g, heatPoints());
    if (path?.length) drawPath(g, pathPoints(path, sound!.through));
    for (const b of all) {
      const sounding = sounds[b.index]!;
      drawBall(g, b, {
        colour: sounding.colour,
        chosen: app.picking ? app.picked.includes(sounding.id) : b.index === index,
        dry: sounding.mode === 'dry',
        // With a solo on, the rest are faded as they are silent.
        mute: sounding.mute || (sounds.some((s) => s.solo) && !sounding.solo),
        level: meters.fill(b.index),
      });
    }
    // The one in hand is named first, then the nearest.
    const named = [...all].reverse().map((b) => ({ index: b.index, x: b.x, y: b.y, radius: b.radius, across: nameWidth(g, short(b.index)) }));
    plates = settings.names ? placeNames(named, [], width, height) : [];
    drawNames(g, plates, short, index);
    if (dragged) drawLabel(g, dragged, text, width, true);
  }

  onMount(() => {
    void document.fonts.ready.then(() => arrived++);
    let frame = 0;
    const loop = () => {
      sample();
      draw();
      frame = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(frame);
  });

  const now = $derived.by(() => {
    if (!sound) return null;
    // Reading the transport makes a moving sound's numbers follow the song.
    void app.transport.frame;
    return fromXyz(...xyzNow(sound));
  });

  function setPath(change: (points: MotionPoint[]) => MotionPoint[] | null) {
    edit((p) => {
      const s = p.sounds[index]!;
      s.motion = change(copy(s.motion!) as MotionPoint[]);
    });
  }

  const angle = ({ azimuth }: Spot) =>
    azimuth === 0 ? 'Front' : Math.abs(azimuth) === 180 ? 'Behind' : `${azimuth > 0 ? 'Left' : 'Right'} ${Math.abs(azimuth)}°`;

  const modeName: Record<Mode, string> = { dry: 'Dry', near: 'Near', room: 'Room', far: 'Far' };

  const figures = $derived(app.project && ROOM_FIGURES[app.project.environment]);
  const roomSource = $derived((ENVIRONMENTS as readonly Environment[]).find((e) => e.id === app.project?.environment)?.second?.source);
</script>

{#if app.project && sound && now}
  <div class={['stage', { detailed: app.stage.details, listed: app.stage.list }]}>
    <div class="plan" bind:clientWidth={width} bind:clientHeight={height}>
      <canvas
        bind:this={canvas}
        data-testid="space"
        data-turn={app.stage.turn.map((v) => v.toFixed(2)).join(' ')}
        aria-label="{above ? 'Seen from above' : 'The room'}. Drag a sound to place it."
        style:width="{width}px"
        style:height="{height}px"
        onpointerdown={down}
        onpointermove={move}
        onpointerup={up}
        onpointercancel={up}
        oncontextmenu={rightClick}
        onwheel={wheel}
      ></canvas>
      {#if menu && sounds[menu.index]}<SoundMenu {...menu} onclose={() => (menu = null)} />{/if}
      {#if rendering}<RenderDialog onclose={() => (rendering = false)} />{/if}
      {#if typing}
        <NumberPad control={TYPED[typing]} value={now[typing]} onchange={(v) => typeIn(typing!, v)} onclose={() => (typing = null)} />
      {/if}
    </div>

    <!-- Every control stands outside the room, so that nothing covers it. -->
    <div class="corner bar">
      <button aria-label="Leave the Stage" onclick={() => (app.screen = 'session')}>‹ Back</button>
      <button disabled={!app.undoable} onclick={undo}>Undo</button>
      <button aria-pressed={app.stage.list} onclick={() => (app.stage.list = !app.stage.list)}>Sounds</button>
      <button class="who" aria-pressed={app.stage.details} onclick={() => (app.stage.details = !app.stage.details)}>
        <b>{sound.name}</b>
        {#if app.recording}
          <span class="hint">Drag it while it plays</span>
        {:else if inMovement(sound)}
          <span class="hint">{sound.name} travels in Motion</span>
        {:else}
          <span>{angle(now)} · {now.elevation}° · {now.distance.toFixed(2).replace(/0$/, '')} m</span>
        {/if}
      </button>
      <Transport />
      {#if app.project.loop.on && app.project.loop.to}
        <button class="soloed" aria-label="Clear loop part" onclick={clearPart}>Part ✕</button>
      {:else}
        <button aria-pressed={app.project.loop.on} onclick={() => edit((p) => (p.loop.on = !p.loop.on))}>Loop</button>
      {/if}
      {#if piled.length > 1}<button onclick={spread}>Spread out</button>{/if}
      <Switch />
      {#if sounds.some((s) => s.solo)}
        <button
          class="soloed"
          aria-label="Solo: {sounds.filter((s) => s.solo).map((s) => s.name).join(', ')} ✕"
          onclick={() => edit((p) => p.sounds.forEach((s) => (s.solo = false)))}>Solo ✕</button
        >
      {/if}
      {#if sound.motion && !inMovement(sound) && !app.recording}
        <button aria-expanded={pathOpen} onclick={() => (pathOpen = !pathOpen)}>Path</button>
      {/if}
      <button aria-label="Lock room" aria-pressed={app.stage.locked} onclick={() => (app.stage.locked = !app.stage.locked)}>
        {app.stage.locked ? 'Locked' : 'Lock'}
      </button>
      <button aria-expanded={app.stage.options} onclick={() => (app.stage.options = !app.stage.options)}>Setup</button>
      <button class="render" onclick={() => (rendering = true)}>Render</button>
      {#if pathOpen && sound.motion && !inMovement(sound) && !app.recording}
        <div class="paths menu" role="group" aria-label="Recorded path">
          <button onclick={() => setPath(smooth)}>Smooth</button>
          <button onclick={() => setPath((p) => stretch(p, 2))}>Slower</button>
          <button onclick={() => setPath((p) => stretch(p, 0.5))}>Faster</button>
          <button aria-pressed={sound.through} onclick={() => edit((p) => (p.sounds[index]!.through = !sound.through))}>Through me</button>
          <button class="danger" aria-label="Remove path" onclick={() => setPath(() => null)}>Remove</button>
        </div>
      {/if}
      {#if app.stage.options}
        <div class="options menu" role="group" aria-label="Setup">
          <select
            aria-label="Environment"
            value={app.project.environment}
            onchange={(e) => edit((p) => (p.environment = e.currentTarget.value as EnvironmentId))}
          >
            {#each ENVIRONMENTS as place}<option value={place.id}>{place.name}</option>{/each}
          </select>
          {#if figures && app.project.rooms === 2}
            <p class="figures">
              Decay {figures.decay.toFixed(2)} s, clarity {figures.clarity > 30 ? 'over 30' : figures.clarity.toFixed(1)} dB, width {figures.width.toFixed(2)},
              measured {figures.at} m away. {roomSource}.
            </p>
          {:else if app.project.environment !== 'measured' && app.project.rooms !== 2}
            <button onclick={() => edit((p) => (p.rooms = 2))}>Use the new rooms</button>
          {/if}
          <select
            aria-label="Speaker setup"
            value={app.project.layout}
            onchange={(e) => edit((p) => (p.layout = e.currentTarget.value as Layout))}
          >
            {#each ORDER as layout}<option value={layout}>{SETUPS[layout].name}</option>{/each}
          </select>
          {#if app.project.layout !== 'free'}
            <select
              aria-label="Placement"
              value={app.project.panner ?? 'free'}
              onchange={(e) => edit((p) => setPanner(p, e.currentTarget.value as Panner))}
            >
              <option value="standard">Standard: room box</option>
              <option value="free">Free: angle and distance</option>
            </select>
          {/if}
          <button aria-pressed={!!app.project.near} onclick={() => edit((p) => (p.near = p.near ? undefined : true))}>Near the head</button>
          <button aria-label="{view} m view" onclick={() => (app.stage.view = VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length]!)}>
            {view} m view
          </button>
          <button aria-pressed={app.stage.heat} onclick={() => (app.stage.heat = !app.stage.heat)}>Heat</button>
        </div>
      {/if}
    </div>
    {#if app.stage.list}<div class="drawer list"><ObjectList /></div>{/if}
    {#if panes}
      <div class="flat">
        {#each ['above', 'front'] as const as from}
          <Pane {from} {dots} chosen={index} reach={view} ontake={take} onmove={carry} ondrop={release} />
        {/each}
      </div>
    {/if}
    <div class="corner rail">
      <div class="pair" role="group" aria-label="View">
        <button aria-pressed={!above && looking(ANGLES)} onclick={() => look(ANGLES)}>Room</button>
        <button aria-pressed={above} onclick={() => (app.stage.mode = 'above')}>Above</button>
        <button aria-pressed={!above && looking(FROM_BEHIND)} onclick={() => look(FROM_BEHIND)}>Front</button>
        <button aria-pressed={!above && looking(FROM_SIDE)} onclick={() => look(FROM_SIDE)}>Side</button>
      </div>
      <div class="pair zoom" role="group" aria-label="Zoom">
        <button aria-label="Zoom in" disabled={app.stage.zoom >= MOST_ZOOM} onclick={() => zoomBy(1.6)}>+</button>
        <button aria-label="Zoom out" disabled={app.stage.zoom <= 1} onclick={() => zoomBy(1 / 1.6)}>−</button>
        {#if app.stage.zoom > 1}
          <button aria-label="Show everything" onclick={() => zoomAt(0, 0, 1)}>{app.stage.zoom.toFixed(1)}×</button>
        {/if}
      </div>
    </div>

    {#if app.picking}
    <section class="drawer panel" aria-label="Selected sounds"><GroupPanel /></section>
    {:else if app.stage.details}
    <section class="drawer panel" aria-label="Selected object">
      <header>
        <h2>{sound.name}</h2>
        <button onclick={() => (app.screen = 'rack')}>Effects</button>
        <button onclick={() => (app.screen = 'motion')}>Motion</button>
        <button aria-label="Close" onclick={() => (app.stage.details = false)}>✕</button>
      </header>
      <div class="aids">
        <button aria-label="Put straight ahead" onclick={centre}>Centre</button>
        <button
          aria-label="Lock level"
          aria-pressed={sound.lockLevel}
          onclick={() => edit((p) => (p.sounds[index]!.lockLevel = !p.sounds[index]!.lockLevel))}>Lock level</button
        >
      </div>
      <div class="spots" role="group" aria-label="Put {sound.name}">
        {#each PLACES_EXACT.slice(0, 9) as [name, azimuth, elevation] (name)}
          <button
            aria-pressed={!sound.motion && sound.azimuth === azimuth && sound.elevation === elevation}
            onclick={() => putAt(azimuth, elevation)}>{name}</button
          >
        {/each}
      </div>
      <div class="place">
        <!-- Each can be typed, for places finer than a finger. -->
        <div class="readings" data-testid="where">
          <button onclick={() => (typing = 'azimuth')}><span>Angle</span><b>{angle(now)}</b></button>
          <button onclick={() => (typing = 'elevation')}><span>Height</span><b>{now.elevation}°</b></button>
          <button onclick={() => (typing = 'distance')}><span>Distance</span><b>{now.distance.toFixed(2).replace(/0$/, '')} m</b></button>
        </div>
        <label class="up">
          <span>Up</span>
          <input
            type="range"
            min="-90"
            max="90"
            aria-label="Height of {sound.name}"
            value={now.elevation}
            oninput={(e) => setElevation(Number(e.currentTarget.value))}
            onchange={() => letGo(sound.id, 'azimuth', 'elevation', 'distance')}
            onpointerup={() => letGo(sound.id, 'azimuth', 'elevation', 'distance')}
            ondblclick={() => setElevation(0)}
          />
        </label>
      </div>
      <div class="modes" role="group" aria-label="Headphone mode">
        {#each MODES as mode}
          <button
            aria-pressed={sound.mode === mode}
            onclick={() => edit((p) => {
              const s = p.sounds[index]!;
              s.mode = mode;
              // A song from before the modes changed may hold a sound that keeps the room out.
              s.room = 1;
            })}>{modeName[mode]}</button
          >
        {/each}
      </div>
      {#if sound.mode !== 'dry'}
        {const wide = $derived(Math.round(shown(app.project!, sound.id, 'width', app.transport.frame)))}
        <label class="width">
          <span>Width {wide}°</span>
          <input
            type="range" min="0" max="180" value={wide}
            oninput={(e) => steer(sound.id, 'width', Number(e.currentTarget.value), `width:${index}`)}
            onchange={() => letGo(sound.id, 'width')}
            onpointerup={() => letGo(sound.id, 'width')}
          />
        </label>
      {/if}
      <Reasons />
    </section>
    {/if}
  </div>
{:else}
  <p class="empty">This song has no sounds. Add some in the Console.</p>
{/if}

<style>
  /* The controls along the top and down the right; the room has all the rest. */
  .stage {
    position: relative;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto auto auto;
    grid-template-rows: auto minmax(0, 1fr);
    height: 100%;
    background: #0c0906;
  }
  .plan {
    position: relative;
    grid-area: 2 / 2;
    min-width: 0;
    min-height: 0;
    background: radial-gradient(circle at 50% 55%, #38230f, #0c0906 72%);
  }
  canvas {
    display: block;
    position: absolute;
    touch-action: none;
  }
  .corner {
    display: flex;
    gap: 4px;
    font-size: 14px;
  }
  .corner button,
  .corner select {
    font-size: 15px;
  }
  .bar {
    position: relative;
    grid-area: 1 / 1 / 2 / 6;
    z-index: 4;
    align-items: center;
    padding: 3px 6px;
    min-width: 0;
    border-bottom: 1px solid var(--line);
  }
  .bar > button {
    flex: none;
    /* Never narrower than a finger, however short the word. */
    min-width: var(--control);
    padding: 0 8px;
  }
  .bar > .render {
    color: #1c1205;
    font-weight: 700;
    background: var(--amber);
  }
  .flat {
    display: grid;
    grid-area: 2 / 3;
    grid-template-rows: repeat(2, minmax(0, 1fr));
    width: 216px;
    min-height: 0;
    border-left: 1px solid var(--line);
  }
  .rail {
    grid-area: 2 / 4;
    flex-direction: column;
    justify-content: space-between;
    padding: 3px;
    border-left: 1px solid var(--line);
  }
  .rail .pair {
    flex-direction: column;
  }
  .rail button {
    min-width: 52px;
    min-height: 0;
    height: 44px;
    padding: 0 4px;
  }
  .bar > .who {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    padding: 0 8px;
    text-align: left;
  }
  .who b,
  .who span {
    max-width: 100%;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .who span {
    font-size: 14px;
    color: #ffc46b;
  }
  /* Opened by their buttons, and gone at the next touch on the room. */
  .menu {
    position: absolute;
    top: 100%;
    right: 6px;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 4px;
    padding: 6px;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 6px;
    box-shadow: 0 6px 20px #000c;
  }
  .pair {
    display: flex;
    gap: 3px;
  }
  .soloed {
    color: var(--amber);
    border-color: var(--amber);
  }
  .hint {
    color: #ffcf8a;
  }
  .who[aria-pressed='true'] span {
    color: inherit;
  }
  .drawer {
    box-sizing: border-box;
  }
  .drawer.list {
    grid-area: 2 / 1;
    width: 170px;
    display: grid;
    min-height: 0;
  }
  .drawer.panel {
    grid-area: 2 / 5;
    width: 232px;
  }
  .aids {
    display: flex;
    flex: none;
    gap: 6px;
  }
  .aids button {
    flex: 1;
  }
  .spots {
    display: grid;
    flex: none;
    grid-template-columns: repeat(3, 1fr);
    gap: 4px;
  }
  .spots button {
    min-height: 34px;
    padding: 0 2px;
    font-size: 14px;
  }
  .panel {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-height: 0;
    padding: 6px 10px 6px 14px;
    overflow-y: auto;
    background: linear-gradient(90deg, #0b0907, #2a251e 8px, #211d18);
  }
  header {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  h2 {
    min-width: 0;
    margin: 0;
    font-size: 20px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    flex: none;
  }
  .place {
    display: flex;
    gap: 8px;
  }
  .readings {
    display: flex;
    flex-direction: column;
    gap: 4px;
    width: 120px;
  }
  .readings button {
    width: 100%;
    text-align: left;
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    padding: 2px 8px;
    background: #0f0c09;
    border-radius: 5px;
    box-shadow: inset 0 2px 4px #000;
  }
  .readings span {
    font-size: 14px;
    color: var(--muted);
  }
  .readings b {
    font-size: 18px;
    color: #ffc46b;
  }
  .up {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    font-size: 14px;
    color: var(--muted);
  }
  .up input {
    width: 40px;
    height: 78px;
    writing-mode: vertical-lr;
    direction: rtl;
    touch-action: none;
  }
  .modes {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    flex: none;
    gap: 2px;
    padding: 2px;
    background: #0f0c09;
    border-radius: 8px;
  }
  .modes button {
    min-width: 0;
    height: 40px;
    min-height: 40px;
    padding: 0;
  }
  .modes button[aria-pressed='false'] {
    background: none;
    border-color: transparent;
    box-shadow: none;
  }
  .width {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 14px;
    color: var(--muted);
    flex: none;
  }
  .width span {
    flex: none;
    width: 62px;
  }
  .width input {
    flex: 1;
    min-width: 0;
  }
  .empty {
    padding: 0 16px;
  }
  .figures {
    grid-column: 1 / -1;
    max-width: 320px;
    margin: 0;
    font-size: 14px;
    color: var(--muted);
  }
</style>
