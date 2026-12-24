<script lang="ts">
  // Harmattan's face: dust in the air, a compass of how long each side rings, and the curve of
  // how long it rings at each pitch. The compass and curve draw the settings themselves.
  import { HARMATTAN, type Effect } from '../../effects.ts';
  import { app } from '../../state.svelte.ts';
  import { letGo } from '../../steer.svelte.ts';
  import Plate from '../Plate.svelte';
  import { screen } from '../screen.svelte.ts';
  import { control, set, value } from './face.svelte.ts';
  import FaceKnob from './FaceKnob.svelte';

  let { settings, target, index, still, onroom, onunroom }: {
    settings: Effect;
    /** The sound or space return the settings belong to. */
    target: string;
    /** Its place, for undo: a sound's index, or -1 and -2 for the returns. */
    index: number;
    still: boolean;
    /** A room file has been picked. */
    onroom: (file: File) => void;
    /** A type has been picked, which takes the loaded room out. */
    onunroom: (type: number) => void;
  } = $props();

  const room = $derived(settings.room);
  const HEARD = { 1: 'mono, from ahead', 2: 'stereo', 4: 'ambisonic' };
  // What shapes the built tail or the reflections, and so does nothing to a loaded room.
  const BUILT: number[] = [HARMATTAN.size, HARMATTAN.early, HARMATTAN.density, HARMATTAN.drift, HARMATTAN.height, HARMATTAN.distance];

  const at = $derived((k: number) => value(settings, target, k));
  const put = (k: number, v: number) => {
    const { min, max } = control('harmattan', k);
    set(target, index, 'harmattan', k, Math.min(max, Math.max(min, v)));
  };
  const release = (k: number) => letGo(target, `fx.harmattan.${k}`);

  const KNOBS = [
    ...[HARMATTAN.before, HARMATTAN.size, HARMATTAN.early, HARMATTAN.density].map((k, i) => ({ k, x: 56 + 78 * i, y: 132 })),
    ...[HARMATTAN.drift, HARMATTAN.duck, HARMATTAN.width, HARMATTAN.blend].map((k, i) => ({ k, x: 56 + 78 * i, y: 254 })),
    ...[HARMATTAN.height, HARMATTAN.distance, HARMATTAN.tone].map((k, i) => ({ k, x: 680 + 86 * i, y: 244 })),
  ];

  // The compass. Front is up and left is left.
  const CENTRE = { x: 470, y: 180 };
  const SIDES = [
    { name: 'Front', k: HARMATTAN.front, dx: 0, dy: -1 },
    { name: 'Back', k: HARMATTAN.front + 1, dx: 0, dy: 1 },
    { name: 'Left', k: HARMATTAN.front + 2, dx: -1, dy: 0 },
    { name: 'Right', k: HARMATTAN.front + 3, dx: 1, dy: 0 },
  ];
  /** How far out a decay of `seconds` is drawn, and back. Short ones are given more room. */
  const reach = (seconds: number) => 30 + 92 * Math.pow(Math.log(seconds / 0.2) / Math.log(60), 1.6);
  const seconds = (r: number) => 0.2 * Math.pow(60, Math.pow(Math.max(0, r - 30) / 92, 1 / 1.6));

  /** The set decay towards an angle from straight ahead, to the left being positive. */
  function towards(angle: number): number {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const decay = (i: number) => at(HARMATTAN.front + i);
    return c * c * decay(c > 0 ? 0 : 1) + s * s * decay(s > 0 ? 2 : 3);
  }

  /** The line round which the tail has fallen by the same share of 60 dB. */
  const contour = (share: number) =>
    Array.from({ length: 72 }, (_, i) => {
      const angle = (i / 72) * 2 * Math.PI;
      const r = reach(towards(angle)) * share;
      return `${i ? 'L' : 'M'}${(-r * Math.sin(angle)).toFixed(1)} ${(-r * Math.cos(angle)).toFixed(1)}`;
    }).join('') + 'Z';

  let dragging: { side: number; pointer: number } | null = null;
  function drag(e: PointerEvent & { currentTarget: HTMLElement }, side: number) {
    if (!dragging || e.pointerId !== dragging.pointer) return;
    const box = e.currentTarget.parentElement!.getBoundingClientRect();
    const scale = screen.scale;
    const x = (e.clientX - box.left) / scale - CENTRE.x;
    const y = (e.clientY - box.top) / scale - CENTRE.y;
    const { dx, dy, k } = SIDES[side]!;
    put(k, Math.round(seconds(x * dx + y * dy) * 10) / 10);
  }
  function hold(e: PointerEvent & { currentTarget: HTMLElement }, side: number) {
    if (still) return;
    e.preventDefault();
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragging = { side, pointer: e.pointerId };
  }
  function drop(e: PointerEvent, k: number) {
    if (dragging?.pointer !== e.pointerId) return;
    dragging = null;
    release(k);
  }
  function arrows(e: KeyboardEvent, k: number, step: number) {
    const way = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -1 : 0;
    if (!way || still) return;
    e.preventDefault();
    put(k, Math.round((at(k) + way * step) * 100) / 100);
    release(k);
  }
  const reset = (k: number) => {
    if (still) return;
    put(k, control('harmattan', k).initial);
    release(k);
  };

  // Decay by pitch: five points, evenly set out, each a factor on the decay.
  const PANEL = { left: 634, top: 52, width: 261, height: 146 };
  const PITCHES = ['100', '400', '1.6k', '5k', '10k'];
  const pointX = (i: number) => 26 + 52 * i;
  /** Factors from 0.2 to 2 on a scale of ratios, low to high. */
  const pointY = (factor: number) => 122 - (Math.log(factor / 0.2) / Math.log(10)) * 90;
  const factor = (y: number) => 0.2 * Math.pow(10, (122 - y) / 90);
  const curve = $derived.by(() => {
    const ys = PITCHES.map((_, i) => pointY(at(HARMATTAN.pitch + i)));
    let d = `M0 ${ys[0]} L${pointX(0)} ${ys[0]}`;
    for (let i = 1; i < 5; i++) {
      const half = (pointX(i) - pointX(i - 1)) / 2;
      d += ` C${pointX(i - 1) + half} ${ys[i - 1]} ${pointX(i) - half} ${ys[i]} ${pointX(i)} ${ys[i]}`;
    }
    return `${d} L${PANEL.width} ${ys[4]}`;
  });
  /** The decay at the middle pitches, averaged over the sides. */
  const middle = $derived(
    ((SIDES.reduce((sum, s) => sum + at(s.k), 0) / 4) * (at(HARMATTAN.pitch + 1) + at(HARMATTAN.pitch + 2))) / 2,
  );

  let pulling: { i: number; pointer: number } | null = null;
  function pull(e: PointerEvent & { currentTarget: HTMLElement }) {
    if (!pulling || e.pointerId !== pulling.pointer) return;
    const box = e.currentTarget.parentElement!.getBoundingClientRect();
    put(HARMATTAN.pitch + pulling.i, Math.round(factor((e.clientY - box.top) / screen.scale) * 100) / 100);
  }
  function grab(e: PointerEvent & { currentTarget: HTMLElement }, i: number) {
    if (still) return;
    e.preventDefault();
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    pulling = { i, pointer: e.pointerId };
  }
  function ungrab(e: PointerEvent) {
    if (pulling?.pointer !== e.pointerId) return;
    release(HARMATTAN.pitch + pulling.i);
    pulling = null;
  }

  const holding = $derived(at(HARMATTAN.hold) >= 0.5);
