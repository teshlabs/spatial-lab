<script lang="ts">
  // Go Slow's face: a car for each of the sixteen steps, where the song is through them, and the
  // knobs.
  import { GOSLOW, MOVES, stepSamples, type Effect } from '../../effects.ts';
  import { app } from '../../state.svelte.ts';
  import { letGo } from '../../steer.svelte.ts';
  import Plate from '../Plate.svelte';
  import { control, meter, set, value } from './face.svelte.ts';
  import FaceKnob from './FaceKnob.svelte';
  import { pattern } from './goslow.ts';

  let { settings, index, still }: { settings: Effect; index: number; still: boolean } = $props();

  const id = $derived(app.project!.sounds[index]!.id);
  const at = (k: number) => value(settings, id, k);
  const put = (k: number, v: number) => {
    set(id, index, 'goslow', k, v);
    letGo(id, `fx.goslow.${k}`);
  };

  const KNOBS = [GOSLOW.smooth, GOSLOW.gate, GOSLOW.swing, GOSLOW.drop, GOSLOW.wander, GOSLOW.blend]
    .map((k, i) => ({ k, x: 478 + 76 * i, y: 292 }));
  const lengths = control('goslow', GOSLOW.length).choices!;
  const length = $derived(Math.round(at(GOSLOW.length)));

  const cars = $derived(
    Array.from({ length: GOSLOW.steps }, (_, k) => ({ k, move: Math.round(at(k)), x: 9 + 56 * k, y: k % 2 ? 172 : 88 })),
  );

  // The curve: across is time through the pattern, up is how far into it the song has got.
  const drawn = $derived(
    pattern(
      Array.from({ length: GOSLOW.length }, (_, k) => at(k)),
      stepSamples(length, app.project!.tempo.bpm),
    ),
  );
  const across = (share: number) => 32 + 388 * share;
  const up = (share: number) => 344 - 72 * Math.max(-0.1, Math.min(1.05, share));
  const line = $derived(
    Array.from({ length: 193 }, (_, i) => {
      const u = (i / 192) * drawn.length;
      // Just short of each step's end, so that a jump is drawn as a jump.
      const within = i === 192 ? u - 1 : u;
      return `${i ? 'L' : 'M'}${across(i / 192).toFixed(1)} ${up((within + drawn.offset(within)) / drawn.length).toFixed(1)}`;
    }).join(''),
  );

  // While it plays: the step the engine is in, the song time within the pattern, and how far the
  // engine says it has slipped from it.
  let step = $state(-1);
  let now = $state(0);
  let slip = $state(0);
  meter(
    () => index,
    'goslow',
    (values) => {
      const playing = app.transport.playing && settings.on;
      step = playing ? values[0]! : -1;
      if (!playing) return;
      now = (app.transport.frame % drawn.length) / drawn.length;
      slip = (values[1]! * 48000) / drawn.length;
    },
  );
</script>

