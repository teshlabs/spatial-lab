<script lang="ts">
  // Eko's face: the echoes on a map seen from above, front up, each where the settings put it.
  // Dragging one turns and spaces them all.
  import { EKO, NOTES, noteMs, type Effect } from '../../effects.ts';
  import { app } from '../../state.svelte.ts';
  import { letGo } from '../../steer.svelte.ts';
  import Plate from '../Plate.svelte';
  import { screen } from '../screen.svelte.ts';
  import { control, meter, set, value } from './face.svelte.ts';
  import FaceKnob from './FaceKnob.svelte';

  let { settings, index, still }: { settings: Effect; index: number; still: boolean } = $props();

  const sound = $derived(app.project!.sounds[index]!);
  const at = $derived((k: number) => value(settings, sound.id, k));
  const put = (k: number, v: number) => {
    const { min, max, step } = control('delay', k);
    set(sound.id, index, 'delay', k, Math.min(max, Math.max(min, Math.round(v / step) * step)));
  };
  const release = (k: number) => letGo(sound.id, `fx.delay.${k}`);

  const bpm = $derived(app.project!.tempo.bpm);
  const note = $derived(at(EKO.note));
  const time = $derived(note && bpm ? noteMs(note, bpm) : at(EKO.time));

  const KNOBS = [
    ...[EKO.time, EKO.repeats, EKO.tone].map((k, i) => ({ k, x: 74 + 90 * i, y: 122 })),
    ...[EKO.bass, EKO.drift, EKO.dirt].map((k, i) => ({ k, x: 74 + 90 * i, y: 248 })),
    ...[EKO.turn, EKO.rise, EKO.away].map((k, i) => ({ k, x: 661 + 90 * i, y: 122 })),
    ...[EKO.duck, EKO.blur, EKO.blend].map((k, i) => ({ k, x: 661 + 90 * i, y: 248 })),
  ];

  // The map: the listener in the middle, the sound where it is, and its echoes.
  const CENTRE = { x: 457, y: 182 };
  const NEAR = 62;
  const FAR = 146;
  /** Each echo farther than the sound is drawn farther out, up to eight times as far. */
  const out = (times: number) => NEAR + (FAR - NEAR) * Math.min(1, Math.log(times) / Math.log(8));
  const spot = (azimuth: number, r: number) => {
    const a = (azimuth * Math.PI) / 180;
    return { x: -r * Math.sin(a), y: -r * Math.cos(a) };
  };
  const echoes = $derived(
    Array.from({ length: Math.round(at(EKO.repeats)) }, (_, i) => {
      const times = i + 1;
      const level = Math.pow(at(EKO.feedback), i) / Math.pow(at(EKO.away), times);
      return {
        times,
        ...spot(sound.azimuth + times * at(EKO.turn), out(Math.pow(at(EKO.away), times))),
        r: 9 + 11 * Math.sqrt(level),
        level,
      };
    }),
  );
  const source = $derived(spot(sound.azimuth, NEAR));
  const path = $derived([source, ...echoes].map((e, i) => `${i ? 'L' : 'M'}${e.x.toFixed(1)} ${e.y.toFixed(1)}`).join(''));

  let dragging: { times: number; pointer: number } | null = null;
  function hold(e: PointerEvent & { currentTarget: HTMLElement }, times: number) {
    if (still) return;
    e.preventDefault();
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragging = { times, pointer: e.pointerId };
  }
  function drag(e: PointerEvent & { currentTarget: HTMLElement }) {
    if (!dragging || e.pointerId !== dragging.pointer) return;
    const box = e.currentTarget.parentElement!.getBoundingClientRect();
    const x = (e.clientX - box.left) / screen.scale - CENTRE.x;
    const y = (e.clientY - box.top) / screen.scale - CENTRE.y;
    const azimuth = (Math.atan2(-x, -y) * 180) / Math.PI;
    const { times } = dragging;
    // Of the turns that would bring this echo here, the one nearest what is set.
    const each = (azimuth - sound.azimuth) / times;
    const round = 360 / times;
    const turn = each + round * Math.round((at(EKO.turn) - each) / round);
    put(EKO.turn, turn > 180 ? turn - round : turn < -180 ? turn + round : turn);
    const far = Math.min(1, Math.max(0, (Math.hypot(x, y) - NEAR) / (FAR - NEAR)));
    put(EKO.away, Math.pow(8, far / times));
  }
  function drop(e: PointerEvent) {
    if (dragging?.pointer !== e.pointerId) return;
    dragging = null;
    release(EKO.turn);
    release(EKO.away);
  }
  function arrows(e: KeyboardEvent) {
    const [k, by] =
      e.key === 'ArrowLeft' ? [EKO.turn, 5] : e.key === 'ArrowRight' ? [EKO.turn, -5] :
      e.key === 'ArrowUp' ? [EKO.away, 0.05] : e.key === 'ArrowDown' ? [EKO.away, -0.05] : [-1, 0];
    if (k < 0 || still) return;
    e.preventDefault();
    put(k, at(k) + by);
    release(k);
  }

  /** How many echoes have no voice of their own, and whether the delay memory is full. */
  let shared = $state(0);
  let full = $state(false);
  meter(() => index, 'delay', (values) => {
    shared = values[0]!;
    full = values[1]! > 0;
  });
</script>