</script>

<div class="dust">
  <div class="stage">
    <h2>Directional reverb</h2>
    <div class="plate"><Plate model="TL-11" /></div>

    <div class="types" role="group" aria-label="Type">
      {#each control('harmattan', HARMATTAN.type).choices! as choice}
        <button
          aria-pressed={!room && at(HARMATTAN.type) === choice.value}
          disabled={still}
          onclick={() => (room ? onunroom(choice.value) : put(HARMATTAN.type, choice.value))}>{choice.label}</button
        >
      {/each}
    </div>

    {#each KNOBS as knob}
      <div class={{ unused: room && BUILT.includes(knob.k) }}>
        <FaceKnob {settings} {target} {index} still={still || (!!room && BUILT.includes(knob.k))} {...knob} size={76} gap={-6} />
      </div>
    {/each}

    <svg class="compass" viewBox="-143 -143 286 286" style:left="{CENTRE.x - 143}px" style:top="{CENTRE.y - 143}px" aria-hidden="true">
      <circle r="142" fill="#7a5228" />
      <circle r="136" fill="url(#harmattan-bowl)" />
      <defs>
        <radialGradient id="harmattan-bowl" cx=".5" cy=".42" r=".6">
          <stop offset="0" stop-color="#5a3a1c" />
          <stop offset="1" stop-color="#1c0f06" />
        </radialGradient>
      </defs>
      {#each [46, 92, 132] as r}<circle {r} class="ring" />{/each}
      {#if !room}{#each [1, 0.66, 0.33] as share}<path d={contour(share)} class="contour" />{/each}{/if}
      <path d="M0 -15 C7 -5 9 -1 9 3 A9 9 0 0 1 -9 3 C-9 -1 -7 -5 0 -15Z" fill="#fbf1dc" />
      {#if room}
        <text y="-46">{room.name.length > 24 ? `${room.name.slice(0, 23)}…` : room.name}</text>
        <text y="44">{(room.frames / 48000).toFixed(1)} s, {HEARD[room.channels]}</text>
      {:else}
        <text y="-117">Front {at(HARMATTAN.front).toFixed(1)} s</text>
        <text y="124">Back {at(HARMATTAN.front + 1).toFixed(1)} s</text>
      {/if}
    </svg>
    <div class="handles">
      {#each room ? [] : SIDES as side, i}
        {const r = $derived(reach(at(side.k)))}
        <button
          class="handle"
          role="slider"
          aria-label="{side.name} decay"
          aria-valuemin="0.2"
          aria-valuemax="12"
          aria-valuenow={at(side.k)}
          aria-valuetext="{at(side.k).toFixed(1)} seconds"
          disabled={still}
          style:left="{CENTRE.x + side.dx * r - 20}px"
          style:top="{CENTRE.y + side.dy * r - 20}px"
          onpointerdown={(e) => hold(e, i)}
          onpointermove={(e) => drag(e, i)}
          onpointerup={(e) => drop(e, side.k)}
          onpointercancel={(e) => drop(e, side.k)}
          ondblclick={() => reset(side.k)}
          onkeydown={(e) => arrows(e, side.k, 0.1)}
        ></button>
      {/each}
    </div>
    <p class="caption">{room ? 'A loaded room. Tap a type to leave it.' : 'Pull a handle to make one side ring longer'}</p>

    <div class={['pitch', { unused: room }]} style:left="{PANEL.left}px" style:top="{PANEL.top}px">
      <p><span>Decay by pitch</span><b>{room ? 'as recorded' : `${middle.toFixed(1)} s`}</b></p>
      <svg viewBox="0 0 {PANEL.width} {PANEL.height}" aria-hidden="true">
        {#if !room}
          <path d="{curve} L{PANEL.width} 124 L0 124Z" class="under" />
          <path d={curve} class="line" />
        {/if}
        {#each PITCHES as name, i}<text x={pointX(i)} y="139">{name}</text>{/each}
      </svg>
      {#each room ? [] : PITCHES as name, i}
        <button
          class="handle"
          role="slider"
          aria-label="Decay at {name} Hz"
          aria-valuemin="0.2"
          aria-valuemax="2"
          aria-valuenow={at(HARMATTAN.pitch + i)}
          aria-valuetext="{at(HARMATTAN.pitch + i).toFixed(2)} times"
          disabled={still}
          style:left="{pointX(i) - 20}px"
          style:top="{pointY(at(HARMATTAN.pitch + i)) - 20}px"
          onpointerdown={(e) => grab(e, i)}
          onpointermove={pull}
          onpointerup={ungrab}
          onpointercancel={ungrab}
          ondblclick={() => reset(HARMATTAN.pitch + i)}
          onkeydown={(e) => arrows(e, HARMATTAN.pitch + i, 0.05)}
        ></button>
      {/each}
    </div>

    <button
      class="hold"
      aria-pressed={holding && !room}
      disabled={still || !!room}
      onclick={() => put(HARMATTAN.hold, holding ? 0 : 1)}>Hold the tail</button
    >
    <label class="button load">
      Load a room
      <input
        type="file"
        accept=".wav,audio/wav,audio/x-wav"
        disabled={still || !!app.busy}
        data-testid="load-room"
        onchange={(event) => {
          const input = event.currentTarget;
          if (input.files?.length) onroom(input.files[0]!);
          // So that picking the same file again is noticed.
          input.value = '';
        }}
      />
    </label>
  </div>
</div>

<style>
  .dust {
    position: relative;
    flex: 1;
    display: flex;
    justify-content: center;
    min-height: 0;
    overflow: hidden;
    color: #2a1a0a;
    background: #cfa468 url('../../assets/baked/harmattan.webp') center / cover;
  }
  .stage {
    position: relative;
    flex: none;
    align-self: center;
    width: 915px;
    height: 364px;
    --knob-image: url('../../assets/baked/knob-brown.webp');
    --knob-pointer: #ffdf9e;
    --knob-tick: #2a1a0a;
    --knob-value: #2a1a0a;
  }
  h2 {
    position: absolute;
    top: 6px;
    left: 24px;
    margin: 0;
    font: 40px/46px 'Yeseva One', serif;
  }
  .plate {
    position: absolute;
    top: 14px;
    right: 20px;
  }
  .types {
    position: absolute;
    top: 54px;
    left: 20px;
    display: flex;
    gap: 4px;
  }
  .types button {
    width: 58px;
    min-width: 0;
    height: 40px;
    min-height: 40px;
    padding: 0;
    font-weight: 700;
    color: #2a1a0a;
    background: #f6ddae99;
    border: 0;
    box-shadow: none;
  }
  .types button[aria-pressed='true'] {
    color: #ffe1a6;
    background: #2c1a0b;
  }
  .compass {
    position: absolute;
    width: 286px;
    height: 286px;
    filter: drop-shadow(5px 8px 5px #0005);
  }
  .ring {
    fill: none;
    stroke: #ffdf9e33;
  }
  .contour {
    fill: #ffb24a30;
    stroke: #ffd58a;
    stroke-width: 1.2;
  }
  .compass text {
    fill: #fbf1dc;
    font-size: 15px;
    font-weight: 700;
    text-anchor: middle;
    paint-order: stroke;
    stroke: #1c0f06;
    stroke-width: 3;
  }
  .handles {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .handle {
    position: absolute;
    width: 40px;
    height: 40px;
    min-width: 0;
    min-height: 0;
    padding: 0;
    background: radial-gradient(circle, #ffb547 0 9px, #fbf1dc 9px 11px, transparent 11.5px);
    border: 0;
    border-radius: 50%;
    box-shadow: none;
    pointer-events: auto;
    touch-action: none;
  }
  .caption {
    position: absolute;
    top: 336px;
    left: 344px;
    width: 280px;
    margin: 0;
    font-size: 13px;
    font-weight: 600;
    text-align: center;
  }
  .pitch {
    position: absolute;
    width: 261px;
    height: 146px;
    color: #fbf1dc;
    background: #1f1107;
    border-radius: 8px;
  }
  .pitch p {
    display: flex;
    justify-content: space-between;
    margin: 0;
    padding: 6px 13px;
    font-size: 15px;
    font-weight: 700;
  }
  .pitch b {
    color: #ffb547;
  }
  .pitch svg {
    position: absolute;
    inset: 0;
    width: 261px;
    height: 146px;
    pointer-events: none;
  }
  .under {
    fill: #7a5a2a55;
  }
  .line {
    fill: none;
    stroke: #ffd58a;
    stroke-width: 2.5;
  }
  .pitch text {
    fill: #e8d5b0;
    font-size: 12px;
    text-anchor: middle;
  }
  .hold {
    position: absolute;
    top: 320px;
    left: 648px;
    width: 110px;
    height: 40px;
    min-height: 40px;
    font-weight: 700;
    color: #2a1a0a;
    background: #f6ddae99;
    border: 0;
  }
  .unused {
    opacity: 0.45;
  }
  .load {
    position: absolute;
    top: 320px;
    left: 768px;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 112px;
    height: 40px;
    min-height: 40px;
    padding: 0;
    font-weight: 700;
    color: #2a1a0a;
    background: #f6ddae99;
    border: 0;
  }
  .load input {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
  }
  .hold[aria-pressed='true'] {
    color: #ffe1a6;
    background: #2c1a0b;
  }
</style>