<div class="road">
  <div class="stage">
    <svg class="ground" viewBox="0 0 915 364" aria-hidden="true">
      <rect y="80" width="915" height="168" fill="#1e1d1c" fill-opacity="0.75" />
      <path d="M0 78H915M0 250H915" stroke="#ffc21a" stroke-width="4" />
      <path d="M0 164H915" stroke="#f3eadb" stroke-width="3" stroke-dasharray="26 20" stroke-opacity="0.55" />
      <rect x="24" y="262" width="404" height="92" rx="7" fill="#0f0e0d" />
      <path d="M{across(0)} {up(0)}L{across(1)} {up(1)}" stroke="#6b6358" stroke-dasharray="3 5" />
      <path d={line} fill="none" stroke="#ffb000" stroke-width="3" stroke-linejoin="round" />
      {#if step >= 0}
        <circle cx={across(now)} cy={up(now + slip)} r="5" fill="#f3eadb" />
      {/if}
      <text x="36" y="280" font-size="13" font-weight="600" fill="#cbbda6">Where the song is</text>
    </svg>

    <p class="title">Stutter</p>
    <div class="plate"><Plate model="TL-13" /></div>
    <p class="how">Sixteen steps. Tap a car to change how that moment of the song moves.</p>
    <div class="length">
      <select aria-label="Step length" value={length} disabled={still} onchange={(e) => put(GOSLOW.length, Number(e.currentTarget.value))}>
        {#each lengths as choice}<option value={choice.value}>{choice.label}</option>{/each}
      </select>
      <span aria-hidden="true">a step</span>
    </div>

    {#each cars as car}
      <button
        class={['car', `m${car.move}`, { here: step === car.k }]}
        style:left="{car.x}px"
        style:top="{car.y}px"
        aria-label="Step {car.k + 1}: {MOVES[car.move]}"
        disabled={still}
        onclick={() => put(car.k, (car.move + 1) % MOVES.length)}
      >
        <i class="body"><i class="front"></i><b>{MOVES[car.move]}</b><i class="back"></i><i class="lights"></i></i>
      </button>
    {/each}

    {#each KNOBS as knob}<FaceKnob {settings} {index} {still} {...knob} size={66} gap={-6} />{/each}
  </div>
</div>

<style>
  .road {
    position: relative;
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 0;
    overflow: hidden;
    color: #f3eadb;
    background: #2b2a28 url('../../assets/baked/asphalt.webp') center / cover;
  }
  .stage {
    position: relative;
    flex: none;
    width: 915px;
    height: 364px;
    --knob-image: url('../../assets/baked/knob-gold.webp');
    --knob-pointer: #17110a;
    --knob-tick: #f3eadb;
    --knob-value: #f3eadb;
    --muted: #f3eadb;
    --mark: #f3eadb;
  }
  .ground {
    position: absolute;
    inset: 0;
    width: 915px;
    height: 364px;
  }
  .title {
    position: absolute;
    left: 28px;
    top: 18px;
    margin: 0;
    font-family: 'Barlow Condensed', sans-serif;
    font-size: 42px;
    line-height: 52px;
  }
  .plate {
    position: absolute;
    left: 210px;
    top: 24px;
  }
  .how {
    position: absolute;
    left: 362px;
    top: 28px;
    width: 420px;
    margin: 0;
    font-size: 16px;
    font-weight: 500;
    line-height: 20px;
    color: #e2d6c2;
  }
  .length {
    position: absolute;
    right: 16px;
    top: 14px;
    display: flex;
    flex-direction: column;
    align-items: center;
    font-size: 13px;
    font-weight: 600;
  }
  .length select {
    width: 76px;
    height: 40px;
    border: 0;
    border-radius: 6px;
    color: #ffc46b;
    background: #14100c;
    font: inherit;
    font-size: 16px;
    text-align: center;
  }
  /* A car takes the finger over its whole lane. */
  .car {
    position: absolute;
    width: 56px;
    height: 76px;
    padding: 0;
    border: 0;
    background: none;
    box-shadow: none;
  }
  .body {
    position: absolute;
    left: 5px;
    top: 6px;
    width: 46px;
    height: 66px;
    border-radius: 11px;
    background: var(--paint);
    box-shadow: 0 5px 0 rgb(0 0 0 / 0.45);
    font-style: normal;
  }
  .m0 {
    --paint: #9cc46a;
  }
  .m1 {
    --paint: #ffc21a;
  }
  .m2 {
    --paint: #e0503a;
  }
  .m3 {
    --paint: #c7a3cf;
  }
  .m4 {
    --paint: #f3eadb;
  }
  .body i {
    position: absolute;
    left: 6px;
    width: 34px;
    border-radius: 4px;
  }
  .front {
    top: 13px;
    height: 15px;
    background: rgb(20 22 26 / 0.8);
  }
  .back {
    top: 48px;
    height: 10px;
    background: rgb(20 22 26 / 0.6);
  }
  .body b {
    position: absolute;
    top: 30px;
    left: 0;
    width: 100%;
    text-align: center;
    font-size: 14px;
    font-weight: 700;
    line-height: 16px;
    color: #17110a;
  }
  /* Head lamps, red while the car is stopped or going back. */
  .body .lights {
    left: 5px;
    top: 60px;
    width: 36px;
    height: 5px;
    --lamp: #ffcf8a;
    background: linear-gradient(90deg, var(--lamp) 9px, transparent 9px 27px, var(--lamp) 27px);
  }
  .m2 .lights,
  .m3 .lights {
    --lamp: #ff2a10;
  }
  .here .body {
    outline: 2px solid #fff;
    outline-offset: 2px;
  }
</style>
