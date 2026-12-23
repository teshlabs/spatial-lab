<script lang="ts">
  // The sounds around the listener as they are now, and the one in hand: where it is and what
  // is on it.
  import { onMount } from 'svelte';
  import { valueAt } from '../automation.ts';
  import { RATE } from '../audio/engine.ts';
  import { EFFECTS, type FxType } from '../effects.ts';
  import { describe, fromXyz, pathAt, toXyz } from '../motion.ts';
  import type { Sound } from '../project.ts';
  import { addable, addEffect, app, openFace, player } from '../state.svelte.ts';
  import { screen } from './screen.svelte.ts';

  const WIDTH = 222;
  const HEIGHT = 170;
  /** Half the width of the room drawn, in metres. */
  const ROOM = 2.6;
  const FLOOR = -1.1;
  const CEILING = 1.9;
  const modeName = { dry: 'Dry', near: 'Near', room: 'Room', far: 'Far' };
  const COLOURS: Record<FxType, string> = {
    eq: '#35675a', cut: '#4a4137', compressor: '#6b1a2a', saturator: '#8a4b1f', delay: '#c99a5e', reverb: '#4a5a3a',
  };

  let canvas = $state<HTMLCanvasElement>();

  const sounds = $derived(app.project?.sounds ?? []);
  const index = $derived(Math.min(app.selected, sounds.length - 1));
  const sound = $derived(sounds[index]);

  /** Where a sound is at this moment: on its path, or as its lanes have it. */
  function spot(s: Sound, frame: number): [number, number, number] {
    if (s.motion?.length) return pathAt(s.motion, frame / RATE, s.through);
    const at = { azimuth: s.azimuth, elevation: s.elevation, distance: s.distance };
    for (const lane of app.project!.lanes) {
      const name = lane.control as keyof typeof at;
      if (lane.target === s.id && name in at && lane.points.length) {
        at[name] = valueAt(lane.points, frame, name === 'azimuth' ? 360 : 0);
      }
    }
    return toXyz(at);
  }

  /** A point of the room, right, up and ahead in metres, on the picture, with its nearness. */
  function project(x: number, y: number, z: number): [number, number, number] {
    const k = 190 / (z + 5.6);
    return [111 + x * k, 96 - (y - 0.55) * k * 1.05 - z * 5, k / 34];
  }

  function line(g: CanvasRenderingContext2D, points: [number, number, number][], alpha: number) {
    g.beginPath();
    for (const p of points) {
      const [x, y] = project(...p);
      g.lineTo(x, y);
    }
    g.globalAlpha = alpha;
    g.stroke();
    g.globalAlpha = 1;
  }

  function room(g: CanvasRenderingContext2D) {
    g.strokeStyle = '#ffb000';
    g.lineWidth = 1;
    const w = ROOM;
    line(g, [[-w, FLOOR, w], [w, FLOOR, w], [w, CEILING, w], [-w, CEILING, w], [-w, FLOOR, w]], 0.5);
    line(g, [[-w, FLOOR, w], [-w, FLOOR, -w], [w, FLOOR, -w], [w, FLOOR, w]], 0.5);
    line(g, [[-w, CEILING, w], [-w, CEILING, -w]], 0.22);
    line(g, [[w, CEILING, w], [w, CEILING, -w]], 0.22);
    for (let i = -2; i <= 2; i++) {
      const at = (i * w) / 3;
      line(g, [[at, FLOOR, w], [at, FLOOR, -w]], 0.16);
      line(g, [[-w, FLOOR, at], [w, FLOOR, at]], 0.16);
    }
    // A ring at 1.3 m on the floor.
    line(g, Array.from({ length: 41 }, (_, i) => [1.3 * Math.sin((i / 20) * Math.PI), FLOOR, 1.3 * Math.cos((i / 20) * Math.PI)]), 0.6);
  }

  let drawn = '';

  function draw() {
    if (!canvas || !app.project) return;
    const ratio = Math.min(3, window.devicePixelRatio * screen.scale);
    const frame = app.transport.playing ? player.heardFrame() : app.transport.frame;
    const inside = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
    const dots = sounds.map((s, i) => {
      const [ahead, left, up] = spot(s, frame);
      const x = inside(-left, -ROOM, ROOM);
      const y = inside(up, FLOOR, CEILING);
      const z = inside(ahead, -ROOM, ROOM);
      return { at: project(x, y, z), floor: project(x, FLOOR, z), colour: s.colour, number: i + 1, z, chosen: i === index };
    });
    // Nothing is drawn again until something has moved.
    const key = `${ratio}|${dots.map((d) => `${d.at[0].toFixed(1)},${d.at[1].toFixed(1)},${d.colour},${d.chosen}`).join(';')}`;
    if (key === drawn) return;
    drawn = key;
    canvas.width = Math.round(WIDTH * ratio);
    canvas.height = Math.round(HEIGHT * ratio);
    const g = canvas.getContext('2d')!;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    room(g);
    const head = project(0, 0, 0);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '700 11px "Barlow Condensed"';
    // The farthest first, so that the nearest are on top, with the listener among them.
    for (const d of [...dots, null].sort((a, b) => (b?.z ?? 0) - (a?.z ?? 0))) {
      if (!d) {
        g.fillStyle = '#fff3dd';
        g.beginPath();
        g.arc(head[0], head[1], 6, 0, 2 * Math.PI);
        g.fill();
        continue;
      }
      const [x, y, near] = d.at;
      const r = 5.5 + 2.6 * near;
      g.strokeStyle = d.colour;
      g.fillStyle = d.colour;
      g.setLineDash([2, 3]);
      g.globalAlpha = 0.5;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(d.floor[0], d.floor[1]);
      g.stroke();
      g.setLineDash([]);
      g.globalAlpha = 0.25;
      g.beginPath();
      g.arc(x, y, r + 3, 0, 2 * Math.PI);
      g.fill();
      g.globalAlpha = 1;
      g.beginPath();
      g.arc(x, y, r, 0, 2 * Math.PI);
      g.fill();
      if (d.chosen) {
        g.strokeStyle = '#fff3dd';
        g.lineWidth = 1.5;
        g.stroke();
        g.lineWidth = 1;
      }
      g.fillStyle = '#17100a';
      g.fillText(String(d.number), x, y + 0.5);
    }
  }

  onMount(() => {
    let raf = 0;
    const frame = () => {
      draw();
      raf = requestAnimationFrame(frame);
    };
    frame();
    return () => cancelAnimationFrame(raf);
  });

  const where = $derived(sound ? describe(sound.motion?.length ? fromXyz(...pathAt(sound.motion, 0)) : sound) : '');
  const missing = $derived(sound ? addable(app.project!, sound) : []);
  const capital = (text: string) => text[0]!.toUpperCase() + text.slice(1);
