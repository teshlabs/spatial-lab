<script lang="ts">
  import { onMount } from 'svelte';
  import { LAYOUTS, MODES, RATE, type Layout, type Mode } from '../audio/engine.ts';
  import { describe, FARTHEST, fromXyz, NEAREST, pathAt, shift, simplify, smooth, stretch, toXyz, type MotionPoint, type Spot } from '../motion.ts';
  import type { Sound } from '../project.ts';
  import { app, edit, player, toggle } from '../state.svelte.ts';
  import ObjectList from './ObjectList.svelte';
  import Reasons from './Reasons.svelte';
  import { screen as device } from './screen.svelte.ts';

  const HIT = 26;
  const VIEWS = [3, 6, 10];

  let view = $state(3);
  let canvas = $state<HTMLCanvasElement>();
  let width = $state(497);
  let height = $state(364);

  const sounds = $derived(app.project?.sounds ?? []);
  const index = $derived(Math.min(app.selected, sounds.length - 1));
  const sound = $derived(sounds[index]);

  /** Where a sound is now: on its path at this moment, or where it was put. */
  function xyzNow(s: Sound): [number, number, number] {
    return s.motion?.length ? pathAt(s.motion, player.heardFrame() / RATE) : toXyz(s);
  }

  /** The radius of the farthest ring. */
  const reach = () => Math.min(width, height) / 2 - 16;

  // Front is up and left is left. Distance on screen is real distance, whatever the height.
  function screen([x, y, z]: [number, number, number]): [number, number] {
    const spot = Math.hypot(x, y, z);
    const flat = Math.hypot(x, y);
    const r = (Math.min(spot, view) / view) * reach();
    const a = flat ? Math.atan2(y, x) : 0;
    return [width / 2 - r * Math.sin(a), height / 2 - r * Math.cos(a)];
  }

  /** A finger's place on the canvas, in its own units whatever the screen is scaled by. */
  function local(event: PointerEvent): [number, number] {
    const box = canvas!.getBoundingClientRect();
    const scale = width / box.width;
    return [(event.clientX - box.left) * scale, (event.clientY - box.top) * scale];
  }

  interface Drag {
    pointer: number;
    index: number;
    /** From the finger to the centre of the dot, so the dot does not jump when touched. */
    grab: [number, number];
    start: [number, number, number];
    path: MotionPoint[] | null;
    trail: MotionPoint[] | null;
    /** Where the finger has the sound. */
    at: [number, number, number];
    moved: boolean;
    x: number;
    y: number;
  }
  let drag: Drag | null = null;
  let gesture = 0;
  /** One key for everything a finger does between touching and lifting. */
  const dragKey = () => `drag:${gesture}`;
  let lastTap = { index: -1, at: 0 };

  function place(i: number, xyz: [number, number, number], from: Drag, key = dragKey(), within = Infinity) {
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
    sounds.forEach((s, i) => {
      const [sx, sy] = screen(xyzNow(s));
      // The selected sound wins when several sit on top of each other.
      const d = Math.hypot(x - sx, y - sy) - (i === index ? 8 : 0);
      if (d < nearest) {
        nearest = d;
        best = i;
      }
    });
    return best;
  }

  function down(event: PointerEvent) {
    if (drag) return;
    const [x, y] = local(event);
    const i = hit(x, y);
    if (i < 0) return;
    app.selected = i;
    gesture++;
    canvas!.setPointerCapture(event.pointerId);
    const s = sounds[i]!;
    const start = xyzNow(s);
    const [sx, sy] = screen(start);
    drag = {
      pointer: event.pointerId, index: i, grab: [sx - x, sy - y], start,
      path: s.motion ? $state.snapshot(s.motion) : null, trail: null, at: start, moved: false, x, y,
    };
    if (app.recording) {
      if (!app.transport.playing) toggle();
      drag.trail = [];
      // While recording, the finger decides where the sound is, not the old path.
      edit((p) => (p.sounds[i]!.motion = null), dragKey(), Infinity);
    }
  }

  function move(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointer) return;
    const [x, y] = local(event);
    if (!drag.moved && Math.hypot(x - drag.x, y - drag.y) < 4) return;
    drag.moved = true;
    drag.x = x;
    drag.y = y;
    const dx = width / 2 - (x + drag.grab[0]);
    const dy = height / 2 - (y + drag.grab[1]);
    const radius = (Math.hypot(dx, dy) / reach()) * view;
    const distance = Math.min(FARTHEST, Math.max(NEAREST, radius));
    const azimuth = (Math.atan2(dx, dy) * 180) / Math.PI;
    const current = fromXyz(...(drag.path && !drag.trail ? drag.start : toXyz(sounds[drag.index]!)));
    const xyz = toXyz({ azimuth, elevation: current.elevation, distance });
    drag.at = xyz;
    place(drag.index, xyz, drag);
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
    if (!drag || event.pointerId !== drag.pointer) return;
    sample();
    const done = drag;
    drag = null;
    if (done.trail) {
      // A tap while Record is on leaves the sound as it was.
      const points = done.moved ? simplify(done.trail) : [];
      edit((p) => {
        const s = p.sounds[done.index]!;
        s.motion = points.length > 1 ? points : done.path;
        if (points.length > 1) Object.assign(s, fromXyz(points[0]!.x, points[0]!.y, points[0]!.z));
      }, dragKey(), Infinity);
      if (points.length > 1) app.recording = false;
      return;
    }
    if (done.moved || event.type !== 'pointerup') return;
    if (lastTap.index === done.index && event.timeStamp - lastTap.at < 350) {
      edit((p) => Object.assign(p.sounds[done.index]!, { azimuth: 0, elevation: 0, distance: 1, motion: null }));
      lastTap.index = -1;
    } else lastTap = { index: done.index, at: event.timeStamp };
  }

  function setElevation(elevation: number) {
    const s = sound!;
    const now = fromXyz(...xyzNow(s));
    const from = { start: xyzNow(s), path: s.motion ? $state.snapshot(s.motion) : null, trail: null } as Drag;
    place(index, toXyz({ ...now, elevation }), from, `height:${index}`, 1000);
  }

  function draw() {
    // Nothing to draw on while the phone is held upright and the screen is hidden.
    if (!canvas || reach() <= 0) return;
    const g = canvas.getContext('2d')!;
    const ratio = Math.min(3, (window.devicePixelRatio || 1) * device.scale);
    const wide = Math.round(width * ratio);
    const tall = Math.round(height * ratio);
    if (canvas.width !== wide || canvas.height !== tall) [canvas.width, canvas.height] = [wide, tall];
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, width, height);
    const [cx, cy] = [width / 2, height / 2];
    const full = reach();

    g.strokeStyle = '#8a6128';
    g.fillStyle = '#d9c199';
    g.font = "14px 'Barlow Condensed', sans-serif";
    g.textAlign = 'center';
    const step = view > 6 ? 2 : 1;
    for (let m = step; m <= view; m += step) {
      g.beginPath();
      g.arc(cx, cy, (m / view) * full, 0, 2 * Math.PI);
      g.stroke();
      g.fillText(`${m} m`, cx + (m / view) * full * 0.71 + 10, cy + (m / view) * full * 0.71 + 8);
    }
    g.fillText('front', cx, cy - full + 14);
    g.fillText('behind', cx, cy + full - 6);

    // Your head from above, nose to the front.
    g.fillStyle = '#fff3dd';
    g.beginPath();
    g.arc(cx, cy, 10, 0, 2 * Math.PI);
    g.moveTo(cx - 5, cy - 8);
    g.lineTo(cx, cy - 17);
    g.lineTo(cx + 5, cy - 8);
    g.fill();

    const path = sound?.motion;
    if (path?.length) {
      g.strokeStyle = '#fff3dd';
      g.setLineDash([1, 7]);
      g.lineWidth = 2.5;
      g.lineCap = 'round';
      g.beginPath();
      const end = path.at(-1)!.t;
      for (let i = 0; i <= 100; i++) {
        const [x, y] = screen(pathAt(path, path[0]!.t + ((end - path[0]!.t) * i) / 100));
        if (i) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      g.stroke();
      g.setLineDash([]);
      g.lineWidth = 1;
    }

    const order = sounds.map((_, i) => i).filter((i) => i !== index).concat(index >= 0 ? [index] : []);
    for (const i of order) {
      const s = sounds[i]!;
      const at = xyzNow(s);
      const [x, y] = screen(at);
      // Higher sounds are drawn larger, lower ones smaller.
      const radius = 14 + (fromXyz(...at).elevation / 90) * 6;
      g.globalAlpha = s.mute ? 0.4 : 1;
      g.fillStyle = s.colour;
      g.beginPath();
      g.arc(x, y, radius, 0, 2 * Math.PI);
      g.fill();
      g.strokeStyle = i === index ? '#fff3dd' : '#0009';
      g.lineWidth = i === index ? 2.5 : 4;
      g.beginPath();
      g.arc(x, y, radius + (i === index ? 4 : 2), 0, 2 * Math.PI);
      g.stroke();
      g.lineWidth = 1;
      g.fillStyle = '#17100a';
      g.font = "700 15px 'Barlow Condensed', sans-serif";
      g.fillText(`${i + 1}`, x, y + 5.5);
      g.globalAlpha = 1;
    }

    // The label floats above the finger, so the finger never hides what is being placed.
    if (drag?.moved) {
      const s = sounds[drag.index]!;
      const at = xyzNow(s);
      const [x, y] = screen(at);
      const text = `${s.name}: ${describe(fromXyz(...at))}`;
      g.font = "600 15px 'Barlow Condensed', sans-serif";
      const across = Math.min(width, g.measureText(text).width + 16);
      const left = Math.min(width - across, Math.max(0, x - across / 2));
      const top = y > 90 ? y - 78 : y + 46;
      g.fillStyle = '#322d26';
      g.fillRect(left, top, across, 26);
      g.fillStyle = '#f3eadb';
      g.fillText(text, left + across / 2, top + 18);
    }
  }

  onMount(() => {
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
      s.motion = change($state.snapshot(s.motion!) as MotionPoint[]);
    });
  }

  const angle = ({ azimuth }: Spot) =>
    azimuth === 0 ? 'Front' : Math.abs(azimuth) === 180 ? 'Behind' : `${azimuth > 0 ? 'Left' : 'Right'} ${Math.abs(azimuth)}°`;

  const modeName: Record<Mode, string> = { dry: 'Dry', near: 'Near', room: 'Room', far: 'Far' };
  const layoutName: Record<Layout, string> = { free: 'Free', '5.1': '5.1', '7.1': '7.1', '7.1.4': '7.1.4' };
