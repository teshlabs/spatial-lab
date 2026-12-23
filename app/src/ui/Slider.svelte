<script lang="ts">
  // One control of an effect: a slider or, for a few fixed values, a list. Double-tap resets.
  import type { Control } from '../effects.ts';

  let { control, value, onchange }: { control: Control; value: number; onchange: (v: number) => void } = $props();

  const STEPS = 1000;
  const toSlider = (v: number) =>
    control.log ? Math.round((Math.log(v / control.min) / Math.log(control.max / control.min)) * STEPS) : v;
  const fromSlider = (s: number) =>
    control.log ? Math.round(control.min * (control.max / control.min) ** (s / STEPS)) : s;
</script>

<label>
  <span class="name">{control.label}</span>
  {#if control.choices}
    <select aria-label={control.label} {value} onchange={(e) => onchange(Number(e.currentTarget.value))}>
      {#each control.choices as choice}<option value={choice.value}>{choice.label}</option>{/each}
    </select>
  {:else}
    <input
      type="range"
      aria-label={control.label}
      min={control.log ? 0 : control.min}
      max={control.log ? STEPS : control.max}
      step={control.log ? 1 : control.step}
      value={toSlider(value)}
      oninput={(e) => onchange(fromSlider(Number(e.currentTarget.value)))}
      ondblclick={() => onchange(control.initial)}
    />
    <span class="value">{control.format(value)}</span>
  {/if}
</label>

<style>
  label {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
  }
  .name {
    width: 9ch;
    font-size: 14px;
    line-height: 1.2;
  }
  input,
  select {
    flex: 1;
    min-width: 0;
  }
  .value {
    width: 8ch;
    text-align: right;
    font-size: 13px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
</style>
