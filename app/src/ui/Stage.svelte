<script lang="ts">
  import { ENVIRONMENTS, type EnvironmentId } from '../environments.ts';
  import { copy } from '../copy.ts';
  import { hasLane, hint, letGo, shown, steer, steerAll, whereAt } from '../steer.svelte.ts';
  import { movementOf } from '../movement.ts';
  import { onMount } from 'svelte';
  import { ORDER, SETUPS } from '../setups.ts';
  import { MODES, RATE, type Layout, type Mode } from '../audio/engine.ts';
  import { describe, FARTHEST, fromXyz, NEAREST, pathAt, shift, simplify, smooth, stretch, toXyz, type MotionPoint, type Spot } from '../motion.ts';
  import type { Sound } from '../project.ts';
  import { place as placeNames } from '../stage/labels.ts';
  import { settings } from '../settings.svelte.ts';
  import { drawBall, drawHead, drawHeat, drawLabel, drawNames, nameWidth, drawPath, drawPlan, drawRoom, planReach, type Ball } from '../stage/draw.ts';
  import { energy, Meters, SECTORS } from '../stage/meters.ts';
  import { ballRadius, hold, inRoom, lensFor, project, ROOM, slide, type Vec } from '../stage/room.ts';
  import { app, edit, player, toggle } from '../state.svelte.ts';
  import ObjectList from './ObjectList.svelte';
  import Reasons from './Reasons.svelte';
  import SoundMenu from './SoundMenu.svelte';
  import Transport from './Transport.svelte';
  import { screen as device } from './screen.svelte.ts';

  const HIT = 22;   // the radius a finger gets, however small the ball is drawn
  const EDGE = 14;
  const VIEWS = [3, 6, 10];

  let canvas = $state<HTMLCanvasElement>();
  let width = $state(497);
  let height = $state(412);

  const sounds = $derived(app.project?.sounds ?? []);
  const index = $derived(Math.min(app.selected, sounds.length - 1));
  const sound = $derived(sounds[index]);
  const view = $derived(app.stage.view);
  const above = $derived(app.stage.mode === 'above');
  const dry = $derived(sounds.filter((s) => s.mode === 'dry').map((s) => s.name));

  const meters = new Meters();
  const heard = new Float32Array(SECTORS);

  const inMovement = (s: Sound) => movementOf(app.project!.movements, s.id);

  /** Where a sound is now: the finger has one being dragged; a playing one is where it has got to. */
  function xyzNow(s: Sound): Vec {
    return whereAt(app.project!, s, app.transport.playing ? player.heardFrame() : app.transport.frame);
  }

  const reach = () => planReach(width, height);

  // Seen from above, front is up and left is left, and distance on screen is real distance
  // whatever the height.
  function fromTop([x, y, z]: Vec): [number, number] {
    const spot = Math.hypot(x, y, z);
    const flat = Math.hypot(x, y);
    const r = (Math.min(spot, view) / view) * reach();
    const a = flat ? Math.atan2(y, x) : 0;
    return [width / 2 - r * Math.sin(a), height / 2 - r * Math.cos(a)];
  }

  function ball(i: number, at: Vec): Ball {
    if (above) {
      const [x, y] = fromTop(at);
      // Higher sounds are drawn larger, lower ones smaller.
      return { index: i, x, y, radius: 14 + (fromXyz(...at).elevation / 90) * 6, depth: 0, floor: null };
    }
    const lens = lensFor(width, height, app.stage.yaw);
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

  function hit(x: number, y: number): number {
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
  const grip = (at: Vec) => (above ? fromTop(at) : hold(lensFor(width, height, app.stage.yaw), at, view));

  /** Where the sound goes when what the finger holds is brought to this point on screen. */
  function dropped(x: number, y: number, from: Vec): Vec {
    // In the room a sound slides level; from above it keeps its angle of elevation.
    if (!above) return slide(lensFor(width, height, app.stage.yaw), x, y, from, view, NEAREST);
    const dx = width / 2 - x;
    const dy = height / 2 - y;
    const distance = Math.min(FARTHEST, Math.max(NEAREST, (Math.hypot(dx, dy) / reach()) * view));
    const azimuth = (Math.atan2(dx, dy) * 180) / Math.PI;
    return toXyz({ azimuth, elevation: fromXyz(...from).elevation, distance });
  }

  function down(event: PointerEvent) {
    if (drag) return;
    // The other buttons open the options.
    if (event.button > 0) return;
    const [x, y] = local(event);
    const i = hit(x, y);
    if (i < 0) return startTurn(event, x);
    app.selected = i;
    clearTimeout(held);
    held = setTimeout(() => {
      if (!drag?.moved && !app.recording) open(i, x, y);
    }, settings.hold);
    if (inMovement(sounds[i]!)) return hint(`${sounds[i]!.name} travels in Motion. Change its path there.`);
    gesture++;
    canvas!.setPointerCapture(event.pointerId);
    const s = sounds[i]!;
    const start = xyzNow(s);
    const [sx, sy] = grip(start);
    drag = {
      pointer: event.pointerId, index: i, grab: [sx - x, sy - y], start,
      path: s.motion ? copy(s.motion) : null, trail: null, at: start, moved: false, x, y,
    };
    if (app.recording) {
      if (!app.transport.playing) toggle();
      drag.trail = [];
      // While recording, the finger decides where the sound is, not the old path.
      edit((p) => (p.sounds[i]!.motion = null), dragKey(), Infinity);
    }
  }

  /** A finger on empty space turns the whole view; two taps there face the front again. */
  let turning: { pointer: number; from: number; yaw: number } | null = null;
  let lastEmpty = 0;

  function startTurn(event: PointerEvent, x: number) {
    if (above) return;
    if (event.timeStamp - lastEmpty < 350) app.stage.yaw = 0;
    lastEmpty = event.timeStamp;
    canvas!.setPointerCapture(event.pointerId);
    turning = { pointer: event.pointerId, from: x, yaw: app.stage.yaw };
  }

  function move(event: PointerEvent) {
    if (turning?.pointer === event.pointerId) {
      const [x] = local(event);
      if (Math.abs(x - turning.from) > 4) lastEmpty = 0;
      app.stage.yaw = turning.yaw + (x - turning.from) * 0.01;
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
    if (turning?.pointer === event.pointerId) turning = null;
    if (!drag || event.pointerId !== drag.pointer) return;
    sample();
    const done = drag;
    drag = null;
    letGo(sounds[done.index]!.id, 'azimuth', 'elevation', 'distance');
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

  function setElevation(elevation: number) {
    const s = sound!;
    if (inMovement(s)) return hint(`${s.name} travels in Motion. Change its path there.`);
    const now = fromXyz(...xyzNow(s));
    const from = { start: xyzNow(s), path: s.motion ? copy(s.motion) : null, trail: null } as Drag;
    place(index, toXyz({ ...now, elevation }), from, `height:${index}`, 1000);
  }

  const ratio = () => Math.min(3, (window.devicePixelRatio || 1) * device.scale);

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

  /** The energy round the head as points on screen, on the floor of the room. */
  function heatPoints(): [number, number][] {
    const lens = lensFor(width, height, app.stage.yaw);
    return Array.from(heard, (e, k) => {
      const a = (k / SECTORS) * 2 * Math.PI;
      if (above) {
        const r = e * reach() * 0.66;
        return [width / 2 - Math.sin(a) * r, height / 2 - Math.cos(a) * r];
      }
      const p = project(lens, [Math.cos(a) * e * 2, Math.sin(a) * e * 2, ROOM.floor]);
      return [p.x, p.y];
    });
  }

  function pathPoints(path: MotionPoint[], through: boolean): [number, number][] {
    const lens = lensFor(width, height, app.stage.yaw);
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
  const short = (i: number) => {
    const { name } = sounds[i]!;
    return name.length > 11 ? `${name.slice(0, 10)}…` : name;
  };

  /** The controls lying over the plan, which names keep clear of. */
  function covered() {
    const plan = canvas!.parentElement!;
    return [...plan.querySelectorAll<HTMLElement>('.corner > *, .paths, .hint, .dry')].map((e) => ({
      x: e.offsetLeft + (e.parentElement === plan ? 0 : e.parentElement!.offsetLeft),
      y: e.offsetTop + (e.parentElement === plan ? 0 : e.parentElement!.offsetTop),
      width: e.offsetWidth,
      height: e.offsetHeight,
    }));
  }
  let drawnOn: HTMLCanvasElement | undefined;
  let fonts = 0;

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
    const room = `${width},${height},${r},${app.stage.mode},${view},${app.stage.yaw.toFixed(3)},${fonts}`;
    const path = sound && !inMovement(sound) ? sound.motion : null;
    const key = [
      room, index, sound?.name, text,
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

    if (room !== behindKey) {
      behindKey = room;
      const b = sized(behind, r);
      if (above) drawPlan(b, width, height, view);
      else drawRoom(b, lensFor(width, height, app.stage.yaw), view, width);
    }
    const g = sized(canvas, r);
    g.drawImage(behind, 0, 0, width, height);
    if (app.stage.heat) drawHeat(g, heatPoints());
    if (path?.length) drawPath(g, pathPoints(path, sound!.through));
    // In the room your head stands among the sounds: farther ones go behind it.
    const lens = lensFor(width, height, app.stage.yaw);
    const headDepth = project(lens, [0, 0, 0]).depth;
    let headDrawn = above;
    for (const b of all) {
      if (!headDrawn && (b.depth < headDepth || b.index === index)) {
        drawHead(g, lens);
        headDrawn = true;
      }
      const sounding = sounds[b.index]!;
      drawBall(g, b, {
        colour: sounding.colour,
        chosen: b.index === index,
        dry: sounding.mode === 'dry',
        // With a solo on, the rest are faded as they are silent.
        mute: sounding.mute || (sounds.some((s) => s.solo) && !sounding.solo),
        level: meters.fill(b.index),
      });
    }
    if (!headDrawn) drawHead(g, lens);
    // The one in hand is named first, then the nearest.
    const named = [...all].reverse().map((b) => ({ index: b.index, x: b.x, y: b.y, radius: b.radius, across: nameWidth(g, short(b.index)) }));
    if (settings.names) drawNames(g, placeNames(named, covered(), width, height), short, index);
    if (dragged) drawLabel(g, dragged, text, width, true);
  }

  onMount(() => {
    void document.fonts.ready.then(() => fonts++);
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
</script>

{#if app.project && sound && now}
  <div class={['stage', { full: app.stage.full }]}>
    <ObjectList />

    <div class="plan" bind:clientWidth={width} bind:clientHeight={height}>
      <canvas
        bind:this={canvas}
        data-testid="space"
        aria-label="{above ? 'Seen from above' : 'The room'}. Drag a sound to place it."
        style:width="{width}px"
        style:height="{height}px"
        onpointerdown={down}
        onpointermove={move}
        onpointerup={up}
        onpointercancel={up}
        oncontextmenu={rightClick}
      ></canvas>
      {#if menu && sounds[menu.index]}<SoundMenu {...menu} onclose={() => (menu = null)} />{/if}
      <div class="corner left">
        <div class="pair" role="group" aria-label="View">
          <button aria-pressed={!above} onclick={() => (app.stage.mode = 'room')}>Room</button>
          <button aria-pressed={above} onclick={() => (app.stage.mode = 'above')}>Above</button>
        </div>
        <button aria-label="{view} m view" onclick={() => (app.stage.view = VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length]!)}>
          {view} m view
        </button>
        <button
          aria-label="Lock level"
          aria-pressed={sound.lockLevel}
          onclick={() => edit((p) => (p.sounds[index]!.lockLevel = !p.sounds[index]!.lockLevel))}>Lock level</button
        >
      </div>
      <!-- The bar is hidden in full screen, so the transport comes here. -->
      {#if app.stage.full}<div class="float"><Transport compact /></div>{/if}
      <button class="expand" aria-pressed={app.stage.full} onclick={() => (app.stage.full = !app.stage.full)}>
        {app.stage.full ? 'Exit full screen' : 'Full screen'}
      </button>
      <div class="corner right">
        <select
          aria-label="Environment"
          value={app.project.environment}
          onchange={(e) => edit((p) => (p.environment = e.currentTarget.value as EnvironmentId))}
        >
          {#each ENVIRONMENTS as place}<option value={place.id}>{place.name}</option>{/each}
        </select>
        <select
          aria-label="Speaker setup"
          value={app.project.layout}
          onchange={(e) => edit((p) => (p.layout = e.currentTarget.value as Layout))}
        >
          {#each ORDER as layout}<option value={layout}>{SETUPS[layout].name}</option>{/each}
        </select>
        <button aria-pressed={app.stage.heat} onclick={() => (app.stage.heat = !app.stage.heat)}>Heat</button>
      </div>
      {#if sounds.some((s) => s.solo)}
        <button class="soloed" onclick={() => edit((p) => p.sounds.forEach((s) => (s.solo = false)))}>
          Solo: {sounds.filter((s) => s.solo).map((s) => s.name).join(', ')} ✕
        </button>
      {/if}
      {#if dry.length}<p class="dry">Dry: {dry.join(', ')}</p>{/if}
      {#if app.recording}
        <p class="hint">Drag {sound.name} while the song plays.</p>
      {:else if inMovement(sound)}
        <p class="hint">{sound.name} travels in Motion.</p>
      {:else if sound.motion}
        <div class="paths" role="group" aria-label="Recorded path">
          <button onclick={() => setPath(smooth)}>Smooth</button>
          <button onclick={() => setPath((p) => stretch(p, 2))}>Slower</button>
          <button onclick={() => setPath((p) => stretch(p, 0.5))}>Faster</button>
          <button aria-pressed={sound.through} onclick={() => edit((p) => (p.sounds[index]!.through = !sound.through))}>Through me</button>
          <button class="danger" aria-label="Remove path" onclick={() => setPath(() => null)}>Remove</button>
        </div>
      {:else if app.side === 'stereo'}
        <p class="hint">Playing Stereo. Placements are heard in Space.</p>
      {:else if !app.transport.playing}
        <p class="hint">Press play to hear it</p>
      {/if}
    </div>

    <section class="panel" aria-label="Selected object">
      <header>
        <h2>{sound.name}</h2>
        <button onclick={() => (app.screen = 'rack')}>Effects</button>
        <button onclick={() => (app.screen = 'motion')}>Motion</button>
      </header>
      <div class="place">
        <div class="readings" data-testid="where">
          <div><span>Angle</span><b>{angle(now)}</b></div>
          <div><span>Height</span><b>{now.elevation}°</b></div>
          <div><span>Distance</span><b>{now.distance.toFixed(1)} m</b></div>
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
  </div>
{:else}
  <p class="empty">This song has no sounds. Add some in the Console.</p>
{/if}

<style>
  .stage {
    display: grid;
    grid-template-columns: 158px minmax(0, 1fr) 204px;
    height: 100%;
  }
  .plan {
    position: relative;
    min-width: 0;
    min-height: 0;
    background: #08090a;
  }
  canvas {
    display: block;
    position: absolute;
    touch-action: none;
  }
  .corner {
    position: absolute;
    top: 8px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 14px;
  }
  .corner button,
  .corner select {
    font-size: 15px;
  }
  .corner.left {
    left: 8px;
    align-items: flex-start;
  }
  .corner.right {
    right: 8px;
    align-items: flex-end;
  }
  .pair {
    display: flex;
    gap: 3px;
    padding: 3px;
    border-radius: 3px;
    background: #0c0d0ecc;
  }
  .pair button {
    min-width: 50px;
    padding: 0 6px;
  }
  .soloed {
    position: absolute;
    top: 8px;
    left: 50%;
    translate: -50% 0;
    max-width: 40%;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--amber);
    border-color: var(--amber);
  }
  .paths {
    position: absolute;
    right: 8px;
    bottom: 8px;
    display: flex;
    gap: 4px;
  }
  .paths button {
    padding: 0 8px;
    font-size: 14px;
  }
  .hint,
  .dry {
    position: absolute;
    bottom: 8px;
    margin: 0;
    font-size: 14px;
    pointer-events: none;
  }
  .hint {
    right: 12px;
    color: #ffcf8a;
  }
  .dry {
    left: 10px;
    max-width: 45%;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--muted);
  }
  .panel {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-height: 0;
    padding: 6px 10px 6px 14px;
    overflow-y: auto;
    background: var(--bg);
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
  .readings div {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    padding: 2px 8px;
    background: #0b0c0d;
    border-radius: 5px;
  }
  .readings span {
    font-size: 12px;
    color: var(--muted);
  }
  .readings b {
    font-size: 18px;
    color: var(--amber);
  }
  .up {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    font-size: 12px;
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
    background: #0b0c0d;
    border-radius: 3px;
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
    font-size: 13px;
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
  .expand {
    position: absolute;
    right: 8px;
    bottom: 8px;
    z-index: 2;
    font-size: 13px;
  }
  .stage.full {
    grid-template-columns: 0 minmax(0, 1fr) 0;
  }
  .stage.full > :global(:not(.plan)) {
    display: none;
  }
  .stage.full > .plan {
    grid-column: 1 / -1;
  }
  .float {
    position: absolute;
    left: 50%;
    bottom: 8px;
    translate: -50% 0;
    z-index: 2;
  }
  .plan :global(.hint) {
    right: 150px;
  }
</style>
