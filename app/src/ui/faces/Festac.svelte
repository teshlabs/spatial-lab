<script lang="ts">
  // Festac's face: two reels that turn while the song plays, the level going out on each track,
  // the knobs, and the switches for speed and tape.
  import type { Effect } from '../../effects.ts';
  import { app } from '../../state.svelte.ts';
  import { letGo } from '../../steer.svelte.ts';
  import Plate from '../Plate.svelte';
  import { control, meter, set, settle, value } from './face.svelte.ts';
  import FaceKnob from './FaceKnob.svelte';

  let { settings, index, still }: { settings: Effect; index: number; still: boolean } = $props();

  const [LEVEL, BIAS, BUMP, WOBBLE, HISS, OUTPUT, SPEED, TAPE] = [0, 1, 2, 3, 4, 5, 6, 7];
  const KNOBS = [LEVEL, BIAS, BUMP, WOBBLE, HISS, OUTPUT].map((k, i) => ({ k, x: 536 + 66 * i, y: 200 }));

  const id = $derived(app.project!.sounds[index]!.id);
  const at = (k: number) => Math.round(value(settings, id, k));
  const put = (k: number, v: number) => {
    set(id, index, 'festac', k, v);
    letGo(id, `fx.festac.${k}`);
  };
  const stereo = $derived(app.project!.sounds[index]!.channels === 2);

  let levels = $state([-30, -30]);
  let turned = $state(0);
  meter(
    () => index,
    'festac',
    (values, ms) => {
      const playing = app.transport.playing && settings.on;
      levels = levels.map((was, c) => settle(was, playing ? Math.max(-30, values[stereo ? c : 0]!) : -30, ms));
      // Half a turn a second at 15 ips.
      if (playing) turned = (turned + (ms * 0.18 * [0.5, 1, 2][at(SPEED)]!)) % 360;
    },
  );

  // The dial is marked at these levels in VU, this many degrees from straight up.
  const DIAL = [[-20, -49], [-10, -22], [-5, 0], [0, 22], [3, 49]] as const;
  function swing(vu: number) {
    if (vu <= -20) return Math.max(-56, -49 + (vu + 20) * 0.7);
    for (let i = 1; i < DIAL.length; i++) {
      const [from, a] = DIAL[i - 1]!, [to, b] = DIAL[i]!;
      if (vu <= to) return a + ((vu - from) / (to - from)) * (b - a);
    }
    return Math.min(56, 49 + (vu - 3) * 3);
  }
  const MARKS = DIAL.map(([vu, degrees]) => {
    const a = (degrees * Math.PI) / 180;
    const on = (r: number) => ({ x: 82 + r * Math.sin(a), y: 104 - r * Math.cos(a) });
    return { vu, from: on(70), to: on(80), under: on(58) };
  });
</script>

