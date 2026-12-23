<script lang="ts">
  import { onMount } from 'svelte';
  import { LAYOUTS, MODES, RATE, type Layout, type Mode } from '../audio/engine.ts';
  import { describe, FARTHEST, fromXyz, NEAREST, pathAt, shift, simplify, smooth, stretch, toXyz, type MotionPoint, type Spot } from '../motion.ts';
  import type { Sound } from '../project.ts';
  import { app, edit, player } from '../state.svelte.ts';

  const HIT = 26;
  const VIEWS = [3, 6, 10];

  let selected = $state(0);
  let view = $state(3);
  let recording = $state(false);
  let canvas = $state<HTMLCanvasElement>();
  let size = $state(300);

  const sounds = $derived(app.project?.sounds ?? []);
  const index = $derived(Math.min(selected, sounds.length - 1));
  const sound = $derived(sounds[index]);

  const colour = (s: Sound) =>
    s.role === 'spotlight' ? '#e8a33d' : s.role === 'accompanying_parts' ? '#7fc4b0'
    : s.role === 'atmosphere' ? '#b7a6e0' : s.role === 'foundation' ? '#d98b6a'
    : s.role === 'percussion' ? '#d9c36a' : '#c9c0b0';

  /** Where a sound is now: on its path at this moment, or where it was put. */
  function xyzNow(s: Sound): [number, number, number] {
    return s.motion?.length ? pathAt(s.motion, player.heardFrame() / RATE) : toXyz(s);
  }

  // Front is up and left is left. Distance on screen is real distance, whatever the height.
  function screen([x, y, z]: [number, number, number]): [number, number] {
    const spot = Math.hypot(x, y, z);
    const flat = Math.hypot(x, y);
    const r = (Math.min(spot, view) / view) * (size / 2 - 16);
    const a = flat ? Math.atan2(y, x) : 0;
    return [size / 2 - r * Math.sin(a), size / 2 - r * Math.cos(a)];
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
    const box = canvas!.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    const i = hit(x, y);
    if (i < 0) return;
    selected = i;
    gesture++;
    canvas!.setPointerCapture(event.pointerId);
    const s = sounds[i]!;
    const start = xyzNow(s);
    const [sx, sy] = screen(start);
    drag = {
      pointer: event.pointerId, index: i, grab: [sx - x, sy - y], start,
      path: s.motion ? $state.snapshot(s.motion) : null, trail: null, at: start, moved: false, x, y,
    };
    if (recording) {
      if (!app.transport.playing) {
        app.transport.playing = true;
        void player.play();
      }
      drag.trail = [];
      // While recording, the finger decides where the sound is, not the old path.
      edit((p) => (p.sounds[i]!.motion = null), dragKey(), Infinity);
    }
  }

  function move(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointer) return;
    const box = canvas!.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    if (!drag.moved && Math.hypot(x - drag.x, y - drag.y) < 4) return;
    drag.moved = true;
    drag.x = x;
    drag.y = y;
    const dx = size / 2 - (x + drag.grab[0]);
    const dy = size / 2 - (y + drag.grab[1]);
    const radius = (Math.hypot(dx, dy) / (size / 2 - 16)) * view;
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
      if (points.length > 1) recording = false;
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
    if (!canvas) return;
    const g = canvas.getContext('2d')!;
    const ratio = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(size * ratio)) canvas.width = canvas.height = Math.round(size * ratio);
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, size, size);
    const c = size / 2;
    const full = c - 16;

    g.strokeStyle = '#463f35';
    g.fillStyle = '#a79e8f';
    g.font = '11px system-ui, sans-serif';
    g.textAlign = 'center';
    const step = view > 6 ? 2 : 1;
    for (let m = step; m <= view; m += step) {
      g.beginPath();
      g.arc(c, c, (m / view) * full, 0, 2 * Math.PI);
      g.stroke();
      g.fillText(`${m} m`, c + (m / view) * full * 0.7 + 8, c + (m / view) * full * 0.7 + 8);
    }
    g.fillText('front', c, 11);
    g.fillText('behind', c, size - 4);

    // Your head from above, nose to the front.
    g.fillStyle = '#f1ebe0';
    g.beginPath();
    g.arc(c, c, 9, 0, 2 * Math.PI);
    g.moveTo(c - 5, c - 7);
    g.lineTo(c, c - 16);
    g.lineTo(c + 5, c - 7);
    g.fill();

    const path = sound?.motion;
    if (path?.length) {
      g.strokeStyle = colour(sound!);
      g.setLineDash([4, 4]);
      g.beginPath();
      const end = path.at(-1)!.t;
      for (let i = 0; i <= 100; i++) {
        const [x, y] = screen(pathAt(path, path[0]!.t + ((end - path[0]!.t) * i) / 100));
        if (i) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      g.stroke();
      g.setLineDash([]);
    }

    const order = sounds.map((_, i) => i).filter((i) => i !== index).concat(index >= 0 ? [index] : []);
    const stacked: [number, number][] = [];
    for (const i of order) {
      const s = sounds[i]!;
      const at = xyzNow(s);
      const [x, y] = screen(at);
      const height = fromXyz(...at).elevation;
      // Higher sounds are drawn larger, lower ones smaller, with a ring marking height.
      const radius = 14 + (height / 90) * 6;
      g.globalAlpha = s.mute ? 0.4 : 1;
      g.fillStyle = colour(s);
      g.beginPath();
      g.arc(x, y, radius, 0, 2 * Math.PI);
      g.fill();
      if (i === index) {
        g.strokeStyle = '#f1ebe0';
        g.lineWidth = 2;
        g.beginPath();
        g.arc(x, y, radius + 4, 0, 2 * Math.PI);
        g.stroke();
        g.lineWidth = 1;
      }
      const under = stacked.some(([px, py]) => Math.hypot(px - x, py - y) < 10);
      stacked.push([x, y]);
      if (!under || i === index) {
        g.fillStyle = '#171512';
        g.font = '600 10px system-ui, sans-serif';
        g.fillText(s.name.slice(0, 5), x, y + 3.5);
      }
      g.globalAlpha = 1;
    }

    // The label floats above the finger, so the finger never hides what is being placed.
    if (drag?.moved) {
      const s = sounds[drag.index]!;
      const at = xyzNow(s);
      const [x, y] = screen(at);
      const text = `${s.name}: ${describe(fromXyz(...at))}`;
      g.font = '13px system-ui, sans-serif';
      const width = Math.min(size, g.measureText(text).width + 16);
      const left = Math.min(size - width, Math.max(0, x - width / 2));
      const top = y > 90 ? y - 78 : y + 46;
      g.fillStyle = '#322d26';
      g.fillRect(left, top, width, 26);
      g.fillStyle = '#f1ebe0';
      g.fillText(text, left + width / 2, top + 18);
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

  const modeName: Record<Mode, string> = { dry: 'Dry', near: 'Near', room: 'Room', far: 'Far' };
  const layoutName: Record<Layout, string> = { free: 'Free', '5.1': '5.1', '7.1': '7.1', '7.1.4': '7.1.4' };
</script>

{#if app.project && sound && now}
  <div class="stage">
    <div class="plan" bind:clientWidth={size}>
    <select
      class="layout"
      aria-label="Speaker layout"
      value={app.project.layout}
      onchange={(e) => edit((p) => (p.layout = e.currentTarget.value as Layout))}
    >
      {#each LAYOUTS as layout}<option value={layout}>{layoutName[layout]}</option>{/each}
    </select>
    <button class="view" aria-label="{view} m view" onclick={() => (view = VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length]!)}>
      {view} m
    </button>
      <canvas
        bind:this={canvas}
        data-testid="space"
        aria-label="Top view. Drag a sound to place it."
        style:width="{size}px"
        style:height="{size}px"
        onpointerdown={down}
        onpointermove={move}
        onpointerup={up}
        onpointercancel={up}
      ></canvas>
      <button
        class="lock"
        aria-label="Lock level"
        aria-pressed={sound.lockLevel}
        onclick={() => edit((p) => (p.sounds[index]!.lockLevel = !p.sounds[index]!.lockLevel))}>Lock</button
      >
      <button
        class={['record', { armed: recording }]}
        aria-label="Record"
        aria-pressed={recording}
        onclick={() => (recording = !recording)}>● Rec</button
      >
    </div>
    <label class="rail">
      <span>up</span>
      <input
        type="range"
        min="-90"
        max="90"
        aria-label="Height of {sound.name}"
        value={now.elevation}
        oninput={(e) => setElevation(Number(e.currentTarget.value))}
        ondblclick={() => setElevation(0)}
      />
      <span>down</span>
    </label>
  </div>

  <div class="chips">
    {#each sounds as s, i (s.id)}
      <button aria-pressed={i === index} onclick={() => (selected = i)}>
        <i style:background={colour(s)}></i>{s.name}
      </button>
    {/each}
  </div>

  <div class="card panel">
    <div class="where" data-testid="where">{sound.name}: {describe(now)}</div>
    <div class="modes" role="group" aria-label="Render mode">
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
      <label class="slider">
        <span>Width {sound.width}°</span>
        <input
          type="range" min="0" max="180" value={sound.width}
          oninput={(e) => edit((p) => (p.sounds[index]!.width = Number(e.currentTarget.value)), `width:${index}`)}
        />
      </label>
    {/if}
    {#if recording}<p class="muted">Drag {sound.name} while the song plays.</p>{/if}
    {#if sound.motion}
      <div class="paths" role="group" aria-label="Recorded path">
        <button onclick={() => setPath(smooth)}>Smooth</button>
        <button onclick={() => setPath((p) => stretch(p, 2))}>Slower</button>
        <button onclick={() => setPath((p) => stretch(p, 0.5))}>Faster</button>
        <button class="danger" aria-label="Remove path" onclick={() => setPath(() => null)}>Remove</button>
      </div>
    {/if}
  </div>
{:else}
  <p class="muted">Add sounds on the Sounds tab, then place them here.</p>
{/if}

<style>
  .stage {
    display: flex;
    gap: 4px;
  }
  .plan {
    position: relative;
    flex: 1;
    min-width: 0;
  }
  /* In the corners, outside the circle. */
  .layout,
  .view,
  .lock,
  .record {
    position: absolute;
    width: 64px;
    padding: 0 4px;
    font-size: 13px;
  }
  .layout,
  .view {
    top: 0;
  }
  .lock,
  .record {
    bottom: 0;
  }
  .layout,
  .lock {
    left: -4px;
  }
  .view,
  .record {
    right: 0;
  }
  canvas {
    display: block;
    touch-action: none;
  }
  .rail {
    display: flex;
    flex-direction: column;
    align-items: center;
    width: 44px;
    color: var(--muted);
    font-size: 11px;
  }
  .rail input {
    flex: 1;
    width: 44px;
    writing-mode: vertical-lr;
    direction: rtl;
    touch-action: none;
  }
  .chips {
    display: flex;
    gap: 6px;
    overflow-x: auto;
    margin: 8px 0;
  }
  .chips button {
    flex: none;
    gap: 6px;
  }
  .chips i {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    box-shadow: 0 0 0 1.5px var(--bg);
  }
  .where {
    margin: 2px 0 8px;
  }
  .modes {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 6px;
    margin-bottom: 8px;
  }
  .slider {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .slider input {
    flex: 1;
  }
  .paths {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 6px;
  }
  .paths button {
    padding-left: 4px;
    padding-right: 4px;
  }
  button.armed {
    background: var(--bad);
    border-color: var(--bad);
    color: var(--bg);
  }
</style>
