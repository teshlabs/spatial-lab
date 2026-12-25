<script lang="ts">
  // The shapes sounds travel round: choose one, shape it, say what drives it and who goes along.
  // A finger can lead a sound round the path, or draw the path itself.
  import { onMount } from 'svelte';
  import { RATE } from '../audio/engine.ts';
  import {
    BARS, DRIVERS, FALLBACK_BPM, FIGURE_CONTROLS, MAX_DRAWN, movementOf, newMovement, phaseAt, placeAt, SHAPE_NAMES,
    SHAPES, travelOf, type Driver, type Movement, type Shape,
  } from '../movement.ts';
  import { app, changeMovement, endLead, lead, player, setMembers, shapeFor, toggle } from '../state.svelte.ts';
  import { drawBall, drawPath, drawRoom, type Ball } from '../stage/draw.ts';
  import { scene3d } from '../stage/scene.ts';
  import { ballRadius, inRoom, lensFor, onPlane, project, ROOM, roomUnit, type Vec } from '../stage/room.ts';
  import Knob from './Knob.svelte';
  import Mark from './Mark.svelte';
  import { screen } from './screen.svelte.ts';
  import TempoDialog from './TempoDialog.svelte';

  /** The room is drawn as the Stage draws it, three metres round. */
  const VIEW = 3;
  const DRIVER_NAMES: Record<Driver, string> = { loudness: 'Loudness', tempo: 'Tempo', finger: 'Finger' };
  /** A small picture of each shape, in a box of 32. */
  const ICONS: Record<Shape, string> = {
    circle: 'M28 16A12 12 0 1 1 4 16A12 12 0 1 1 28 16Z',
    eight: 'M16 16C22 7 29 8 29 16S22 25 16 16S3 8 3 16S10 25 16 16Z',
    spiral: 'M16 16a2 2 0 0 1 4 0a4 4 0 0 1-8 0a6 6 0 0 1 12 0a8 8 0 0 1-16 0a10 10 0 0 1 20 0',
    pendulum: 'M5 11C9 25 23 25 27 11M16 4v18',
    swarm: 'M7 9h.1M15 6h.1M24 10h.1M11 16h.1M20 18h.1M7 24h.1M17 26h.1M26 23h.1',
    square: 'M6 6h20v20H6z',
    rise: 'M5 27C14 27 14 17 16 14S22 5 28 5M22 5h6v6',
    drawn: 'M5 22C6 6 14 6 15 15S22 29 27 10',
  };

  const sounds = $derived(app.project?.sounds ?? []);
  const index = $derived(Math.min(app.selected, sounds.length - 1));
  const sound = $derived(sounds[index]);
  const movement = $derived(sound ? movementOf(app.project!.movements, sound.id) : undefined);
  const members = $derived((movement?.members ?? []).flatMap((id) => {
    const i = sounds.findIndex((s) => s.id === id);
    return i < 0 ? [] : [i];
  }));
  const names = $derived(members.map((i) => sounds[i]!.name));
  const share = $derived(
    !sound ? ''
    : !movement ? `Choose a shape to set ${sound.name} moving`
    : names.length === 1 ? `${names[0]} on its own path`
    : names.length > 3 ? `${names.length} sounds ${movement.shape === 'swarm' ? 'swarm together' : 'share one path'}`
    : `${names.slice(0, -1).join(', ')} and ${names.at(-1)} ${movement.shape === 'swarm' ? 'swarm together' : 'share one path'}`,
  );

  let choosing = $state(false);
  let timing = $state(false);
  let canvas = $state<HTMLCanvasElement>();
  let width = $state(0);
  let height = $state(0);

  const say = $derived(
    !movement ? ''
    : movement.driver === 'finger' ? 'Drag a sound round the path while the song plays'
    : movement.shape === 'drawn' ? 'Drag to draw the path'
    : app.transport.playing ? '' : 'Press play to run it',
  );

  const spot = new Float64Array(3);

  /** Where each of the movement's sounds is at a frame, on screen. */
  function balls(m: Movement, frame: number): Ball[] {
    const { beats, bpm } = app.project!.tempo;
    const lens = lensFor(width, height);
    return members.map((i, who) => {
      const travel = travelOf(m, who, beats, bpm);
      placeAt(travel, phaseAt(travel, frame), who, frame / RATE, spot);
      const p = inRoom([spot[0]!, spot[1]!, spot[2]!], VIEW);
      const seen = project(lens, p);
      const under = project(lens, [p[0], p[1], ROOM.floor]);
      return { index: i, x: seen.x, y: seen.y, depth: seen.depth, radius: ballRadius(lens, seen.depth), floor: [under.x, under.y] };
    });
  }

  /** The path of one of its sounds, on screen; `floor` for its shadow. */
  function outline(m: Movement, who: number, floor: boolean): [number, number][] {
    const lens = lensFor(width, height);
    return Array.from({ length: 193 }, (_, k) => {
      placeAt(m, k / 192 - (who * m.apart) / 360, who, 0, spot);
      const p = inRoom([spot[0]!, spot[1]!, spot[2]!], VIEW);
      const seen = project(lens, floor ? [p[0], p[1], ROOM.floor] : p);
      return [seen.x, seen.y];
    });
  }

  let drawn = '';
  /** The room and the path, which stay put while the sounds go round. */
  const still = document.createElement('canvas');
  let stillOf = '';

  // The picture is made again once the listener's mesh is in.
  const world = scene3d(() => (drawn = stillOf = ''));
  function drawStill(ratio: number, who: number[]) {
    still.width = Math.round(width * ratio);
    still.height = Math.round(height * ratio);
    const g = still.getContext('2d')!;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawRoom(g, lensFor(width, height), VIEW, width, []);
    const solid = world?.draw(lensFor(width, height), width, height, ratio, [], false);
    if (solid) g.drawImage(solid, 0, 0, width, height);
    if (!movement) return;
    const stroke = (points: [number, number][], colour: string, thickness: number) => {
      g.strokeStyle = colour;
      g.lineWidth = thickness;
      g.lineJoin = 'round';
      g.beginPath();
      points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.stroke();
    };
    for (const w of who) stroke(outline(movement, w, true), '#0009', 5);
    for (const w of who) {
      const points = outline(movement, w, false);
      stroke(points, '#ffb000', 3.5);
      drawPath(g, points);
    }
  }

  function draw() {
    if (!canvas || !width || !height || !app.project) return;
    const ratio = Math.min(3, (window.devicePixelRatio || 1) * screen.scale);
    const frame = app.transport.playing ? player.heardFrame() : app.transport.frame;
    const all = movement ? balls(movement, frame) : [];
    // The sounds of a swarm each have their own way round, too many to draw: the chosen one's
    // is shown. The rest share one path.
    const who = [movement?.shape === 'swarm' ? Math.max(0, members.indexOf(index)) : 0];
    const m = movement;
    const figure = JSON.stringify([width, height, ratio, who, m && [m.shape, m.size, m.height, m.tilt, m.stretch, m.apart, m.drawn, m.wander]]);
    const key = JSON.stringify([figure, index, all.map((b) => [Math.round(b.x * 2), Math.round(b.y * 2)])]);
    if (key === drawn) return;
    drawn = key;
    if (figure !== stillOf) {
      drawStill(ratio, who);
      stillOf = figure;
    }
    canvas.width = still.width;
    canvas.height = still.height;
    const g = canvas.getContext('2d')!;
    g.drawImage(still, 0, 0);
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    for (const b of all.sort((a, b) => b.depth - a.depth)) {
      const s = sounds[b.index]!;
      drawBall(g, b, { colour: s.colour, chosen: b.index === index, dry: false, mute: s.mute, level: 0 });
    }
  }

  onMount(() => {
    let frame = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      follow();
      draw();
    };
    tick();
    return () => {
      cancelAnimationFrame(frame);
      endLead();
    };
  });

  /** A finger's place on the canvas, in its own units. */
  function local(e: PointerEvent): [number, number] {
    const box = canvas!.getBoundingClientRect();
    return [((e.clientX - box.left) * width) / box.width, ((e.clientY - box.top) * height) / box.height];
  }

  /** A finger on the view: leading a sound round, or drawing the shape. */
  let finger: { pointer: number; x: number; y: number; who: number; laps: number; loop: [number, number][] | null } | null = null;

  /** The point of the loop seen at a place on screen, in the unit square of a drawn shape. */
  function onLoop(m: Movement, x: number, y: number): [number, number] {
    const [ahead, left] = onPlane(lensFor(width, height), x, y, m.height / roomUnit(VIEW));
    const hold = (v: number) => Math.round(1000 * Math.min(1, Math.max(-1, v))) / 1000;
    return [hold((ahead * roomUnit(VIEW)) / (m.size * m.stretch)), hold((left * roomUnit(VIEW)) / m.size)];
  }

  function down(e: PointerEvent) {
    if (!movement || finger) return;
    const [x, y] = local(e);
    const frame = app.transport.playing ? player.heardFrame() : app.transport.frame;
    const all = balls(movement, frame);
    const near = all.map((b, who) => ({ who, d: Math.hypot(b.x - x, b.y - y) })).sort((a, b) => a.d - b.d)[0];
    const onBall = near && near.d < 32 ? near.who : -1;
    if (onBall >= 0) app.selected = members[onBall]!;
    const leads = movement.driver === 'finger' && onBall >= 0;
    const draws = movement.driver !== 'finger' && movement.shape === 'drawn';
    if (!leads && !draws) return;
    canvas!.setPointerCapture(e.pointerId);
    const { beats, bpm } = app.project!.tempo;
    finger = {
      pointer: e.pointerId, x, y, who: Math.max(0, onBall),
      laps: phaseAt(travelOf(movement, 0, beats, bpm), frame),
      loop: draws ? [onLoop(movement, x, y)] : null,
    };
    if (leads && !app.transport.playing) toggle();
  }

  function move(e: PointerEvent) {
    if (!finger || e.pointerId !== finger.pointer || !movement) return;
    [finger.x, finger.y] = local(e);
    if (!finger.loop) return;
    const next = onLoop(movement, finger.x, finger.y);
    const last = finger.loop.at(-1)!;
    if (Math.hypot(next[0] - last[0], next[1] - last[1]) < 0.05) return;
    finger.loop.push(next);
    // Kept to the most a shape holds, evenly thinned as it grows.
    if (finger.loop.length > MAX_DRAWN) finger.loop = finger.loop.filter((_, i) => i % 2 === 0);
    if (finger.loop.length > 2) changeMovement(movement.id, (m) => (m.drawn = [...finger!.loop!]), `loop:${finger.pointer}`);
  }

  // Sampled on every frame, so that a finger held still is written too.
  function follow() {
    if (!finger || finger.loop || !movement || !app.transport.playing) return;
    const lens = lensFor(width, height);
    // The nearest point of the path, looking only a little either way of where it was, so that
    // a path that crosses itself is followed the way it was going.
    let best = finger.laps;
    let nearest = Infinity;
    for (let step = -30; step <= 30; step++) {
      const laps = finger.laps + step / 200;
      placeAt(movement, laps, finger.who, 0, spot);
      const p = project(lens, inRoom([spot[0]!, spot[1]!, spot[2]!] as Vec, VIEW));
      const d = Math.hypot(p.x - finger.x, p.y - finger.y) + Math.abs(step) * 0.05;
      if (d < nearest) [nearest, best] = [d, laps];
    }
    finger.laps = best;
    lead(movement.id, best);
  }

  function up(e: PointerEvent) {
    if (!finger || e.pointerId !== finger.pointer) return;
    if (!finger.loop) endLead();
    finger = null;
  }

  function toggleMember(id: string, on: boolean) {
    if (!movement) return;
    setMembers(movement.id, on ? [...movement.members, id] : movement.members.filter((m) => m !== id));
  }