<div class="paint">
  <div class="stage">
    <svg class="deck" viewBox="0 0 500 364" aria-hidden="true">
      <path d="M92 228L197 268M435 228L332 268" stroke="#3a2216" stroke-width="5" fill="none" />
      {#each [{ x: 146, wound: 84 }, { x: 382, wound: 60 }] as reel}
        <circle cx={reel.x + 4} cy="152" r="96" fill="#000" fill-opacity="0.3" />
        <circle cx={reel.x} cy="146" r="96" fill="#e8e3d8" />
        <circle cx={reel.x} cy="146" r="88" fill="#7d776c" />
        <circle cx={reel.x} cy="146" r={reel.wound} fill="#3a2216" />
        {#each [1, 2, 3, 4, 5] as ring}
          <circle cx={reel.x} cy="146" r={reel.wound - 6 * ring} fill="none" stroke="#fff" stroke-opacity="0.07" />
        {/each}
        <g transform="rotate({turned.toFixed(1)} {reel.x} 146)">
          {#each [15, 135, 255] as spoke}
            <path d="M{reel.x} 146V56" transform="rotate({spoke} {reel.x} 146)" stroke="#e8e3d8" stroke-width="20" />
          {/each}
          <circle cx={reel.x} cy="146" r="32" fill="#e8e3d8" />
        </g>
        <circle cx={reel.x} cy="146" r="15" fill="#2a241c" />
        <circle cx={reel.x} cy="146" r="6" fill="#b3ab9d" />
      {/each}
      <rect x="196" y="248" width="135" height="42" rx="5" fill="#1c1813" />
      {#each [212, 250, 288] as x}<rect {x} y="256" width="28" height="26" rx="2" fill="#c9c2b4" />{/each}
    </svg>

    <p class="badge" aria-hidden="true">Festac<span>two-track tape</span></p>
    <div class="plate"><Plate model="TL-07" /></div>

    {#each ['Left', 'Right'] as side, c}
      <div class="meter" style:left="{508 + 196 * c}px" role="img" aria-label="{side} level, {levels[c]!.toFixed(0)} VU">
        <svg viewBox="0 0 164 80" aria-hidden="true">
          {#each MARKS as { vu, from, to, under }}
            <g class={{ hot: vu >= 0 }}>
              <path d="M{from.x} {from.y}L{to.x} {to.y}" />
              <text x={under.x} y={under.y + 4}>{Math.abs(vu)}</text>
            </g>
          {/each}
          <path class="needle" d="M82 104V24" transform="rotate({swing(levels[c]!).toFixed(1)} 82 104)" />
        </svg>
        <span>{side}</span>
      </div>
    {/each}

    {#each KNOBS as knob}<FaceKnob {settings} {index} {still} {...knob} size={66} gap={-6} />{/each}

    {#each [{ k: SPEED, x: 508, name: 'Speed' }, { k: TAPE, x: 716, name: 'Tape' }] as row}
      <div class="keys" style:left="{row.x}px" style:width="{row.k === SPEED ? 194 : 164}px" role="group" aria-label={row.name}>
        {#each control('festac', row.k).choices! as choice}
          <button aria-pressed={at(row.k) === choice.value} disabled={still} onclick={() => put(row.k, choice.value)}>
            {choice.label}
          </button>
        {/each}
      </div>
      <p class="under" aria-hidden="true" style:left="{row.x}px" style:width="{row.k === SPEED ? 194 : 164}px">{row.name}</p>
    {/each}

    {#each [[16, 16, -68], [897, 48, -28], [18, 351, -5], [897, 351, 50]] as [x, y, slot]}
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
    color: #241a10;
    background: #b3ab9d url('../../assets/baked/metal.webp') center / cover;
  }
  /* Three stripes across the head of the machine. */
  .paint::before {
    content: '';
    position: absolute;
    top: calc(50% - 182px);
    width: 100%;
    height: 28px;
    background: linear-gradient(#8c3b1c 50%, #d98a2b 50% 75%, #e9c46a 75%);
  }
  .stage {
    position: relative;
    flex: none;
    width: 915px;
    height: 364px;
    --knob-pointer: #ffb040;
    --knob-tick: #241a10;
    --knob-value: #241a10;
    --muted: #241a10;
    --mark: #241a10;
  }
  .deck {
    position: absolute;
    left: 0;
    top: 0;
    width: 500px;
    height: 364px;
  }
  .badge {
    position: absolute;
    left: 164px;
    top: 292px;
    width: 200px;
    margin: 0;
    text-align: center;
    font-family: 'Yeseva One', serif;
    font-size: 34px;
    line-height: 38px;
    color: #2a1d10;
  }
  .badge span {
    display: block;
    font-family: 'Barlow Condensed', sans-serif;
    font-size: 14px;
    font-weight: 600;
    line-height: 16px;
  }
  .plate {
    position: absolute;
    left: 40px;
    top: 322px;
  }
  .meter {
    position: absolute;
    top: 44px;
    width: 176px;
    height: 104px;
    border-radius: 6px;
    background: #1c1813;
  }
  .meter svg {
    position: absolute;
    left: 6px;
    top: 6px;
    width: 164px;
    height: 78px;
    background: #ffe4a8;
    border-radius: 2px;
    overflow: hidden;
  }
  .meter path {
    stroke: #1c1813;
    stroke-width: 2;
  }
  .meter text {
    fill: #1c1813;
    font-size: 13px;
    font-weight: 700;
    text-anchor: middle;
  }
  .meter .hot path {
    stroke: #b3261a;
  }
  .meter .hot text {
    fill: #b3261a;
  }
  .meter .needle {
    stroke-width: 1.8;
  }
  .meter span {
    position: absolute;
    bottom: 3px;
    width: 100%;
    text-align: center;
    font-size: 13px;
    font-weight: 600;
    color: #ffe4a8;
  }
  .keys {
    position: absolute;
    top: 290px;
    display: flex;
    gap: 3px;
  }
  .keys button {
    flex: 1;
    height: 40px;
    padding: 0;
    border: 0;
    border-radius: 5px;
    color: #f4e6c2;
    background: #221c15;
    font-size: 15px;
    font-weight: 700;
  }
  .keys button[aria-pressed='true'] {
    background: #8c3b1c;
  }
  .under {
    position: absolute;
    top: 334px;
    margin: 0;
    text-align: center;
    font-size: 14px;
    font-weight: 700;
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
