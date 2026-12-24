<script lang="ts">
  // Keke's face: a wheel for each voice, turned by the engine, the four kinds of movement, and
  // the knobs.
  import { KEKE, TURNS, turnHz, type Effect } from '../../effects.ts';
  import { app } from '../../state.svelte.ts';
  import { letGo } from '../../steer.svelte.ts';
  import Plate from '../Plate.svelte';
  import { control, meter, set, value } from './face.svelte.ts';
  import FaceKnob from './FaceKnob.svelte';

  let { settings, index, still }: { settings: Effect; index: number; still: boolean } = $props();

  const id = $derived(app.project!.sounds[index]!.id);
  const at = (k: number) => value(settings, id, k);
  const put = (k: number, v: number) => {
    set(id, index, 'keke', k, v);
    letGo(id, `fx.keke.${k}`);
  };

  const modes = control('keke', KEKE.mode).choices!;
  const mode = $derived(Math.round(at(KEKE.mode)));
  const fast = $derived(at(KEKE.fast) > 0.5);
  /** Rotary pressed again changes the speed of its rotor. */
  const choose = (next: number) => (next === mode && next === 3 ? put(KEKE.fast, fast ? 0 : 1) : put(KEKE.mode, next));

  const bpm = $derived(app.project!.tempo.bpm);
  const note = $derived(bpm ? Math.round(at(KEKE.note)) : 0);

  const KNOBS = [KEKE.speed, KEKE.depth, KEKE.apart, KEKE.orbit, KEKE.feedback, KEKE.lean, KEKE.bass, KEKE.blend]
    .map((k, i) => ({ k, x: 74 + 110 * i, y: 282 }));

  // Where the engine has each voice in its turn. Until it has run, they stand as far apart as set.
  let turning = $state<number[] | null>(null);
  meter(
    () => index,
    'keke',
    (values) => {
      if (app.transport.playing && settings.on) turning = [values[0]!, values[1]!, values[2]!];
    },
  );
  const turns = $derived(turning ?? [0, 1, 2].map((v) => (v * at(KEKE.apart)) / 360));
</script>

<div class="paint">
  <div class="stage">
    <svg class="wheels" viewBox="0 0 640 244" aria-hidden="true">
      {#each turns as turn, v}
        {const x = 150 + 190 * v}
        <circle cx={x + 4} cy="127" r="88" fill="#000" fill-opacity="0.35" />
        <circle cx={x} cy="120" r="88" fill="#171514" />
        <circle cx={x} cy="120" r="84" fill="none" stroke="#34302d" stroke-width="7" stroke-dasharray="7 6" />
        <circle cx={x} cy="120" r="66" fill="#c9c2b4" />
        <circle cx={x} cy="120" r="59" fill="#22201e" />
        <g transform="rotate({(turn * 360).toFixed(1)} {x} 120)">
          {#each [0, 60, 120] as spoke}
            <path d="M{x} 60V180" transform="rotate({spoke} {x} 120)" stroke="#d8d1c3" stroke-width="7" />
          {/each}
          <circle cx={x} cy="76" r="8" fill="#ffb000" />
        </g>
        <circle cx={x} cy="120" r="17" fill="#d8d1c3" />
        <circle cx={x} cy="120" r="7" fill="#2a2724" />
        <text x={x} y="230">Voice {v + 1}</text>
      {/each}
    </svg>

    <p class="badge" aria-hidden="true">Chorus and rotary</p>
    <div class="plate"><Plate model="TL-10" /></div>

    <div class="modes" role="group" aria-label="Kind of movement">
      {#each modes as choice}
        <button aria-pressed={mode === choice.value} disabled={still} onclick={() => choose(choice.value)}>
          {choice.label}{choice.value === 3 && mode === 3 ? `: ${fast ? 'fast' : 'slow'}` : ''}
        </button>
      {/each}
    </div>

    <select
      aria-label="Speed as a note value"
      value={String(note)}
      disabled={still || !bpm}
      onchange={(e) => put(KEKE.note, Number(e.currentTarget.value))}
    >
      {#each TURNS as each, i}
        <option value={String(i)}>
          {i ? `${each.label}, ${turnHz(i, bpm ?? 120).toFixed(2)} Hz` : bpm ? 'Speed in Hz' : 'Set a tempo for note values'}
        </option>
      {/each}
    </select>

    {#each KNOBS as knob}
      <FaceKnob {settings} {index} still={still || (knob.k === KEKE.speed && note > 0)} {...knob} size={80} gap={-8} />
    {/each}

    {#each [[16, 16, -55], [899, 16, -8], [16, 352, 60], [899, 352, 12]] as [x, y, slot]}
      <i class="screw" style:left="{x! - 7}px" style:top="{y! - 7}px" style:rotate="{slot}deg" aria-hidden="true"></i>
    {/each}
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
    color: #f6f3df;
    background: #35742f url('../../assets/baked/paint.webp') center / cover;
  }
  /* The yellow band runs the width of the screen. */
  .paint::before {
    content: '';
    position: absolute;
    top: calc(50% + 30px);
    width: 100%;
    height: 24px;
    background: #ffc21a;
  }
  .stage {
    position: relative;
    flex: none;
    width: 915px;
    height: 364px;
    --knob-image: url('../../assets/baked/knob-amber.webp');
    --knob-pointer: #1a1a10;
    --knob-tick: #f6f3df;
    --knob-value: #f6f3df;
    --muted: #f6f3df;
    --mark: #f6f3df;
  }
  .wheels {
    position: absolute;
    left: 0;
    top: 0;
    width: 640px;
    height: 244px;
  }
  .wheels text {
    fill: #1c3a10;
    font-size: 18px;
    font-weight: 700;
    text-anchor: middle;
  }
  .badge {
    position: absolute;
    left: 650px;
    top: 16px;
    margin: 0;
    font-family: 'Barlow Condensed', sans-serif;
    font-size: 54px;
    line-height: 66px;
    color: #ffc21a;
  }
  .plate {
    position: absolute;
    left: 758px;
    top: 92px;
  }
  .modes {
    position: absolute;
    left: 650px;
    top: 132px;
    width: 236px;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 3px 4px;
  }
  .modes button {
    height: 30px;
    min-height: 30px;
    padding: 0;
    border: 0;
    border-radius: 5px;
    color: #f6f3df;
    background: #143a18;
    font-size: 15px;
    font-weight: 700;
  }
  .modes button[aria-pressed='true'] {
    color: #1a1208;
    background: #ffc21a;
  }
  select {
    position: absolute;
    left: 650px;
    top: 209px;
    width: 236px;
    height: 30px;
    min-height: 30px;
    border: 0;
    border-radius: 5px;
    color: #f6f3df;
    background: #143a18;
    font-weight: 600;
  }
  .screw {
    position: absolute;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: linear-gradient(#1a1612, #1a1612) center / 11px 2px no-repeat, #8b8175;
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.6), 0 1px 0 rgb(0 0 0 / 0.45);
  }
</style>