<div class="paint">
  <div class="stage">
    <h2>Delay</h2>
    <p class="kind">spatial delay</p>
    <div class="plate"><Plate model="TL-12" /></div>

    <FaceKnob {settings} {index} {still} k={EKO.feedback} x={270} y={44} size={44} gap={-4} />
    {#each KNOBS as knob}
      <div class={{ unused: knob.k === EKO.time && note > 0 && !!bpm }}>
        <FaceKnob {settings} {index} still={still || (knob.k === EKO.time && note > 0 && !!bpm)} {...knob} size={78} gap={-7} />
      </div>
    {/each}

    <svg class="map" viewBox="-164 -164 328 328" style:left="{CENTRE.x - 164}px" style:top="{CENTRE.y - 164}px" aria-hidden="true">
      <circle r="163" fill="#c9a06a" />
      <circle r="156" fill="#1c0b0c" />
      {#each [NEAR, (NEAR + FAR) / 2, FAR] as r}<circle {r} class="ring" />{/each}
      <path d={path} class="path" />
      {#each echoes as echo (echo.times)}
        <circle cx={echo.x} cy={echo.y} r={echo.r + 5} class="halo" />
        <circle cx={echo.x} cy={echo.y} r={echo.r} class="echo" style:opacity={0.45 + 0.55 * Math.sqrt(echo.level)} />
        <text x={echo.x} y={echo.y + 4}>{echo.times}</text>
      {/each}
      <circle cx={source.x} cy={source.y} r="5" fill={sound.colour} />
      <circle r="25" fill="#fff3dd" />
      <path d="M-7 -23 L0 -33 L7 -23Z" fill="#fff3dd" />
      <text class="you" y="5">You</text>
    </svg>
    <div class="handles">
      {#each echoes as echo (echo.times)}
        <button
          class="handle"
          role="slider"
          aria-label="Echo {echo.times}: turn"
          aria-valuemin="-180"
          aria-valuemax="180"
          aria-valuenow={Math.round(at(EKO.turn))}
          aria-valuetext="{Math.round(at(EKO.turn))} degrees each, {at(EKO.away).toFixed(2)} times as far"
          tabindex={echo.times === 1 ? 0 : -1}
          disabled={still}
          style:left="{CENTRE.x + echo.x - 16}px"
          style:top="{CENTRE.y + echo.y - 16}px"
          onpointerdown={(e) => hold(e, echo.times)}
          onpointermove={drag}
          onpointerup={drop}
          onpointercancel={drop}
          onkeydown={arrows}
        ></button>
      {/each}
    </div>

    <div class="time">
      <label>
        Time in
        <select
          value={String(note)}
          disabled={still || !bpm}
          onchange={(e) => {
            put(EKO.note, Number(e.currentTarget.value));
            release(EKO.note);
          }}
        >
          {#each NOTES as n, i}<option value={String(i)}>{n.label}</option>{/each}
        </select>
      </label>
      <span>{bpm ? (note ? `${Math.round(time)} ms at ${bpm} BPM` : '') : 'Set a tempo for note values'}</span>
    </div>
    <div class="way" role="group" aria-label="When the time changes">
      {#each control('delay', EKO.jump).choices! as choice}
        <button
          aria-pressed={at(EKO.jump) === choice.value}
          disabled={still}
          onclick={() => {
            put(EKO.jump, choice.value);
            release(EKO.jump);
          }}>{choice.label}</button
        >
      {/each}
    </div>
    {#if full || shared}
      <p class="warn" role="status">
        {full ? 'The delay memory is full: shorten the time or use fewer repeats.' : `Every voice is taken: ${shared} echoes go through the room.`}
      </p>
    {/if}
  </div>
</div>

<style>
  .paint {
    position: relative;
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 0;
    overflow: hidden;
    color: #fbe6cf;
    background: #6e2130 url('../../assets/baked/eko.webp') center / cover;
  }
  .stage {
    position: relative;
    flex: none;
    width: 915px;
    height: 364px;
    --knob-image: url('../../assets/baked/knob-cream.webp');
    --knob-pointer: #2a0b0e;
    --knob-tick: #fbe6cf;
    --knob-value: #fbe6cf;
    --mark: #fbe6cf;
  }
  h2 {
    position: absolute;
    top: 6px;
    left: 44px;
    margin: 0;
    font: 46px/56px 'Yeseva One', serif;
    color: #ffe9d2;
  }
  .kind {
    position: absolute;
    top: 36px;
    left: 142px;
    margin: 0;
    font-size: 16px;
    font-weight: 600;
  }
  .plate {
    position: absolute;
    top: 12px;
    right: 40px;
  }
  .unused {
    opacity: 0.5;
  }
  .map {
    position: absolute;
    width: 328px;
    height: 328px;
    pointer-events: none;
  }
  .ring {
    fill: none;
    stroke: #6d4636;
    stroke-width: 1;
  }
  .path {
    fill: none;
    stroke: #c58a12;
    stroke-width: 1.5;
    stroke-dasharray: 4 4;
  }
  .halo {
    fill: #ffb000;
    opacity: 0.18;
  }
  .echo {
    fill: #ffb000;
  }
  .map text {
    fill: #241008;
    font-size: 13px;
    font-weight: 700;
    text-anchor: middle;
  }
  .map .you {
    font-size: 15px;
  }
  .handle {
    position: absolute;
    width: 32px;
    height: 32px;
    min-width: 0;
    min-height: 0;
    padding: 0;
    border: 0;
    border-radius: 16px;
    background: none;
    box-shadow: none;
    touch-action: none;
  }
  .handle:focus-visible {
    outline: 2px solid #fff3dd;
  }
  .time {
    position: absolute;
    left: 40px;
    bottom: 6px;
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
  }
  label {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .time select {
    width: 72px;
  }
  .way {
    position: absolute;
    right: 40px;
    bottom: 6px;
    display: flex;
    gap: 6px;
  }
  .warn {
    position: absolute;
    left: 640px;
    right: 160px;
    bottom: 4px;
    margin: 0;
    font-size: 12px;
    line-height: 14px;
    color: #ffd27a;
  }
</style>
