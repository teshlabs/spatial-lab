<script lang="ts">
  // Danfo's face, painted as the yellow Lagos bus. The meter shows what the engine is really
  // turning the sound down by.
  import { onMount } from 'svelte';
  import { EFFECTS, type Effect, type FxType } from '../../effects.ts';
  import { app, player } from '../../state.svelte.ts';
  import { hasLane, letGo, shown, steer } from '../../steer.svelte.ts';
  import Knob from '../Knob.svelte';
  import Plate from '../Plate.svelte';

  let { settings, index, still }: { settings: Effect; index: number; still: boolean } = $props();

  const controls = EFFECTS.danfo.controls;
  const [DRIVE, OUTPUT, ATTACK, RELEASE, RATIO, MIX, BASS, IRON] = [0, 1, 2, 3, 4, 5, 6, 7];
  const sound = $derived(app.project!.sounds[index]!);
  const moved = (k: number) => hasLane(app.project!, sound.id, `fx.danfo.${k}`);
  const value = (k: number) =>
    moved(k) ? shown(app.project!, sound.id, `fx.danfo.${k}`, app.transport.frame) : (settings.p[k] ?? controls[k]!.initial);
  const set = (k: number, v: number) => steer(sound.id, `fx.danfo.${k}`, v, `fx:${index}:danfo:${k}`);

  /** Where each knob sits on the face, by its centre, and how big it is. */
  const KNOBS = [
    { k: DRIVE, x: 112, y: 205, size: 185, gap: -24 },
    { k: OUTPUT, x: 272, y: 205, size: 145, gap: -18 },
    { k: ATTACK, x: 392, y: 150, size: 82, gap: -8 },
    { k: RELEASE, x: 392, y: 270, size: 82, gap: -8 },
    { k: MIX, x: 852, y: 118, size: 63, gap: -8 },
    { k: BASS, x: 852, y: 206, size: 63, gap: -8 },
    { k: IRON, x: 852, y: 294, size: 63, gap: -8 },
  ];
  /** The marks round the two large knobs, from one end of their travel to the other. */
  const SCALES = [
    { x: 112, y: 205, from: 64, to: 71, words: 86, names: ['0', '', '12', '', '24', '', '36'] },
    { x: 272, y: 205, from: 50, to: 56, words: 68, names: ['-36', '', '-18', '', '0'] },
  ];
  const point = (x: number, y: number, r: number, degrees: number) =>
    [x + r * Math.sin((degrees * Math.PI) / 180), y - r * Math.cos((degrees * Math.PI) / 180)] as const;

  // The meter falls more slowly than it rises, so that the eye can follow it.
  let needle = $state(0);
  let reading = $state('0.0');
  const RATIOS = [3, 2, 1, 0, 4];

  onMount(() => {
    let frame = 0;
    let buffer: Float32Array<ArrayBuffer> | null = new Float32Array(1);
    let last = performance.now();
    let written = 0;
    const got = (from: number, values: Float32Array, fx: FxType) => {
      if (fx !== 'danfo') return;
      buffer = values as Float32Array<ArrayBuffer>;
      if (from !== index) return;
      const now = performance.now();
      const working = app.transport.playing && settings.on && !still;
      const to = working ? values[0]! : 0;
      needle = to > needle ? to : to + (needle - to) * Math.exp(-(now - last) / 220);
      last = now;
      if (now - written > 100 || !working) {
        written = now;
        reading = needle.toFixed(1);
      }
    };
    const tick = () => {
      frame = requestAnimationFrame(tick);
      if (buffer && player.draw(index, 'danfo', buffer, got)) buffer = null;
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  });

  /** The dial reads 0 to 20 dB, from the lower right round to the lower left. */
  const swing = (db: number) => (10 - Math.max(0, Math.min(20.5, db))) * 13.4;
</script>

<div class="paint">
  <div class="stage">
    <div class="stripe" style:top="26px"></div>
    <div class="stripe" style:top="51px"></div>

    <p class="badge" aria-hidden="true">Danfo</p>
    <div class="plate"><Plate model="TL-01" /></div>

    <svg class="marks" viewBox="0 0 915 364" aria-hidden="true">
      {#each SCALES as scale}
        {#each scale.names as name, i}
          {const a = $derived(-135 + (i * 270) / (scale.names.length - 1))}
          {const [x1, y1] = $derived(point(scale.x, scale.y, scale.from, a))}
          {const [x2, y2] = $derived(point(scale.x, scale.y, scale.to, a))}
          {const [tx, ty] = $derived(point(scale.x, scale.y, scale.words, a))}
          <path d="M{x1} {y1}L{x2} {y2}" />
          {#if name}<text x={tx} y={ty}>{name}</text>{/if}
        {/each}
      {/each}
    </svg>

    {#each KNOBS as knob}
      {const control = $derived(controls[knob.k]!)}
      <div
        class={['spot', { large: knob.size > 100 }]}
        style:left="{knob.x - 0.513 * knob.size}px"
        style:top="{knob.y - 0.514 * knob.size}px"
        style:--knob-width="{knob.size}px"
        style:--knob-size="{knob.size}px"
        style:--knob-gap="{knob.gap}px"
      >
        <Knob
          {control}
          value={value(knob.k)}
          disabled={still}
          moved={moved(knob.k)}
          onchange={(v) => set(knob.k, v)}
          onrelease={() => letGo(sound.id, `fx.danfo.${knob.k}`)}
        />
      </div>
    {/each}

    <div class="ratios" role="group" aria-label="Ratio">
      {#each RATIOS as choice}
        <button aria-pressed={value(RATIO) === choice} disabled={still} onclick={() => set(RATIO, choice)}>
          {controls[RATIO]!.choices![choice]!.label}
        </button>
      {/each}
      <span aria-hidden="true">Ratio</span>
    </div>

    <svg class="meter" viewBox="-118 -118 236 236" role="img" aria-label="Turned down by {reading} dB">
      <defs>
        <linearGradient id="danfo-bezel" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#8b8175" />
          <stop offset=".5" stop-color="#2a2520" />
          <stop offset="1" stop-color="#57504a" />
        </linearGradient>
        <radialGradient id="danfo-face" cx=".5" cy=".4" r=".7">
          <stop offset="0" stop-color="#fff3cf" />
          <stop offset=".8" stop-color="#f2cf83" />
          <stop offset="1" stop-color="#c78f3a" />
        </radialGradient>
      </defs>
      <circle r="116" fill="url(#danfo-bezel)" />
      <circle r="106" fill="url(#danfo-face)" stroke="#000" stroke-opacity=".6" stroke-width="2" />
      <g class="dial">
        {#each Array.from({ length: 21 }, (_, i) => i) as db}
          {const long = $derived(db % 5 === 0)}
          <path d="M0 {long ? -84 : -90}V-97" stroke-width={long ? 2.5 : 1} transform="rotate({swing(db)})" />
          {#if long}
            {const [tx, ty] = $derived(point(0, 0, 68, swing(db)))}
            <text class="number" x={tx} y={ty}>{db}</text>
          {/if}
        {/each}
        <text class="caption" y="45">dB reduction</text>
        <text class="value" y="68">{reading}</text>
      </g>
      <path class="needle" d="M-2.5 12L-.8 -92H.8L2.5 12Z" transform="rotate({swing(needle)})" />
      <circle r="11" fill="#1b1916" />
      <circle r="4" fill="#8b8175" />
    </svg>
  </div>
  {#each ['top left', 'top right', 'bottom left', 'bottom right'] as corner, i}
    <span class={['screw', corner]} style:--slot="{[45, -20, 20, -40][i]}deg"></span>
  {/each}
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
    color: #17100a;
    background: #f4b50c url('../../assets/baked/danfo.webp') center / cover;
  }
  .stage {
    position: relative;
    flex: none;
    width: 915px;
    height: 364px;
  }
  /* The stripes run past the stage to the edges of a wider screen. */
  .stripe {
    position: absolute;
    left: -400px;
    right: -400px;
    height: 17px;
    background: #17130e;
  }
  .badge {
    position: absolute;
    top: 16px;
    left: 306px;
    width: 230px;
    height: 62px;
    box-sizing: border-box;
    margin: 0;
    font: 46px/58px Danfo, serif;
    text-align: center;
    color: #b3261a;
    background: #f7be14;
    border: 2.5px solid #17130e;
    border-radius: 5px;
  }
  .plate {
    position: absolute;
    top: 34px;
    right: 19px;
  }
  .marks {
    position: absolute;
    inset: 0;
    width: 915px;
    height: 364px;
    pointer-events: none;
  }
  .marks path {
    stroke: #17110a;
    stroke-width: 1.6;
  }
  .marks text {
    fill: #17110a;
    font-size: 12px;
    font-weight: 600;
    text-anchor: middle;
    dominant-baseline: middle;
  }
  /* A knob's square is larger than its cap: what is round it does not take the finger. */
  .spot {
    position: absolute;
    --knob-pointer: #ffcf2e;
    --knob-tick: #17110a;
    --knob-value: #17110a;
    --knob-value-hit: -16px 0 -6px;
  }
  .large :global(.turn) {
    clip-path: circle(42% at 51.3% 51.4%);
  }
  .spot :global(.label) {
    position: relative;
    pointer-events: none;
  }
  .spot :global(.value) {
    height: 18px;
    min-height: 18px;
    font-weight: 600;
  }
  /* The two large knobs have their own marks, with numbers. */
  .large {
    --knob-tick: transparent;
  }
  .large :global(.label) {
    font-size: 18px;
  }
  .ratios {
    position: absolute;
    top: 96px;
    left: 466px;
    display: flex;
    flex-direction: column;
    gap: 5px;
    width: 62px;
    text-align: center;
  }
  .ratios button {
    height: 40px;
    min-height: 40px;
    padding: 0;
    font-size: 18px;
    font-weight: 700;
    color: #f3eadb;
    background: linear-gradient(#51483d, #2f2922);
    border: 1px solid #17100a;
    border-radius: 6px;
    box-shadow: inset 0 1px 0 #7a6e5f, 0 2px 3px #0006;
  }
  .ratios button[aria-pressed='true'] {
    color: #fff;
    background: linear-gradient(#e2503e, #b3261a);
    box-shadow: inset 0 2px 5px #0007;
  }
  .ratios span {
    font-size: 17px;
    font-weight: 700;
  }
  .meter {
    position: absolute;
    top: 88px;
    left: 558px;
    width: 236px;
    height: 236px;
    filter: drop-shadow(3px 7px 5px #0007);
  }
  .dial path {
    stroke: #17110a;
  }
  .dial text {
    fill: #17110a;
    text-anchor: middle;
    dominant-baseline: middle;
  }
  .dial .number {
    font-size: 19px;
    font-weight: 700;
  }
  .dial .caption {
    font-size: 14px;
    font-weight: 600;
  }
  .dial .value {
    fill: #8f1d14;
    font-size: 21px;
    font-weight: 700;
  }
  .needle {
    fill: #b3261a;
  }
  .top {
    top: 9px;
  }
  .bottom {
    bottom: 9px;
  }
  .left {
    left: 9px;
  }
  .right {
    right: 9px;
  }
  .screw {
    position: absolute;
    width: 14px;
    height: 14px;
    background: #8b8175;
    border-radius: 50%;
    box-shadow: 0 1px 1px #0007, inset 0 1px 0 #fff9;
  }
  .screw::after {
    content: '';
    position: absolute;
    top: 6px;
    left: 2px;
    width: 10px;
    height: 2px;
    background: #1a1612;
    transform: rotate(var(--slot));
  }
</style>
