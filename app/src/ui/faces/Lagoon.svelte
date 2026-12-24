<script lang="ts">
  // Lagoon's face: hammered green paint and a lamp that glows with what the cell is taking off.
  // The memory bar and the time under it are the cell's own.
  import type { Effect } from '../../effects.ts';
  import { app } from '../../state.svelte.ts';
  import Plate from '../Plate.svelte';
  import { control, meter, set, settle, value } from './face.svelte.ts';
  import FaceKnob from './FaceKnob.svelte';
  import Marks from './Marks.svelte';

  let { settings, index, still }: { settings: Effect; index: number; still: boolean } = $props();

  const [SQUEEZE, GAIN, MODE, DETECTOR, MIX, VALVE] = [0, 1, 2, 3, 4, 5];
  const sound = $derived(app.project!.sounds[index]!);

  const KNOBS = [
    { k: SQUEEZE, x: 168, y: 178, size: 242, gap: -28, large: true },
    { k: GAIN, x: 747, y: 178, size: 242, gap: -28, large: true },
    { k: MIX, x: 296, y: 61, size: 58, gap: -6 },
    { k: VALVE, x: 618, y: 61, size: 58, gap: -6 },
  ];
  const SWITCHES = [
    { k: MODE, left: 44 },
    { k: DETECTOR, left: 721 },
  ];
  const marks = ['0', '', '20', '', '40', '', '60', '', '80', '', '100'];
  /** The memory bar is full when the cell has lately been turning the sound down this much. */
  const FULL = 12;

  let glow = $state(0);
  let memory = $state(0);
  let lets = $state('at rest');
  let reading = $state('0.0');
  let written = 0;
  meter(
    () => index,
    'lagoon',
    (values, ms) => {
      const working = app.transport.playing && settings.on && !still;
      const [reduction, lit, seconds] = working ? values : [0, 0, 0];
      glow = working ? settle(glow, reduction!, ms) : 0;
      memory = Math.min(1, lit! / FULL);
      written += ms;
      if (written > 100 || !working) {
        written = 0;
        reading = glow < 0.05 ? '0.0' : `-${glow.toFixed(1)}`;
        // Nine tenths of the slow part has gone after 2.3 of its time constants.
        lets = lit! > 0.1 ? `lets go in ${(2.3 * seconds!).toFixed(1)} s` : 'at rest';
      }
    },
  );
</script>

<div class="paint">
  <div class="stage">
    <div class="plate"><Plate model="TL-02" /></div>

    <Marks x={168} y={178} from={82} to={92} words={106} names={marks} />
    <Marks x={747} y={178} from={82} to={92} words={106} names={marks.map((n) => (n ? String((Number(n) * 40) / 100) : ''))} />
    {#each KNOBS as knob}
      <FaceKnob {settings} {index} {still} {...knob} />
    {/each}

    <svg class="lamp" viewBox="-104 -104 208 208" role="img" aria-label="Turned down by {reading.replace('-', '')} dB">
      <defs>
        <radialGradient id="lagoon-glow" cx=".5" cy=".5" r=".5">
          <stop offset="0" stop-color="#fffbe6" />
          <stop offset=".22" stop-color="#ffd37a" />
          <stop offset=".6" stop-color="#e5741f" />
          <stop offset="1" stop-color="#3a1304" />
        </radialGradient>
      </defs>
      <circle r="100" fill="#c3a664" stroke="#f0dfae" stroke-width="1.5" />
      <circle r="88" fill="#1c0d03" />
      <!-- Dim at rest, and brighter the more it takes off. -->
      <circle r="84" fill="url(#lagoon-glow)" opacity={0.45 + 0.55 * Math.min(1, glow / 10)} />
      {#each [14, 27, 40, 53, 66] as r}<circle {r} class="ripple" />{/each}
      <path d="M-65 -34A73 73 0 0 1 12 -72" class="shine" />
      <text class="figure" y="12">{reading}</text>
      <text class="unit" y="33">dB</text>
    </svg>

    <p class="title" aria-hidden="true">Optical compressor</p>
    <div class="memory">
      <div class="bar"><span style:width="{100 * memory}%"></span></div>
      <p><span>Cell memory</span> <span>{lets}</span></p>
    </div>

    {#each SWITCHES as each}
      {const info = $derived(control('lagoon', each.k))}
      <div class="switch" style:left="{each.left}px" role="group" aria-label={info.label}>
        {#each info.choices! as choice}
          <button
            aria-pressed={value(settings, sound.id, each.k) === choice.value}
            disabled={still}
            onclick={() => set(sound.id, index, 'lagoon', each.k, choice.value)}>{choice.label}</button
          >
        {/each}
      </div>
    {/each}
  </div>
  {#each ['top left', 'top right', 'bottom left', 'bottom right'] as corner, i}
    <span class={['screw', corner]} style:--slot="{[-50, 80, -10, 40][i]}deg"></span>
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
    color: #f6ecd2;
    background: #44705e url('../../assets/baked/lagoon.webp') center / cover;
  }
  .stage {
    position: relative;
    flex: none;
    width: 915px;
    height: 364px;
    background: radial-gradient(circle at 457px 150px, #ffb24a47, transparent 230px);
    --knob-image: url('../../assets/baked/knob-cream.webp');
    --knob-pointer: #2a1206;
    --knob-tick: #f6ecd2;
    --knob-value: #f6ecd2;
    --mark: #f6ecd2;
  }
  .plate {
    position: absolute;
    top: 12px;
    left: 40px;
  }
  .lamp {
    position: absolute;
    top: 46px;
    left: 353px;
    width: 208px;
    height: 208px;
    filter: drop-shadow(5px 7px 4px #0006);
  }
  .ripple {
    fill: none;
    stroke: #3a1304;
    stroke-opacity: 0.25;
    stroke-width: 1.5;
  }
  .shine {
    fill: none;
    stroke: #fff;
    stroke-opacity: 0.4;
    stroke-width: 7;
    stroke-linecap: round;
  }
  .lamp text {
    fill: #2a1206;
    font-weight: 700;
    text-anchor: middle;
  }
  .figure {
    font-size: 46px;
  }
  .unit {
    font-size: 16px;
  }
  .title {
    position: absolute;
    top: 254px;
    left: 357px;
    width: 200px;
    margin: 0;
    font: 36px/44px 'Yeseva One', serif;
    text-align: center;
  }
  .memory {
    position: absolute;
    top: 312px;
    left: 352px;
    width: 210px;
  }
  .bar {
    height: 12px;
    overflow: hidden;
    background: #14201b;
    border-radius: 6px;
  }
  .bar span {
    display: block;
    height: 100%;
    background: #ffb547;
    border-radius: 6px;
  }
  .memory p {
    display: flex;
    justify-content: space-between;
    margin: 6px 0 0;
    font-size: 14px;
    font-weight: 600;
  }
  .switch {
    position: absolute;
    top: 318px;
    display: flex;
    gap: 2px;
    padding: 2px;
    background: #10201a;
    border-radius: 7px;
  }
  .switch button {
    width: 72px;
    height: 40px;
    min-height: 40px;
    padding: 0;
    font-size: 17px;
    font-weight: 700;
    color: #f6ecd2;
    background: none;
    border: 0;
    border-radius: 5px;
    box-shadow: none;
  }
  .switch button[aria-pressed='true'] {
    color: #1d2a20;
    background: #e7d4a3;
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
    background: #b79c63;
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
    background: #2a1e0c;
    transform: rotate(var(--slot));
  }
</style>
