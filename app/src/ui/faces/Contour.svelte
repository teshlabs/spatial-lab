<script lang="ts">
  // Contour's face. The curve is worked out here from the same analogue shapes the engine fits
  // its filters to; the spectrum and the moving bands' gains come from the engine as it plays.
  import { onMount } from 'svelte';
  import { CONTOUR_VALUES } from '../../audio/engine.ts';
  import {
    BANDS, bandAt, BELL, CHANNELS, curve, describeBand, FIELDS, freeBand, HIGH_CUT, HIGH_SHELF, isCut, LOW_CUT,
    LOW_SHELF, moves, REST, slotOf, TILT, TYPES, type Band, type Field,
  } from '../../contour.ts';
  import { EFFECTS, type Effect, type FxType } from '../../effects.ts';
  import { snap } from '../../knob.ts';
  import { SIZE, spectrum } from '../../spectrum.ts';
  import { app, edit, player } from '../../state.svelte.ts';
  import { hasLane, hint, letGo, shown as readingOf, steer } from '../../steer.svelte.ts';
  import Knob from '../Knob.svelte';
  import Plate from '../Plate.svelte';
  import { screen } from '../screen.svelte.ts';

  let { settings, index, still }: { settings: Effect; index: number; still: boolean } = $props();

  const LOWEST = 20;
  const HIGHEST = 22000;
  const COLOURS = ['#d98b4e', '#9da3ac', '#ffb547', '#e57b5c', '#b3b8bf', '#a0a6ae', '#b9bec4', '#e0b04c'];
  const FREQUENCIES = Float64Array.from({ length: 400 }, (_, i) => LOWEST * (HIGHEST / LOWEST) ** (i / 399));
  /** The spectrum is drawn from this far down to full scale. */
  const FLOOR = -96;

  const controls = EFFECTS.contour.controls;
  const sound = $derived(app.project!.sounds[index]!);
  const target = (band: number, field: Field) => `fx.contour.${slotOf(band, field)}`;

  /** The numbers as they are at this moment: as set, or where a lane has them. */
  const p = $derived.by(() => {
    const lanes = app.project!.lanes.filter((l) => l.target === sound.id && l.control.startsWith('fx.contour.'));
    if (!lanes.length) return settings.p;
    const out = [...settings.p];
    for (const l of lanes) out[Number(l.control.split('.')[2])] = readingOf(app.project!, sound.id, l.control, app.transport.frame);
    return out;
  });
  const bands = $derived(Array.from({ length: BANDS }, (_, i) => bandAt(p, i)));

  let chosen = $state(0);
  /** The band the knobs work on, or -1 when there are none. */
  const at = $derived(bands[chosen]?.on ? chosen : bands.findIndex((b) => b.on));
  const band = $derived(at < 0 ? null : bands[at]!);

  let width = $state(890);
  let height = $state(250);
  const plot = $derived({ left: 32, right: width - 8, top: 8, bottom: height - 17 });
  const rest = $derived(curve(p, FREQUENCIES, () => 0));
  /** With every moving band as far as it goes, when there is one. */
  const full = $derived(bands.some((b) => b.on && moves(b)) ? curve(p, FREQUENCIES, (_, b) => b.range) : null);
  /** The graph reaches further when the curve does. */
  const reach = $derived(
    bands.some((b) => b.on && !isCut(b.type) && Math.abs(b.db) > 15) || rest.some((v) => v > 16) ? 30 : 18,
  );

  const x = (hz: number) => plot.left + (Math.log(hz / LOWEST) / Math.log(HIGHEST / LOWEST)) * (plot.right - plot.left);
  const hzAt = (px: number) => LOWEST * (HIGHEST / LOWEST) ** ((px - plot.left) / (plot.right - plot.left));
  const y = (db: number) => (plot.top + plot.bottom) / 2 - (db / reach) * ((plot.bottom - plot.top) / 2);
  const dbAt = (py: number) => (((plot.top + plot.bottom) / 2 - py) / ((plot.bottom - plot.top) / 2)) * reach;
  const within = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));

  /** Each band's number sits on the curve at its own frequency. */
  const dots = $derived(
    bands.flatMap((b, i) => {
      if (!b.on) return [];
      const level = curve(p, [b.hz], () => 0)[0]!;
      return [{ i, b, left: within(x(b.hz), plot.left, plot.right), top: within(y(level), plot.top, plot.bottom) }];
    }),
  );

  let canvas = $state<HTMLCanvasElement>();
  const before = new Float32Array(SIZE / 2).fill(FLOOR);
  const after = new Float32Array(SIZE / 2).fill(FLOOR);
  const fresh = new Float32Array(SIZE / 2);
  const moved = new Float32Array(BANDS);

  /** The loudest bin under each point of the width, or the value between bins where points are closer. */
  function trace(g: CanvasRenderingContext2D, levels: Float32Array) {
    const bin = 48000 / SIZE;
    for (let px = plot.left; px <= plot.right; px += 2) {
      const from = hzAt(px - 1) / bin, to = hzAt(px + 1) / bin;
      let level = FLOOR;
      if (to - from < 1) {
        const k = Math.floor((from + to) / 2), t = (from + to) / 2 - k;
        level = levels[k]! * (1 - t) + levels[k + 1]! * t;
      } else {
        for (let k = Math.ceil(from); k <= to && k < levels.length; k++) level = Math.max(level, levels[k]!);
      }
      g.lineTo(px, plot.bottom - (within(level - FLOOR, 0, -FLOOR) / -FLOOR) * (plot.bottom - plot.top));
    }
  }

  function line(g: CanvasRenderingContext2D, values: Float32Array) {
    g.beginPath();
    for (let i = 0; i < values.length; i++) g.lineTo(x(FREQUENCIES[i]!), y(values[i]!));
  }

  function paint() {
    const g = canvas?.getContext('2d');
    if (!g || !canvas) return;
    const k = screen.scale * devicePixelRatio;
    const w = Math.round(width * k), h = Math.round(height * k);
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, width, height);
    const { left, right, top, bottom } = plot;

    g.font = '11px "Barlow Condensed", sans-serif';
    g.lineWidth = 1;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    for (const hz of [30, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 15000]) {
      g.fillStyle = '#f3eadb16';
      g.fillRect(Math.round(x(hz)), top, 1, bottom - top);
      g.fillStyle = '#99a0a9';
      if (hz !== 30 && hz !== 15000) g.fillText(hz >= 1000 ? `${hz / 1000}k` : String(hz), x(hz), bottom + 13);
    }
    g.textAlign = 'right';
    g.textBaseline = 'middle';
    const step = reach > 18 ? 12 : 6;
    for (let db = -2 * step; db <= 2 * step; db += step) {
      g.fillStyle = db ? '#f3eadb16' : '#f3eadb4a';
      g.fillRect(left, Math.round(y(db)), right - left, 1);
      g.fillStyle = '#99a0a9';
      g.fillText(db > 0 ? `+${db}` : String(db), left - 5, y(db));
    }

    g.save();
    g.beginPath();
    g.rect(left, top, right - left, bottom - top);
    g.clip();

    g.beginPath();
    g.moveTo(left, bottom);
    trace(g, after);
    g.lineTo(right, bottom);
    const shade = g.createLinearGradient(0, top, 0, bottom);
    shade.addColorStop(0, '#d9a27299');
    shade.addColorStop(1, '#8a684820');
    g.fillStyle = shade;
    g.fill();
    g.beginPath();
    trace(g, before);
    g.strokeStyle = '#f3eadb55';
    g.stroke();

    const now = curve(p, FREQUENCIES, (i) => moved[i]!);
    g.globalAlpha = settings.on ? 1 : 0.4;
    line(g, now);
    g.lineTo(right, y(0));
    g.lineTo(left, y(0));
    g.fillStyle = '#ffb00018';
    g.fill();
    if (full) {
      line(g, full);
      g.setLineDash([6, 5]);
      g.strokeStyle = '#e57b5c';
      g.lineWidth = 1.5;
      g.stroke();
      g.setLineDash([]);
    }
    line(g, now);
    g.strokeStyle = '#c0c4c9';
    g.lineWidth = 2.5;
    g.lineJoin = 'round';
    g.stroke();
    g.restore();
  }

  // Everything paint reads that can change brings it round again.
  $effect(paint);

  // What the engine hears and does, asked for as the screen is drawn.
  onMount(() => {
    let buffer: Float32Array | null = new Float32Array(CONTOUR_VALUES);
    let asked = 0;
    let frame = 0;
    let odd = false;
    const take = (levels: Float32Array, samples: Float32Array) => {
      spectrum(samples, fresh);
      // Falls slowly, so that it can be read.
      for (let k = 0; k < levels.length; k++) levels[k] = Math.max(fresh[k]!, levels[k]! - 2, FLOOR);
    };
    const got = (from: number, values: Float32Array, fx: FxType) => {
      if (fx !== 'contour') return;
      buffer = values as Float32Array<ArrayBuffer>;
      if (from !== index) return;
      take(before, values.subarray(0, SIZE));
      take(after, values.subarray(SIZE, 2 * SIZE));
      moved.set(values.subarray(2 * SIZE));
      paint();
    };
    const tick = () => {
      frame = requestAnimationFrame(tick);
      if ((odd = !odd) || still) return;
      // An answer that never came, as when sound was stopped, is not waited for for ever.
      if (!buffer && performance.now() - asked > 500) buffer = new Float32Array(CONTOUR_VALUES);
      if (buffer && player.draw(index, 'contour', buffer, got)) {
        buffer = null;
        asked = performance.now();
      }
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      player.listen(index, -1);
      player.draw(-1, 'contour', new Float32Array(1), () => {});
    };
  });

  function set(field: Field, value: number, which = at) {
    const control = controls[slotOf(which, field)]!;
    steer(sound.id, target(which, field), snap(control, value), `contour:${index}:${which}`);
  }
  const release = (which: number, ...fields: Field[]) => letGo(sound.id, ...fields.map((f) => target(which, f)));

  /** Writes a whole band at once. */
  function write(which: number, values: Band) {
    edit((project) => {
      const e = project.sounds[index]!.effects.find((each) => each.type === 'contour')!;
      FIELDS.forEach((f) => (e.p[slotOf(which, f)] = values[f]));
    });
  }

  function add(hz: number, db: number) {
    const which = freeBand(p);
    if (which < 0) return hint('All sixteen bands are in use.');
    const type = hz < 35 ? LOW_CUT : hz > 18000 ? HIGH_CUT : BELL;
    write(which, { ...REST, on: 1, type, hz: Math.round(hz), db: isCut(type) ? 0 : Math.round(db * 10) / 10, q: isCut(type) ? 0.71 : 1 });
    chosen = which;
  }

  /** A new band where there is none yet. */
  function addOne() {
    const taken = bands.filter((b) => b.on).map((b) => b.hz);
    const free = [1000, 250, 4000, 100, 10000, 500, 2000, 7000].find((hz) => taken.every((t) => Math.abs(Math.log2(t / hz)) > 0.5));
    add(free ?? 1000, 0);
  }

  function remove() {
    if (at >= 0) write(at, REST);
  }

  function shape(kind: 'Bell' | 'Shelf' | 'Cut' | 'Tilt') {
    const b = band!;
    const lowSide = b.hz < 1000;
    const type =
      kind === 'Bell' ? BELL
      : kind === 'Tilt' ? TILT
      : kind === 'Shelf' ? (b.type === LOW_SHELF ? HIGH_SHELF : b.type === HIGH_SHELF ? LOW_SHELF : lowSide ? LOW_SHELF : HIGH_SHELF)
      : b.type === LOW_CUT ? HIGH_CUT : b.type === HIGH_CUT ? LOW_CUT : lowSide ? LOW_CUT : HIGH_CUT;
    // A cut starts without a peak at its corner.
    if (isCut(type) && !isCut(b.type)) set('q', 0.71);
    set('type', type);
  }

  const shapes = $derived(
    (['Bell', 'Shelf', 'Cut', 'Tilt'] as const).map((kind) => {
      const type = band?.type;
      const on =
        kind === 'Bell' ? type === BELL
        : kind === 'Tilt' ? type === TILT
        : kind === 'Shelf' ? type === LOW_SHELF || type === HIGH_SHELF
        : type === LOW_CUT || type === HIGH_CUT;
      return { kind, on, text: on && (kind === 'Shelf' || kind === 'Cut') ? TYPES[type!] : kind };
    }),
  );

  const WORDS: Partial<Record<Field, string>> = {
    hz: 'Frequency', db: 'Gain', q: 'Width', slope: 'Slope', range: 'Range', threshold: 'Threshold', attack: 'Attack',
    release: 'Release',
  };
  const knobs = $derived.by((): Field[] => {
    if (!band) return [];
    if (isCut(band.type)) return band.slope > 6 ? ['hz', 'q', 'slope'] : ['hz', 'slope'];
    const width: Field[] = band.type === TILT ? [] : ['q'];
    return ['hz', 'db', ...width, 'range', 'threshold', 'attack', 'release'];
  });
  // These wait for the band to have a range.
  const idle = (field: Field) => band!.range === 0 && (field === 'threshold' || field === 'attack' || field === 'release');

  // Dragging a number moves its band; a second finger anywhere on the graph sets the width.
  const fingers = new Map<number, { x: number; y: number }>();
  let drag: { finger: number; band: number; x: number; y: number; from: Band; moved: boolean } | null = null;
  let pinch: { apart: number; q: number } | null = null;
  let tapped = { at: -1000, band: -1, x: 0, y: 0 };

  const apart = () => {
    const [a, b] = [...fingers.values()];
    return Math.max(10, Math.hypot(a!.x - b!.x, a!.y - b!.y));
  };

  function down(e: PointerEvent & { currentTarget: HTMLElement }) {
    if (still) return;
    const on = (e.target as HTMLElement).closest<HTMLElement>('[data-band]');
    if (!on && (e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    e.currentTarget.setPointerCapture(e.pointerId);
    if (fingers.size === 2 && band) {
      pinch = { apart: apart(), q: band.q };
      drag = null;
      return;
    }
    const which = on ? Number(on.dataset.band) : -1;
    const box = e.currentTarget.getBoundingClientRect();
    const here = { x: (e.clientX - box.left) / screen.scale, y: (e.clientY - box.top) / screen.scale };
    const twice = e.timeStamp - tapped.at < 350 && tapped.band === which && Math.hypot(e.clientX - tapped.x, e.clientY - tapped.y) < 30;
    tapped = { at: twice ? -1000 : e.timeStamp, band: which, x: e.clientX, y: e.clientY };
    if (which >= 0) {
      chosen = which;
      if (twice && !isCut(bands[which]!.type)) return set('db', 0, which);
      drag = { finger: e.pointerId, band: which, x: e.clientX, y: e.clientY, from: { ...bands[which]! }, moved: false };
    } else if (twice) {
      add(within(hzAt(here.x), LOWEST, HIGHEST), within(dbAt(here.y), -24, 24));
    }
  }

  function move(e: PointerEvent) {
    if (!fingers.has(e.pointerId)) return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch) {
      // Fingers apart make the band wider, which is a lower Q.
      if (fingers.size === 2) set('q', (pinch.q * pinch.apart) / apart());
      return;
    }
    if (!drag || drag.finger !== e.pointerId) return;
    const dx = (e.clientX - drag.x) / screen.scale, dy = (e.clientY - drag.y) / screen.scale;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    const from = drag.from;
    set('hz', within(hzAt(x(from.hz) + dx), 10, HIGHEST), drag.band);
    if (!isCut(from.type)) set('db', within(from.db - (dy / ((plot.bottom - plot.top) / 2)) * reach, -24, 24), drag.band);
    else if (from.slope > 6) set('q', from.q * 2 ** (-dy / 40), drag.band);
  }

  function up(e: PointerEvent) {
    if (!fingers.delete(e.pointerId)) return;
    if (pinch && fingers.size < 2) {
      pinch = null;
      release(at, 'q');
    }
    if (drag?.finger === e.pointerId) {
      release(drag.band, 'hz', 'db', 'q');
      drag = null;
    }
  }

  function keys(e: KeyboardEvent, i: number) {
    if (still) return;
    const b = bands[i]!;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') set('hz', b.hz * 2 ** ((e.key === 'ArrowRight' ? 1 : -1) / 12), i);
    else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !isCut(b.type)) set('db', b.db + (e.key === 'ArrowUp' ? 0.5 : -0.5), i);
    else if (e.key === 'PageUp' || e.key === 'PageDown') set('q', b.q * (e.key === 'PageUp' ? 1.2 : 1 / 1.2), i);
    else if (e.key === 'Delete') write(i, REST);
    else return;
    e.preventDefault();
  }

  const hear = (on: boolean) => player.listen(index, on ? at : -1);
  const said = $derived(band ? describeBand(band, at) : null);
  const label = (b: Band, i: number) =>
    `${describeBand(b, i).title}, ${controls[slotOf(i, 'hz')]!.format(b.hz)}${isCut(b.type) ? '' : `, ${controls[slotOf(i, 'db')]!.format(b.db)}`}`;