</script>

{#if app.project && sound && now}
  <div class="stage">
    <ObjectList />

    <div class="plan" bind:clientWidth={width} bind:clientHeight={height}>
      <canvas
        bind:this={canvas}
        data-testid="space"
        aria-label="Top view. Drag a sound to place it."
        style:width="{width}px"
        style:height="{height}px"
        onpointerdown={down}
        onpointermove={move}
        onpointerup={up}
        onpointercancel={up}
      ></canvas>
      <button class="view" aria-label="{view} m view" onclick={() => (view = VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length]!)}>
        {view} m view
      </button>
      <select
        class="layout"
        aria-label="Speaker layout"
        value={app.project.layout}
        onchange={(e) => edit((p) => (p.layout = e.currentTarget.value as Layout))}
      >
        {#each LAYOUTS as layout}<option value={layout}>{layoutName[layout]}</option>{/each}
      </select>
      <button
        class="lock"
        aria-label="Lock level"
        aria-pressed={sound.lockLevel}
        onclick={() => edit((p) => (p.sounds[index]!.lockLevel = !p.sounds[index]!.lockLevel))}>Lock level</button
      >
      {#if app.recording}
        <p class="hint">Drag {sound.name} while the song plays.</p>
      {:else if sound.motion}
        <div class="paths" role="group" aria-label="Recorded path">
          <button onclick={() => setPath(smooth)}>Smooth</button>
          <button onclick={() => setPath((p) => stretch(p, 2))}>Slower</button>
          <button onclick={() => setPath((p) => stretch(p, 0.5))}>Faster</button>
          <button class="danger" aria-label="Remove path" onclick={() => setPath(() => null)}>Remove</button>
        </div>
      {/if}
      {#if app.side === 'stereo'}<p class="stereo">Playing Stereo. Placements are heard in Space.</p>{/if}
    </div>

    <section class="panel" aria-label="Selected object">
      <h2>{sound.name}</h2>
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
        <label class="width">
          <span>Width {sound.width}°</span>
          <input
            type="range" min="0" max="180" value={sound.width}
            oninput={(e) => edit((p) => (p.sounds[index]!.width = Number(e.currentTarget.value)), `width:${index}`)}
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
    background: radial-gradient(circle at 50% 55%, #38230f, #0c0906 72%);
  }
  canvas {
    display: block;
    position: absolute;
    touch-action: none;
  }
  .view,
  .layout,
  .lock {
    position: absolute;
    font-size: 14px;
  }
  .view {
    top: 8px;
    left: 8px;
  }
  .layout {
    top: 8px;
    right: 8px;
  }
  .lock {
    bottom: 8px;
    left: 8px;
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
  .stereo {
    position: absolute;
    right: 12px;
    bottom: 8px;
    margin: 0;
    font-size: 14px;
    color: #ffcf8a;
  }
  .stereo {
    bottom: 60px;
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
  h2 {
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
    background: #0f0c09;
    border-radius: 5px;
    box-shadow: inset 0 2px 4px #000;
  }
  .readings span {
    font-size: 12px;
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
    font-size: 13px;
    color: var(--muted);
    flex: none;
  }
  .width span {
    width: 62px;
  }
  .width input {
    flex: 1;
    min-width: 0;
  }
  .empty {
    padding: 0 16px;
  }
</style>