</script>

<section aria-label="Selected object">
  <button class="room" aria-label="Open the stage" onclick={() => (app.screen = 'stage')}>
    <canvas bind:this={canvas} aria-label="Objects around the listener"></canvas>
  </button>
  {#if sound}
    <div class="who">
      <div>
        <h2>{sound.name}</h2>
        <p>{sound.motion ? 'Moving' : capital(where)}</p>
      </div>
      <span class="mode" style:background={sound.colour}>{modeName[sound.mode]}</span>
    </div>
    <div class="effects">
      {#each sound.effects as effect (effect.type)}
        <button class={{ off: !effect.on }} style:background={COLOURS[effect.type]} onclick={() => openFace(index, effect.type)}
          >{EFFECTS[effect.type].name}</button
        >
      {/each}
      {#if missing.length}
        <select
          aria-label="Add effect"
          value=""
          onchange={(e) => {
            const type = e.currentTarget.value as FxType;
            e.currentTarget.value = '';
            if (type) addEffect(index, type);
          }}
        >
          <option value="">+ Effect</option>
          {#each missing as type}<option value={type}>{EFFECTS[type].name}</option>{/each}
        </select>
      {/if}
    </div>
  {/if}
</section>

<style>
  section {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-height: 0;
    padding: 8px 8px 8px 14px;
    overflow-y: auto;
    background: linear-gradient(90deg, #0b0907, #2a251e 8px, #211d18);
  }
  .room {
    flex: none;
    display: flex;
    justify-content: center;
    height: auto;
    padding: 0;
    background: radial-gradient(circle at 50% 60%, #2c1c0d, #0c0906 75%);
    border-radius: 8px;
    box-shadow: inset 0 0 0 1px #000, inset 0 4px 14px #000;
    overflow: hidden;
  }
  canvas {
    width: 222px;
    height: 170px;
  }
  .who {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .who div {
    min-width: 0;
  }
  h2 {
    margin: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    line-height: 19px;
  }
  p {
    margin: 0;
    font-size: 13px;
    color: var(--muted);
  }
  .mode {
    padding: 3px 7px;
    font-size: 13px;
    font-weight: 600;
    color: #1a1208;
    border-radius: 4px;
  }
  .effects {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 5px;
  }
  .effects button,
  .effects select {
    min-width: 0;
    height: 40px;
    padding: 0 4px;
    font-weight: 700;
  }
  .off {
    opacity: 0.5;
  }
</style>