</script>

<!-- A group of the band buttons, which also answer to the keys. -->
<div
  class="graph"
  role="group"
  aria-label="Curve. Drag a band, or tap twice to add one."
  bind:clientWidth={width}
  bind:clientHeight={height}
  onpointerdown={down}
  onpointermove={move}
  onpointerup={up}
  onpointercancel={up}
>
  <canvas bind:this={canvas} aria-hidden="true"></canvas>
  <div class="heading">
    <h2>Parametric EQ</h2>
    <button class="add" disabled={still} onclick={addOne}>+ Band</button>
  </div>
  <div class="maker"><Plate model="TL-04" /></div>
  {#each dots as dot (dot.i)}
    <button
      class={['dot', { chosen: dot.i === at }]}
      style:left="{dot.left}px"
      style:top="{dot.top}px"
      style:--colour={COLOURS[dot.i % COLOURS.length]}
      data-band={dot.i}
      aria-label={label(dot.b, dot.i)}
      aria-pressed={dot.i === at}
      onclick={() => (chosen = dot.i)}
      onkeydown={(e) => keys(e, dot.i)}
      onkeyup={() => release(dot.i, 'hz', 'db', 'q')}><span>{dot.i + 1}</span></button
    >
  {/each}
</div>

<div class="under">
  <div class="about">
    {#if band && said}
      <p class="title">{said.title}</p>
      <p>{still ? 'Frozen: unfreeze to change it' : said.says}</p>
      <div class="tools">
        <button
          disabled={still}
          onpointerdown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            hear(true);
          }}
          onpointerup={() => hear(false)}
          onpointercancel={() => hear(false)}
          onkeydown={(e) => (e.key === ' ' || e.key === 'Enter') && !e.repeat && hear(true)}
          onkeyup={() => hear(false)}
          onblur={() => hear(false)}
          oncontextmenu={(e) => e.preventDefault()}>Hold to hear</button
        >
        {#if sound.channels === 2}
          <button
            disabled={still}
            aria-label="Channels: {CHANNELS[band.channels]}"
            onclick={() => set('channels', (band.channels + 1) % CHANNELS.length)}>{CHANNELS[band.channels]}</button
          >
        {/if}
        <button disabled={still} aria-label="Remove band {at + 1}" onclick={remove}>✕</button>
      </div>
    {:else}
      <p class="title">No bands yet</p>
      <p>Tap the curve twice, or press + Band.</p>
    {/if}
  </div>

  <div class="knobs">
    {#each knobs as field (field)}
      {const k = $derived(slotOf(at, field))}
      <Knob
        control={{ ...controls[k]!, label: WORDS[field]! }}
        value={p[k] ?? controls[k]!.initial}
        arc
        disabled={still || idle(field)}
        moved={hasLane(app.project!, sound.id, target(at, field))}
        onchange={(v) => set(field, v)}
        onrelease={() => release(at, field)}
      />
    {/each}
  </div>

  <div class="shapes" role="group" aria-label="Shape">
    {#each shapes as each (each.kind)}
      <button class={{ on: each.on }} aria-pressed={each.on} disabled={still || !band} onclick={() => shape(each.kind)}>{each.text}</button>
    {/each}
  </div>
</div>

<style>
  .graph {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: hidden;
    background: var(--panel);
    border: 2px solid #000000;
    border-radius: 9px;
    box-shadow: 0 1px 0 #494e55;
    touch-action: none;
  }
  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  .heading {
    position: absolute;
    top: 4px;
    left: 40px;
    display: flex;
    align-items: center;
    gap: 12px;
    pointer-events: none;
  }
  h2 {
    margin: 0;
    font-size: 23px;
  }
  .add {
    height: 32px;
    min-height: 32px;
    position: relative;
    font-size: 14px;
    pointer-events: auto;
  }
  .add::after {
    content: '';
    position: absolute;
    inset: -5px;
  }
  .maker {
    position: absolute;
    top: 7px;
    right: 9px;
    pointer-events: none;
  }
  .dot {
    position: absolute;
    width: 40px;
    height: 40px;
    min-height: 0;
    padding: 0;
    transform: translate(-50%, -50%);
    background: none;
    border: 0;
    box-shadow: none;
    touch-action: none;
  }
  .dot span {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    margin: auto;
    font-size: 14px;
    font-weight: 700;
    color: #0f1012;
    background: var(--colour);
    border-radius: 50%;
    box-shadow: 0 0 0 4px color-mix(in srgb, var(--colour) 28%, transparent);
  }
  .dot.chosen span {
    box-shadow: 0 0 0 8px color-mix(in srgb, var(--colour) 32%, transparent);
  }
  .under {
    display: flex;
    flex: none;
    align-items: center;
    gap: 8px;
    height: 100px;
  }
  .about {
    display: flex;
    flex-direction: column;
    justify-content: center;
    width: 208px;
    height: 100%;
    padding: 2px 10px;
    background: #111315;
    border-radius: 9px;
  }
  .about p {
    margin: 0;
    overflow: hidden;
    font-size: 13px;
    line-height: 16px;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .about .title {
    font-size: 15px;
    font-weight: 700;
    color: #ffc46b;
  }
  .tools {
    display: flex;
    gap: 5px;
    margin-top: 4px;
  }
  .tools button {
    min-width: 40px;
    min-height: 40px;
    padding: 0 8px;
    font-size: 13px;
    touch-action: none;
    user-select: none;
  }
  .knobs {
    display: flex;
    flex: 1;
    justify-content: center;
    min-width: 0;
    --knob-width: 72px;
    --knob-size: 58px;
    --knob-value: #ffc46b;
    /* The knobs sit at the foot of the screen, so the number is reached from above. */
    --knob-value-hit: -12px 0 -6px;
  }
  .shapes {
    display: grid;
    grid-template-columns: 74px 74px;
    grid-template-rows: 44px 44px;
    gap: 6px;
  }
  .shapes button {
    padding: 0 2px;
    font-size: 14px;
  }
  .shapes .on {
    color: #0f1012;
    background: #ffb000;
  }
</style>
