<script lang="ts">
  // Sections, the loop, clips and the open lane, drawn on one canvas. Only what is on screen is
  // drawn, from the peaks kept beside each recording.
  import { copy } from '../copy.ts';
  import { isMoving, whereAt } from '../steer.svelte.ts';
  import { onMount } from 'svelte';
  import { valueAt, type Point } from '../automation.ts';
  import { RATE } from '../audio/engine.ts';
  import { fadeAt } from '../audio/compose.ts';
  import { dbToGain, songFrames, type Clip, type Sound } from '../project.ts';
  import { laneRange, laneText, laneValue, trackRows } from '../session/lanes.ts';
  import { onPeaks, peaksOf } from '../session/load-peaks.ts';
  import {
    barAt, cut, drawPoints, gridLines, laneOf, putPoint, setPoints, snapFrame, snapStep, trimEnd, trimStart,
  } from '../session/view.ts';
  import { app, edit, player } from '../state.svelte.ts';
  import SectionDialog from './SectionDialog.svelte';
  import { screen } from './screen.svelte.ts';

  /** Tall enough to be touched below the transport, which hangs over its middle. */
  const RULER = 34;
  /** How near a finger takes a grip of a marked part. */
  const GRIP = 22;
  /** How near a finger must come to a point or a clip's edge, in screen units. */
  const REACH = 14;
  /** A finger that has not moved this far has not moved. */
  const SLOP = 6;
  const HOLD = 500;
  const SECTION_COLOURS = ['#8fc0a0', '#c7a3cf', '#ffb000', '#e37a5b'];

  let canvas = $state<HTMLCanvasElement>();
  let head = $state<HTMLElement>();
  let width = $state(443);
  let height = $state(316);
  let arrived = $state(0);
  let section = $state<{ id: string | null; start: number } | null>(null);

  const view = $derived(app.timeline);
  const project = $derived(app.project!);
  const length = $derived(songFrames(project));
  const rows = $derived(trackRows(project, view, app.selected));
  const fit = $derived(Math.max(length, 10 * RATE) / width);
  const perPx = $derived(view.perPx || fit);
  const kind = $derived(project.tempo.bpm ? view.snap : view.timeSnap);
  const step = $derived(snapStep(project.tempo, kind));
  const snapped = (frame: number) => snapFrame(project.tempo, kind, frame);

  const x = (frame: number) => (frame - view.left) / perPx;
  const frameAt = (px: number) => view.left + px * perPx;
  const rowTop = (i: number) => RULER + i * view.row - view.top;

  /** The furthest the rows and the song can be scrolled. */
  const lowest = () => Math.max(0, rows.length * view.row - (height - RULER));
  const furthest = () => Math.max(0, Math.max(length, 10 * RATE) * 1.1 - width * perPx);

  function scrollTo(left: number, top: number) {
    view.left = Math.max(0, Math.min(furthest(), left));
    view.top = Math.max(0, Math.min(lowest(), top));
  }

  /** Zooms to `next` frames a pixel, keeping the frame under `px` where it is. */
  function zoomTo(next: number, px: number) {
    const at = frameAt(px);
    // From a sample to the pixel up to the whole song in a little over half the width.
    const to = Math.max(64, Math.min(fit * 1.6, next));
    view.perPx = to;
    scrollTo(at - px * to, view.top);
  }

  // A row or a song that has gone leaves nothing to look at.
  $effect(() => {
    const top = Math.min(view.top, lowest());
    const left = Math.min(view.left, furthest());
    if (top !== view.top) view.top = top;
    if (left !== view.left) view.left = left;
  });

  // ---- Gestures

  type Hit =
    | { kind: 'ruler'; section: string | null }
    | { kind: 'handle'; end: 'from' | 'to' }
    | { kind: 'clip'; sound: number; clip: Clip; edge: -1 | 0 | 1 }
    | { kind: 'point'; control: string; at: number }
    | { kind: 'lane'; control: string }
    | { kind: 'group'; id: string }
    | { kind: 'empty'; sound: number | null };

  interface Drag {
    pointer: number;
    x: number;
    y: number;
    hit: Hit;
    left: number;
    top: number;
    moved: boolean;
    /** What the movement has turned out to be. */
    doing: 'nothing' | 'pan' | 'clip' | 'loop' | 'point' | 'freehand';
    /** The lane as it was, and what has been drawn over it. */
    points: Point[];
    drawn: Point[];
    hold: ReturnType<typeof setTimeout> | undefined;
  }

  let drag: Drag | null = null;
  /** A clip as the finger has it, until it is let go. */
  let preview = $state<{ sound: number; clip: Clip } | null>(null);
  const fingers = new Map<number, [number, number]>();
  let pinch: { dx: number; dy: number; x: number; y: number; perPx: number; left: number; row: number; top: number } | null = null;
  let gesture = 0;
  let lastTap = { at: -1000, point: -1 };

  /** A finger's place on the canvas, in its own units whatever the screen is scaled by. */
  function local(e: { clientX: number; clientY: number }): [number, number] {
    const box = canvas!.getBoundingClientRect();
    const scale = width / box.width;
    return [(e.clientX - box.left) * scale, (e.clientY - box.top) * scale];
  }

  const laneY = (row: number, v: number, control: string) => {
    const { min, max, log } = laneRange(control);
    const t = log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min);
    return rowTop(row) + view.row - 6 - Math.max(0, Math.min(1, t)) * (view.row - 12);
  };

  function laneV(row: number, py: number, control: string): number {
    const { min, max, log, step } = laneRange(control);
    const t = Math.max(0, Math.min(1, (rowTop(row) + view.row - 6 - py) / (view.row - 12)));
    const v = log ? min * (max / min) ** t : min + t * (max - min);
    return Math.max(min, Math.min(max, Number((Math.round(v / step) * step).toFixed(4))));
  }

  const rowOf = (py: number) => Math.floor((py - RULER + view.top) / view.row);

  function find(px: number, py: number): Hit {
    if (py < RULER) {
      // Only the two grips move a marked part, so that a swipe along the ruler cannot make one.
      const { from, to } = project.loop;
      if (to) {
        const [a, b] = [Math.abs(px - x(from)), Math.abs(px - x(to))];
        if (Math.min(a, b) <= GRIP) return { kind: 'handle', end: a < b ? 'from' : 'to' };
      }
      const at = frameAt(px);
      const here = [...project.sections].reverse().find((s) => s.start <= at);
      return { kind: 'ruler', section: here?.id ?? null };
    }
    const row = rows[rowOf(py)];
    if (!row) return { kind: 'empty', sound: null };
    if (row.kind === 'group') return { kind: 'group', id: row.id };
    const sound = project.sounds[row.index]!;
    if (row.kind === 'lane') {
      const control = view.lane!;
      const points = laneOf(project, sound.id, control)?.points ?? [];
      const at = points.findIndex((p) => Math.hypot(x(p.t) - px, laneY(rowOf(py), p.v, control) - py) <= REACH);
      return at >= 0 ? { kind: 'point', control, at } : { kind: 'lane', control };
    }
    // The picked clip first, so that a neighbour does not take the touch meant for its end.
    // Then the last drawn, which is on top.
    const picked = sound.clips.filter((c) => c.id === view.clip);
    for (const clip of [...picked, ...[...sound.clips].reverse()]) {
      const from = x(clip.start);
      const to = x(clip.start + clip.length);
      if (px < from - 4 || px > to + 4) continue;
      // Only the picked clip is trimmed, and only when its ends can be told apart.
      const wide = view.clip === clip.id && to - from > 3 * REACH;
      const edge = wide && px - from < REACH ? -1 : wide && to - px < REACH ? 1 : 0;
      return { kind: 'clip', sound: row.index, clip, edge };
    }
    return { kind: 'empty', sound: row.index };
  }

  function down(e: PointerEvent) {
    canvas!.setPointerCapture(e.pointerId);
    const [px, py] = local(e);
    fingers.set(e.pointerId, [px, py]);
    if (fingers.size === 2) return startPinch();
    if (fingers.size > 2) return;
    const hit = find(px, py);
    gesture++;
    drag = {
      pointer: e.pointerId, x: px, y: py, hit, left: view.left, top: view.top, moved: false, doing: 'nothing',
      points: [], drawn: [], hold: undefined,
    };
    if (hit.kind === 'ruler') {
      drag.hold = setTimeout(() => {
        if (!drag || drag.moved) return;
        const old = project.sections.find((s) => s.id === hit.section);
        // Held on a section's own name, it is that one that is meant.
        section = old && px < x(old.start) + 60 ? { id: old.id, start: old.start } : { id: null, start: snapped(frameAt(px)) };
        // The dialog takes the screen, so this finger will not be seen to lift.
        fingers.delete(drag.pointer);
        drag = null;
      }, HOLD);
    }
    if (hit.kind === 'point' || hit.kind === 'lane') {
      const sound = project.sounds[app.selected]!;
      drag.points = copy(laneOf(project, sound.id, hit.control)?.points ?? []) as Point[];
    }
  }

  function decide(d: Drag, dx: number, dy: number): Drag['doing'] {
    const { hit } = d;
    if (hit.kind === 'ruler') return 'pan';
    if (hit.kind === 'handle') return 'loop';
    if (hit.kind === 'point' && view.tool !== 'cut') return 'point';
    if (hit.kind === 'lane' && view.tool === 'draw') return 'freehand';
    // A mostly upright movement scrolls, so that rows full of clips can still be scrolled.
    if (hit.kind === 'clip' && view.tool === 'move' && Math.abs(dx) >= Math.abs(dy)) return 'clip';
    return 'pan';
  }

  const lane = (hit: { control: string }, points: Point[]) => {
    const id = project.sounds[app.selected]!.id;
    edit((p) => setPoints(p, id, hit.control, points), `lane:${gesture}`, Infinity);
  };

  /** The lane point under a finger that is drawing. */
  const drawnAt = (px: number, py: number, d: Drag): Point => ({
    t: Math.max(0, Math.round(frameAt(px))),
    v: laneV(rowOf(d.y), py, (d.hit as { control: string }).control),
    join: 'line',
  });

  function move(e: PointerEvent) {
    if (!fingers.has(e.pointerId)) return;
    const [px, py] = local(e);
    fingers.set(e.pointerId, [px, py]);
    if (pinch) return pinched();
    const d = drag;
    if (!d || e.pointerId !== d.pointer) return;
    const dx = px - d.x;
    const dy = py - d.y;
    if (!d.moved) {
      if (Math.hypot(dx, dy) < SLOP) return;
      d.moved = true;
      clearTimeout(d.hold);
      d.doing = decide(d, dx, dy);
      // A freehand line starts where the finger came down.
      if (d.doing === 'freehand' && d.hit.kind === 'lane') d.drawn = [drawnAt(d.x, d.y, d)];
      if (d.doing === 'clip' && d.hit.kind === 'clip') {
        app.selected = d.hit.sound;
        view.clip = d.hit.clip.id;
      }
    }
    if (d.doing === 'pan') scrollTo(d.left - dx * perPx, d.top - dy);
    else if (d.doing === 'loop' && d.hit.kind === 'handle') {
      const at = Math.min(snapped(frameAt(px)), length);
      const { end } = d.hit;
      // The grips stop short of each other.
      const least = step || RATE / 10;
      edit(
        (p) => {
          if (end === 'from') p.loop.from = Math.max(0, Math.min(at, p.loop.to - least));
          else p.loop.to = Math.min(length, Math.max(at, p.loop.from + least));
          p.loop.on = true;
        },
        `loop:${gesture}`,
        Infinity,
      );
    } else if (d.doing === 'clip' && d.hit.kind === 'clip') {
      const { sound, clip, edge } = d.hit;
      const s = project.sounds[sound]!;
      const frames = s.takes.find((t) => t.id === clip.audio)!.frames;
      const shift = dx * perPx;
      const next =
        edge < 0 ? trimStart(clip, snapped(clip.start + shift))
        : edge > 0 ? trimEnd(clip, snapped(clip.start + clip.length + shift), frames)
        : { ...clip, start: snapped(clip.start + shift) };
      preview = { sound, clip: next };
    } else if (d.doing === 'point' && d.hit.kind === 'point') {
      const row = rowOf(d.y);
      const old = d.points[d.hit.at]!;
      const others = d.points.filter((p) => p !== old);
      const point = { ...old, t: snapped(frameAt(px)), v: laneV(row, py, d.hit.control) };
      lane(d.hit, putPoint(others, point));
    } else if (d.doing === 'freehand' && d.hit.kind === 'lane') {
      const point = drawnAt(px, py, d);
      // Going back over what has just been drawn draws it again.
      d.drawn = d.drawn.filter((p) => Math.abs(x(p.t) - px) > 3);
      d.drawn.push(point);
      const { min, max } = laneRange(d.hit.control);
      lane(d.hit, drawPoints(d.points, d.drawn, (max - min) / 100));
    }
  }

  function up(e: PointerEvent) {
    if (!fingers.delete(e.pointerId)) return;
    if (pinch) {
      if (!fingers.size) pinch = null;
      return;
    }
    const d = drag;
    if (!d || e.pointerId !== d.pointer) return;
    clearTimeout(d.hold);
    drag = null;
    if (d.doing === 'clip' && preview) {
      const { sound, clip } = preview;
      preview = null;
      if (e.type === 'pointerup') {
        edit((p) => {
          const clips = p.sounds[sound]!.clips;
          clips[clips.findIndex((c) => c.id === clip.id)] = clip;
        });
      }
    } else if (!d.moved && e.type === 'pointerup') tap(d, e.timeStamp);
    // Takes away what was shown only while the finger was down.
    draw();
  }

  function tap(d: Drag, now: number) {
    const { hit, x: px, y: py } = d;
    if (hit.kind === 'ruler') {
      const old = project.sections.find((s) => s.id === hit.section);
      const at = old && px < x(old.start) + 60 ? old.start : snapped(frameAt(px));
      app.transport.frame = Math.min(at, length);
      player.seek(app.transport.frame);
    } else if (hit.kind === 'group') {
      view.open = view.open.includes(hit.id) ? view.open.filter((id) => id !== hit.id) : [...view.open, hit.id];
    } else if (hit.kind === 'clip') {
      app.selected = hit.sound;
      view.clip = hit.clip.id;
      if (view.tool !== 'cut') return;
      const at = snapped(frameAt(px));
      const parts = cut(copy(hit.clip) as Clip, at, crypto.randomUUID());
      if (!parts) return;
      edit((p) => {
        const clips = p.sounds[hit.sound]!.clips;
        clips.splice(clips.findIndex((c) => c.id === hit.clip.id), 1, ...parts);
      });
    } else if (hit.kind === 'point') {
      // Two taps take a point away.
      if (lastTap.point === hit.at && now - lastTap.at < 350) {
        lane(hit, d.points.filter((_, i) => i !== hit.at));
        lastTap = { at: -1000, point: -1 };
      } else lastTap = { at: now, point: hit.at };
    } else if (hit.kind === 'lane') {
      if (view.tool !== 'draw') return;
      const point: Point = { t: snapped(frameAt(px)), v: laneV(rowOf(py), py, hit.control), join: 'line' };
      lane(hit, putPoint(d.points, point, 2 * perPx));
    } else if (hit.kind === 'empty') {
      view.clip = null;
      if (hit.sound !== null) app.selected = hit.sound;
    }
  }

  function startPinch() {
    if (drag) clearTimeout(drag.hold);
    drag = null;
    preview = null;
    const [a, b] = [...fingers.values()] as [[number, number], [number, number]];
    pinch = {
      dx: Math.abs(a[0] - b[0]), dy: Math.abs(a[1] - b[1]), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2,
      perPx, left: view.left, row: view.row, top: view.top,
    };
  }

  /** Two fingers zoom each way by how far apart they have moved that way, and pan by their middle. */
  function pinched() {
    if (fingers.size < 2) return;
    const p = pinch!;
    const [a, b] = [...fingers.values()] as [[number, number], [number, number]];
    const mx = (a[0] + b[0]) / 2;
    const my = (a[1] + b[1]) / 2;
    // Fingers side by side say nothing about height, and one above the other nothing about time.
    const wide = p.dx > 40 ? Math.max(20, Math.abs(a[0] - b[0])) / p.dx : 1;
    const tall = p.dy > 40 ? Math.max(20, Math.abs(a[1] - b[1])) / p.dy : 1;
    const zoom = Math.max(64, Math.min(fit * 1.6, p.perPx / wide));
    view.perPx = zoom;
    view.row = Math.max(42, Math.min(120, p.row * tall));
    scrollTo(p.left + p.x * p.perPx - mx * zoom, ((p.y - RULER + p.top) / p.row) * view.row - (my - RULER));
  }

  function wheel(e: WheelEvent) {
    e.preventDefault();
    const [px] = local(e);
    // A trackpad's pinch arrives as a wheel with Ctrl held.
    if (e.ctrlKey || e.metaKey) zoomTo(perPx * Math.exp(e.deltaY / 200), px);
    else if (e.altKey) view.row = Math.max(42, Math.min(120, view.row - e.deltaY / 4));
    else if (e.shiftKey) scrollTo(view.left + (e.deltaX || e.deltaY) * perPx, view.top);
    else scrollTo(view.left + e.deltaX * perPx, view.top + e.deltaY);
  }

  // ---- Drawing

  // Waveforms worked out at this zoom, a column a pixel from the clip's start, so that scrolling
  // over them again costs next to nothing.
  const columns = new Map<string, Float32Array>();
  let columnsAt = 0;

  /**
   * The height of what a clip plays at each pixel along it: its peaks, at its level and fades.
   * Columns not yet worked out hold -1.
   */
  function heightsOf(s: Sound, clip: Clip, zoom: number): (px: number) => number {
    const take = s.takes.find((t) => t.id === clip.audio)!;
    const peaks = peaksOf(project.id, take);
    if (!peaks) return () => 0;
    const { start, offset, length: long } = clip;
    const key = `${clip.audio} ${offset} ${long} ${clip.gainDb} ${clip.fadeIn} ${clip.fadeOut}`;
    let known = columns.get(key);
    if (!known) columns.set(key, (known = new Float32Array(Math.ceil(long / zoom) + 1).fill(-1)));
    const plain = { length: long, fadeIn: clip.fadeIn, fadeOut: clip.fadeOut };
    const gain = dbToGain(clip.gainDb);
    const first = view.left;
    return (px) => {
      const k = Math.floor((first + px * zoom - start) / zoom);
      if (k < 0 || k >= known.length) return 0;
      if (known[k]! < 0) {
        const to = Math.min(long, (k + 1) * zoom);
        const from = k * zoom;
        known[k] = to <= from ? 0 : peaks.height(offset + from, offset + to) * Math.sqrt(gain * fadeAt(plain, Math.min(long - 1, from)));
      }
      return known[k]!;
    };
  }

  function box(g: CanvasRenderingContext2D, from: number, to: number, y: number, h: number, colour: string, picked: boolean) {
    g.beginPath();
    g.roundRect(from + 0.5, y + 0.5, Math.max(1, to - from - 1), h - 1, 4);
    g.fillStyle = colour;
    g.globalAlpha = 0.2;
    g.fill();
    g.globalAlpha = picked ? 1 : 0.75;
    g.strokeStyle = picked ? '#fff3dd' : colour;
    g.lineWidth = picked ? 2 : 1;
    g.stroke();
    g.globalAlpha = 1;
  }

  /** A waveform between two edges, mirrored about the middle. */
  function wave(g: CanvasRenderingContext2D, from: number, to: number, mid: number, half: number, colour: string, at: (px: number) => number) {
    const first = Math.max(0, Math.floor(from));
    const last = Math.min(width, Math.ceil(to));
    if (last <= first) return;
    const heights = Array.from({ length: last - first }, (_, i) => Math.max(0.5, at(first + i) * half));
    g.beginPath();
    heights.forEach((h, i) => g.lineTo(first + i + 0.5, mid - h));
    for (let i = heights.length - 1; i >= 0; i--) g.lineTo(first + i + 0.5, mid + heights[i]!);
    g.closePath();
    g.fillStyle = colour;
    g.globalAlpha = 0.88;
    g.fill();
    g.globalAlpha = 1;
  }

  function drawSound(g: CanvasRenderingContext2D, index: number, y: number) {
    const s = project.sounds[index]!;
    const h = view.row;
    const clips = s.clips.map((c) => (preview?.sound === index && preview.clip.id === c.id ? preview.clip : c));
    for (const clip of clips) {
      const from = x(clip.start);
      const to = x(clip.start + clip.length);
      if (to < 0 || from > width) continue;
      box(g, from, to, y + 3, h - 6, s.colour, view.clip === clip.id);
      wave(g, from, to, y + h / 2, h / 2 - 6, s.colour, heightsOf(s, clip, perPx));
      if (isMoving(s)) movement(g, s, from, to, y, h);
    }
  }

  /** The angle of a movement, dotted across the clips it moves: left is up. */
  function movement(g: CanvasRenderingContext2D, s: Sound, from: number, to: number, y: number, h: number) {
    g.beginPath();
    for (let px = Math.max(0, from); px <= Math.min(width, to); px += 4) {
      const [mx, my] = whereAt(project, s, frameAt(px));
      g.lineTo(px, y + h / 2 - (Math.atan2(my, mx) / Math.PI) * (h / 2 - 7));
    }
    g.setLineDash([1, 4]);
    g.lineCap = 'round';
    g.lineWidth = 2;
    g.strokeStyle = '#fff3dd';
    g.stroke();
    g.setLineDash([]);
  }

  function drawGroup(g: CanvasRenderingContext2D, members: number[], y: number) {
    const sounds = members.map((i) => project.sounds[i]!);
    const from = x(Math.min(...sounds.flatMap((s) => s.clips.map((c) => c.start))));
    const to = x(Math.max(0, ...sounds.flatMap((s) => s.clips.map((c) => c.start + c.length))));
    if (to < 0 || from > width || to <= from) return;
    const colour = sounds[0]!.colour;
    box(g, from, to, y + 3, view.row - 6, colour, false);
    const zoom = perPx;
    const parts = sounds.flatMap((s) => s.clips.map((c) => heightsOf(s, c, zoom)));
    wave(g, from, to, y + view.row / 2, view.row / 2 - 6, colour, (px) => {
      let highest = 0;
      for (const at of parts) highest = Math.max(highest, at(px));
      return highest;
    });
  }

  function drawLane(g: CanvasRenderingContext2D, row: number, index: number) {
    const s = project.sounds[index]!;
    const control = view.lane!;
    const y = rowTop(row);
    const points = laneOf(project, s.id, control)?.points ?? [];
    const set = laneValue(s, control);
    g.fillStyle = 'rgb(255 176 0 / 5%)';
    g.fillRect(0, y, width, view.row);
    // Where the control stands without the lane.
    g.setLineDash([3, 5]);
    g.strokeStyle = '#5a4a30';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(0, laneY(row, set, control));
    g.lineTo(width, laneY(row, set, control));
    g.stroke();
    g.setLineDash([]);
    if (!points.length) return;
    g.strokeStyle = '#ffb000';
    g.lineWidth = 2.4;
    g.beginPath();
    const turn = control === 'azimuth' ? 360 : 0;
    let last = 0;
    for (let px = 0; px <= width + 3; px += 3) {
      const v = valueAt(points, frameAt(px), turn);
      // A jump from one side behind to the other is not a line across the lane.
      if (turn && px && Math.abs(v - last) > 180) g.moveTo(px, laneY(row, v, control));
      else g.lineTo(px, laneY(row, v, control));
      last = v;
    }
    g.stroke();
    for (const p of points) {
      const px = x(p.t);
      if (px < -8 || px > width + 8) continue;
      g.beginPath();
      g.arc(px, laneY(row, p.v, control), 5.5, 0, 2 * Math.PI);
      g.fillStyle = '#ffb000';
      g.fill();
      g.strokeStyle = '#fff3dd';
      g.lineWidth = 1.5;
      g.stroke();
    }
    if (drag?.doing === 'point' || drag?.doing === 'freehand') {
      const [px, py] = [...fingers.values()][0] ?? [0, 0];
      const text = laneText(control, laneV(row, py, control));
      g.font = '600 14px "Barlow Condensed"';
      const w = g.measureText(text).width + 10;
      const lx = Math.min(width - w, Math.max(0, px - w / 2));
      g.fillStyle = '#0f0b07';
      g.fillRect(lx, Math.max(RULER, y - 16), w, 16);
      g.fillStyle = '#ffc46b';
      g.fillText(text, lx + 5, Math.max(RULER, y - 16) + 12);
    }
  }

  /** Lines at the beats and bars, or at round times when there is no tempo. */
  function grid(g: CanvasRenderingContext2D) {
    const { tempo } = project;
    let lines: { frame: number; strong: boolean }[] = [];
    if (tempo.bpm) lines = gridLines({ ...tempo, bpm: tempo.bpm }, view.left, frameAt(width), 12 * perPx);
    else {
      const gap = [0.1, 0.5, 1, 5, 10, 60].map((s) => s * RATE).find((f) => f / perPx >= 28);
      for (let k = Math.ceil(view.left / gap!); gap && k * gap < frameAt(width); k++) lines.push({ frame: k * gap, strong: false });
    }
    g.lineWidth = 1;
    for (const line of lines) {
      const px = Math.round(x(line.frame)) + 0.5;
      g.strokeStyle = line.strong ? '#3a3228' : '#241f19';
      g.beginPath();
      g.moveTo(px, RULER);
      g.lineTo(px, height);
      g.stroke();
    }
  }

  function ruler(g: CanvasRenderingContext2D) {
    g.fillStyle = '#17130f';
    g.fillRect(0, 0, width, RULER);
    g.font = '600 14px "Barlow Condensed"';
    const { sections, tempo } = project;
    if (!sections.length) {
      // Until there are sections, the ruler says where in the song it is.
      g.fillStyle = '#8d8272';
      if (tempo.bpm) {
        for (const line of gridLines({ ...tempo, bpm: tempo.bpm }, view.left, frameAt(width), 30 * perPx, false)) {
          g.fillText(String(line.bar), x(line.frame) + 3, RULER - 8);
        }
      } else {
        const gap = [1, 5, 10, 30, 60, 300].map((s) => s * RATE).find((f) => f / perPx >= 36);
        for (let k = Math.ceil(view.left / gap!); gap && k * gap < frameAt(width); k++) {
          const s = (k * gap) / RATE;
          g.fillText(`${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`, x(k * gap) + 3, RULER - 8);
        }
      }
    }
    sections.forEach((s, i) => {
      const from = x(s.start);
      const to = x(sections[i + 1]?.start ?? Math.max(length, s.start + RATE));
      if (to < 0 || from > width) return;
      g.beginPath();
      g.roundRect(from + 1, RULER - 22, Math.max(2, to - from - 2), 17, 3);
      g.fillStyle = SECTION_COLOURS[i % SECTION_COLOURS.length]!;
      g.globalAlpha = 0.34;
      g.fill();
      g.globalAlpha = 1;
      g.fillStyle = '#f3eadb';
      g.save();
      g.clip();
      g.fillText(s.name, Math.max(from, 0) + 7, RULER - 9);
      g.restore();
    });
    const { loop } = project;
    g.fillStyle = loop.on ? '#ffb000' : '#5a5044';
    if (!loop.to) return void g.fillRect(x(0), RULER - 3, x(length) - x(0), 3);
    g.fillRect(x(loop.from), RULER - 5, x(loop.to) - x(loop.from), 5);
    for (const at of [loop.from, loop.to]) {
      g.beginPath();
      g.arc(x(at), RULER - 10, 9, 0, 2 * Math.PI);
      g.fill();
    }
  }

  function draw() {
    if (!canvas || width <= 0 || height <= 0) return;
    const ratio = Math.min(3, window.devicePixelRatio * screen.scale);
    const w = Math.round(width * ratio);
    const h = Math.round(height * ratio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    if (columnsAt !== perPx) {
      columns.clear();
      columnsAt = perPx;
    }
    const g = canvas.getContext('2d')!;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.fillStyle = '#100e0b';
    g.fillRect(0, 0, width, height);
    grid(g);
    const first = Math.max(0, Math.floor(view.top / view.row));
    for (let i = first; i < rows.length && rowTop(i) < height; i++) {
      const row = rows[i]!;
      const y = rowTop(i);
      g.fillStyle = '#0d0b09';
      g.fillRect(0, y + view.row - 1, width, 1);
      if (row.kind === 'sound') drawSound(g, row.index, y);
      else if (row.kind === 'group') drawGroup(g, row.members, y);
      else drawLane(g, i, row.index);
    }
    ruler(g);
  }

  $effect(() => {
    void arrived;
    draw();
  });

  onMount(() => {
    const stop = onPeaks(() => arrived++);
    // Text drawn before the font arrived is drawn again.
    void document.fonts.load('600 14px "Barlow Condensed"').then(() => arrived++);
    let raf = 0;
    const follow = () => {
      const frame = app.transport.playing ? player.heardFrame() : app.transport.frame;
      // Turns the page when the song plays off the edge, unless a finger is at work.
      if (app.transport.playing && !drag && !pinch && (x(frame) > width - 8 || x(frame) < 0)) scrollTo(frame - 20 * perPx, view.top);
      if (head) {
        head.style.transform = `translateX(${x(frame)}px)`;
        head.hidden = x(frame) < 0 || x(frame) > width;
      }
      raf = requestAnimationFrame(follow);
    };
    raf = requestAnimationFrame(follow);
    return () => {
      stop();
      cancelAnimationFrame(raf);
      clearTimeout(drag?.hold);
    };
  });
</script>

<div class="timeline" bind:clientWidth={width} bind:clientHeight={height}>
  <canvas
    bind:this={canvas}
    data-testid="timeline"
    data-left={view.left}
    data-per-px={perPx}
    data-row={view.row}
    aria-label="Timeline with sections, a loop, clips, movement and an automation lane"
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={up}
    onlostpointercapture={up}
    onwheel={wheel}
  ></canvas>
  <div class="playhead" bind:this={head} aria-hidden="true"></div>
</div>

{#if section}
  <SectionDialog {...section} onclose={() => (section = null)} />
{/if}

<style>
  .timeline {
    position: relative;
    overflow: hidden;
    min-width: 0;
    min-height: 0;
  }
  canvas {
    display: block;
    width: 100%;
    height: 100%;
    touch-action: none;
  }
  .playhead {
    position: absolute;
    top: 0;
    bottom: 0;
    left: -0.75px;
    width: 1.5px;
    background: #ffb648;
    pointer-events: none;
  }
  .playhead::before {
    content: '';
    position: absolute;
    left: -5.25px;
    border: 6px solid transparent;
    border-top: 9px solid #ffb648;
  }
</style>
