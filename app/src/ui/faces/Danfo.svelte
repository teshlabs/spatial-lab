<script lang="ts">
  // Danfo's face, painted as the yellow Lagos bus. The meter shows what the engine is really
  // turning the sound down by.
  import type { Effect } from '../../effects.ts';
  import { app } from '../../state.svelte.ts';
  import Plate from '../Plate.svelte';
  import { control, meter, set, settle, value } from './face.svelte.ts';
  import FaceKnob from './FaceKnob.svelte';
  import Marks from './Marks.svelte';

  let { settings, index, still }: { settings: Effect; index: number; still: boolean } = $props();

  const [DRIVE, OUTPUT, ATTACK, RELEASE, RATIO, MIX, BASS, IRON] = [0, 1, 2, 3, 4, 5, 6, 7];
  const RATIOS = [3, 2, 1, 0, 4];
  const sound = $derived(app.project!.sounds[index]!);
  const ratio = $derived(value(settings, sound.id, RATIO));

  /** Where each knob sits on the face, by its centre, and how big it is. */
  const KNOBS = [
    { k: DRIVE, x: 112, y: 205, size: 185, gap: -24, large: true },
    { k: OUTPUT, x: 272, y: 205, size: 145, gap: -18, large: true },
    { k: ATTACK, x: 392, y: 150, size: 82, gap: -8 },
    { k: RELEASE, x: 392, y: 270, size: 82, gap: -8 },
    { k: MIX, x: 852, y: 118, size: 63, gap: -8 },
    { k: BASS, x: 852, y: 206, size: 63, gap: -8 },
    { k: IRON, x: 852, y: 294, size: 63, gap: -8 },
  ];

  let needle = $state(0);
  let reading = $state('0.0');
  let written = 0;
  meter(
    () => index,
    'danfo',
    (values, ms) => {
      const working = app.transport.playing && settings.on && !still;
      needle = working ? settle(needle, values[0]!, ms) : 0;
      // The figure changes ten times a second at most, to be readable.
      written += ms;
      if (written > 100 || !working) {
        written = 0;
        reading = needle.toFixed(1);
      }
    },
  );

  /** The dial reads 0 to 20 dB, from the lower right round to the lower left. */
  const swing = (db: number) => (10 - Math.max(0, Math.min(20.5, db))) * 13.4;
  const point = (r: number, degrees: number) =>
    [r * Math.sin((degrees * Math.PI) / 180), -r * Math.cos((degrees * Math.PI) / 180)] as const;
</script>

<div class="paint">
  <div class="stage">
    <div class="stripe" style:top="26px"></div>
    <div class="stripe" style:top="51px"></div>

    <p class="badge" aria-hidden="true">FET compressor</p>
    <div class="plate"><Plate model="TL-01" /></div>

    <Marks x={112} y={205} from={64} to={71} words={86} names={['0', '', '12', '', '24', '', '36']} />
    <Marks x={272} y={205} from={50} to={56} words={68} names={['-36', '', '-18', '', '0']} />
    {#each KNOBS as knob}
      <FaceKnob {settings} {index} {still} {...knob} />
    {/each}

    <div class="ratios" role="group" aria-label="Ratio">
      {#each RATIOS as choice}
        <button
          aria-pressed={ratio === choice}
          disabled={still}
          onclick={() => set(sound.id, index, 'danfo', RATIO, choice)}
        >
          {control('danfo', RATIO).choices![choice]!.label}
        </button>
      {/each}
      <span aria-hidden="true">Ratio</span>
    </div>

    <svg class="meter" viewBox="-118 -118 236 236" role="img" aria-label="Turned down by {reading} dB">
      <defs>
        <linearGradient id="danfo-bezel" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#7d8590" />
          <stop offset=".5" stop-color="#cccfd3" />
          <stop offset="1" stop-color="#a6acb3" />
        </linearGradient>
        <radialGradient id="danfo-face" cx=".5" cy=".4" r=".7">
          <stop offset="0" stop-color="#303439" />
          <stop offset=".8" stop-color="#51575f" />
          <stop offset="1" stop-color="#7d8590" />
        </radialGradient>
      </defs>
      <circle r="116" fill="url(#danfo-bezel)" />
      <circle r="106" fill="url(#danfo-face)" stroke="#ecedef" stroke-opacity=".6" stroke-width="2" />
      <g class="dial">
        {#each Array.from({ length: 21 }, (_, i) => i) as db}
          {const long = $derived(db % 5 === 0)}
          <path d="M0 {long ? -84 : -90}V-97" stroke-width={long ? 2.5 : 1} transform="rotate({swing(db)})" />
          {#if long}
            {const [tx, ty] = $derived(point(68, swing(db)))}
            <text class="number" x={tx} y={ty}>{db}</text>
          {/if}
        {/each}
        <text class="caption" y="45">dB reduction</text>
        <text class="value" y="68">{reading}</text>
      </g>
      <path class="needle" d="M-2.5 12L-.8 -92H.8L2.5 12Z" transform="rotate({swing(needle)})" />
      <circle r="11" fill="#d7d9dd" />
      <circle r="4" fill="#7d8590" />
    </svg>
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
    color: #dde0e2;
    background: var(--panel);
  }
  .stage {
    position: relative;
    flex: none;
    width: 915px;
    height: 364px;
    --knob-tick: #dde0e2;
    --knob-value: #dde0e2;
    --mark: #dde0e2;
  }
  /* The stripes run past the stage to the edges of a wider screen. */
  .stripe {
    position: absolute;
    left: -400px;
    right: -400px;
    height: 17px;
    background: #dcdee1;
  }
  .badge {
    position: absolute;
    top: 16px;
    left: 306px;
    width: 230px;
    height: 62px;
    box-sizing: border-box;
    margin: 0;
    font: 700 28px/58px 'Barlow Condensed', sans-serif;
    text-align: center;
    color: #b3261a;
    background: #f7be14;
    border: 2.5px solid #dcdee1;
    border-radius: 5px;
  }
  .plate {
    position: absolute;
    top: 34px;
    right: 19px;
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
    color: #303439;
    background: linear-gradient(#aeb3ba, #c9ccd1);
    border: 1px solid #dde0e2;
    border-radius: 6px;
    box-shadow: inset 0 1px 0 #8e959f, 0 2px 3px #0006;
  }
  .ratios button[aria-pressed='true'] {
    color: #1e2124;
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
    stroke: #dde0e2;
  }
  .dial text {
    fill: #dde0e2;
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
    fill: #eb7970;
    font-size: 21px;
    font-weight: 700;
  }
  .needle {
    fill: #b3261a;
  }
</style>
