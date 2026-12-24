<script lang="ts">
  // Drag up or right to raise, with a second finger down for five times finer. Double-tap
  // resets, a tap on the number opens a number pad, and the arrow keys and mouse wheel step it.
  import type { Control } from '../effects.ts';
  import { nudge, place, valueAt } from '../knob.ts';
  import NumberPad from './NumberPad.svelte';
  import { screen } from './screen.svelte.ts';

  let { control, value, disabled = false, moved = false, arc = false, onchange, onrelease }: {
    control: Control;
    value: number;
    disabled?: boolean;
    /** Draw how far along its travel it is round it. */
    arc?: boolean;
    /** Something other than the hand is moving it, such as a lane. */
    moved?: boolean;
    onchange: (v: number) => void;
    /** The hand has left it. */
    onrelease?: () => void;
  } = $props();

  // A mouse wheel has no lifting of the hand, so a pause stands for it.
  let resting: ReturnType<typeof setTimeout> | undefined;

  /** A full turn takes this much travel, in the screen's own units. */
  const TRAVEL = 180;
  const FINE = 5;
  const SWEEP = 270;

  let typing = $state(false);
  let drag: { pointer: number; x: number; y: number; at: number; moved: boolean } | null = null;
  const others = new Set<number>();
  let tapped = -1000;
  let rolled = 0;

  const angle = $derived(-SWEEP / 2 + place(control, value) * SWEEP);
  /** A point of a circle of radius 34, by degrees clockwise from the top. */
  const round = (a: number) => `${34 * Math.sin((a * Math.PI) / 180)} ${-34 * Math.cos((a * Math.PI) / 180)}`;

  function otherDown(e: PointerEvent) {
    if (drag && e.pointerId !== drag.pointer) others.add(e.pointerId);
  }
  const otherUp = (e: PointerEvent) => others.delete(e.pointerId);

  function down(e: PointerEvent & { currentTarget: HTMLElement }) {
    if (disabled || drag) return;
    e.preventDefault();
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag = { pointer: e.pointerId, x: e.clientX, y: e.clientY, at: place(control, value), moved: false };
    others.clear();
  }

  function move(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.pointer) return;
    const travel = (e.clientX - drag.x - (e.clientY - drag.y)) / screen.scale;
    if (!drag.moved && Math.abs(travel) < 3) return;
    drag.moved = true;
    drag.x = e.clientX;
    drag.y = e.clientY;
    drag.at = Math.max(0, Math.min(1, drag.at + travel / TRAVEL / (others.size ? FINE : 1)));
    const next = valueAt(control, drag.at);
    if (next !== value) onchange(next);
  }

  function up(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.pointer) return;
    const tap = !drag.moved && e.type === 'pointerup';
    drag = null;
    if (tap) {
      if (e.timeStamp - tapped < 350) onchange(control.initial);
      tapped = e.timeStamp;
    }
    onrelease?.();
  }

  /** A tap on the value types a number, or steps through a control's named settings. */
  function entered() {
    const choices = control.choices;
    if (!choices) typing = true;
    else onchange(choices[(choices.findIndex((c) => c.value === value) + 1) % choices.length]!.value);
  }

  function wheel(e: WheelEvent) {
    if (disabled) return;
    e.preventDefault();
    // A notch of a mouse wheel is about 100 px, or 3 lines. A trackpad sends many small amounts.
    rolled -= (e.deltaY * (e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 33 : 1)) / 100;
    const notches = Math.trunc(rolled);
    if (!notches) return;
    rolled -= notches;
    onchange(nudge(control, value, notches));
    clearTimeout(resting);
    resting = setTimeout(() => onrelease?.(), 500);
  }

  function keys(e: KeyboardEvent) {
    if (disabled) return;
    const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (by) onchange(nudge(control, value, by));
    else if (e.key === 'Home') onchange(control.min);
    else if (e.key === 'End') onchange(control.max);
    else return;
    e.preventDefault();
  }
</script>

<svelte:window onpointerdowncapture={otherDown} onpointerupcapture={otherUp} onpointercancelcapture={otherUp} />

<div class={['knob', { disabled }]}>
  <div
    class="turn"
    role="slider"
    tabindex={disabled ? -1 : 0}
    aria-label={control.label}
    aria-valuemin={control.min}
    aria-valuemax={control.max}
    aria-valuenow={value}
    aria-valuetext={control.format(value)}
    aria-disabled={disabled}
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={up}
    onkeydown={keys}
    onkeyup={() => onrelease?.()}
    onwheel={wheel}
  >
    <svg aria-hidden="true" viewBox="-38 -38 76 76">
      {#each [0, 1, 2, 3, 4, 5, 6] as tick}
        <path class="tick" d="M0 -34V-37" transform="rotate({-SWEEP / 2 + (tick * SWEEP) / 6})" />
      {/each}
      {#if arc && angle > -SWEEP / 2}
        <path class="arc" d="M{round(-SWEEP / 2)}A34 34 0 {angle > 180 - SWEEP / 2 ? 1 : 0} 1 {round(angle)}" />
      {/if}
      <path class="pointer" d="M0 -11V-22" transform="rotate({angle})" />
      {#if moved}<circle class="ring" r="31" />{/if}
    </svg>
  </div>
  <span class="label">{control.label}</span>
  <button class="value" {disabled} aria-label="Type {control.label}" onclick={entered}>{control.format(value)}</button>
</div>

{#if typing}
  <NumberPad
    {control}
    {value}
    {onchange}
    onclose={() => {
      typing = false;
      onrelease?.();
    }}
  />
{/if}

<style>
  .knob {
    display: flex;
    flex-direction: column;
    align-items: center;
    width: var(--knob-width, 116px);
  }
  .disabled {
    opacity: 0.5;
  }
  .turn {
    --size: var(--knob-size, 76px);
    width: var(--size);
    height: var(--size);
    /* The cap is baked a little up and left of centre to leave room for its shadow. */
    background: var(--knob-image, url('../assets/baked/knob.webp')) calc(var(--size) * 0.118) calc(var(--size) * 0.132) /
      calc(var(--size) * 0.79) calc(var(--size) * 0.79) no-repeat;
    border-radius: 50%;
    cursor: ns-resize;
    touch-action: none;
  }
  svg {
    display: block;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  .tick {
    stroke: var(--knob-tick, var(--muted));
    stroke-width: 1.5;
  }
  .pointer {
    stroke: var(--knob-pointer, #ffc46b);
    stroke-width: 3;
    stroke-linecap: round;
  }
  .arc {
    fill: none;
    stroke: var(--amber);
    stroke-width: 3.5;
    stroke-linecap: round;
  }
  .ring {
    fill: none;
    stroke: var(--amber);
    stroke-width: 1.5;
    stroke-dasharray: 3 4;
  }
  .label {
    margin-top: var(--knob-gap, 0);
    font-size: 14px;
    font-weight: 600;
    line-height: 15px;
    text-align: center;
  }
  .value {
    min-width: 72px;
    height: 24px;
    min-height: 24px;
    position: relative;
    padding: 0 4px;
    font-size: 13px;
    color: var(--knob-value, var(--muted));
    background: none;
    border: 0;
    box-shadow: none;
  }
  .value::after {
    content: '';
    position: absolute;
    inset: var(--knob-value-hit, -2px 0 -16px);
  }
</style>