</script>

{#if app.project && sound}
  <div class="motion">
    <header>
      <h1>Motion</h1>
      <p>{share}</p>
      <button disabled={!movement} onclick={() => (choosing = true)}>Who</button>
      <div class="drivers" role="group" aria-label="Driven by">
        {#each DRIVERS as driver}
          <button
            disabled={!movement}
            aria-pressed={movement?.driver === driver}
            onclick={() => changeMovement(movement!.id, (m) => (m.driver = driver))}>{DRIVER_NAMES[driver]}</button
          >
        {/each}
      </div>
    </header>

    <div class="shapes" role="group" aria-label="Shape">
      {#each SHAPES as shape}
        <button aria-pressed={movement?.shape === shape} onclick={() => shapeFor(index, shape)}>
          <svg aria-hidden="true" width="32" height="32"><path d={ICONS[shape]} /></svg>
          <span>{SHAPE_NAMES[shape]}</span>
        </button>
      {/each}
    </div>

    <div class="view" bind:clientWidth={width} bind:clientHeight={height}>
      <canvas
        bind:this={canvas}
        data-testid="motion-view"
        aria-label="The path seen from behind you"
        onpointerdown={down}
        onpointermove={move}
        onpointerup={up}
        onpointercancel={up}
      ></canvas>
      <button class="lens" aria-label={app.transport.playing ? 'Pause' : 'Play'} onclick={toggle}><Mark width={62} /></button>
      <p>{say}</p>
    </div>

    <div class="shaping">
      <div class="knobs">
        {#each FIGURE_CONTROLS as control (control.key)}
          <Knob
            {control}
            value={movement?.[control.key] ?? control.initial}
            disabled={!movement}
            arc
            onchange={(v) => changeMovement(movement!.id, (m) => (m[control.key] = v), `figure:${control.key}`)}
          />
        {/each}
      </div>
      {#if movement && movement.driver !== 'finger'}
        <div class="laps">
          <p>{movement.driver === 'loudness' ? 'At its usual level a lap takes' : 'One lap takes'}</p>
          <div role="group" aria-label="Bars in a lap">
            {#each BARS as bars}
              <button aria-pressed={movement.bars === bars} onclick={() => changeMovement(movement!.id, (m) => (m.bars = bars))}>{bars}</button>
            {/each}
          </div>
          <button class="tempo" onclick={() => (timing = true)}>
            {app.project.tempo.bpm ? `bars at ${app.project.tempo.bpm} BPM` : `bars at ${FALLBACK_BPM} BPM, until the tempo is set`}
          </button>
        </div>
      {:else if movement}
        <div class="laps">
          <p>A finger leads. Where it has not been, they wait where it left them.</p>
          <button disabled={!movement.finger.length} onclick={() => changeMovement(movement!.id, (m) => (m.finger = []))}>Start over</button>
        </div>
      {/if}
    </div>
  </div>

  {#if timing}<TempoDialog onclose={() => (timing = false)} />{/if}
  {#if choosing && movement}
    <dialog {@attach (d: HTMLDialogElement) => d.showModal()} onclose={() => (choosing = false)} aria-label="Who travels">
      <div class="who">
        {#each sounds as s, i (s.id)}
          {const inIt = $derived(movement.members.includes(s.id))}
          <button aria-pressed={inIt} onclick={() => toggleMember(s.id, !inIt)}>{i + 1} {s.name}</button>
        {/each}
      </div>
      <div class="ends">
        <button
          class="danger"
          onclick={() => {
            setMembers(movement.id, []);
            choosing = false;
          }}>Stop moving</button
        >
        <button class="primary" onclick={() => (choosing = false)}>Done</button>
      </div>
    </dialog>
  {/if}
{:else}
  <p class="empty">This song has no sounds. Add some in the Console.</p>
{/if}

<style>
  .motion {
    display: grid;
    grid-template-columns: 152px minmax(0, 1fr) 266px;
    grid-template-rows: 46px minmax(0, 1fr);
    height: 100%;
    background: #15110d;
  }
  header {
    grid-column: 1 / 4;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 8px 0 12px;
    background: linear-gradient(#332d26, #221d18);
    box-shadow: inset 0 1px 0 #4a4238, 0 2px 4px #0008;
  }
  h1 {
    margin: 0;
    font-size: 19px;
  }
  header p {
    flex: 1;
    min-width: 0;
    margin: 0;
    overflow: hidden;
    font-size: 14px;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--muted);
  }
  .drivers {
    display: flex;
    gap: 5px;
  }
  .shapes {
    display: grid;
    grid-template-columns: 1fr 1fr;
    grid-auto-rows: minmax(0, 1fr);
    gap: 5px;
    padding: 8px;
  }
  .shapes button {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 2px;
    padding: 0;
    font-size: 14px;
  }
  .shapes svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 2.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .view {
    position: relative;
    min-width: 0;
    min-height: 0;
    margin: 8px 0;
    overflow: hidden;
    background: radial-gradient(ellipse at 50% 60%, #38230f, #0c0906 75%);
    border-radius: 10px;
  }
  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    touch-action: none;
  }
  .lens {
    position: absolute;
    top: 6px;
    left: 6px;
    padding: 0 8px;
    background: none;
    border: 0;
    box-shadow: none;
  }
  .view p {
    position: absolute;
    right: 8px;
    bottom: 4px;
    left: 8px;
    margin: 0;
    font-size: 14px;
    text-align: center;
    color: #ffdf9e;
    pointer-events: none;
  }
  .shaping {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    min-height: 0;
    padding: 6px 7px 8px;
  }
  .knobs {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    justify-items: center;
    --knob-width: 84px;
  }
  .laps {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 5px 10px;
    background: #14100c;
    border-radius: 9px;
  }
  .laps p {
    margin: 0;
    font-size: 14px;
    color: var(--muted);
  }
  .laps div {
    display: flex;
    gap: 6px;
  }
  .laps div button {
    flex: 1;
  }
  .laps .tempo {
    font-size: 14px;
    color: var(--muted);
    background: none;
    border: 0;
    box-shadow: none;
  }
  .who {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
    width: min(560px, 90vw);
  }
  .ends {
    display: flex;
    justify-content: space-between;
    margin-top: 10px;
  }
  .empty {
    padding: 16px;
  }
</style>
