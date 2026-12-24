<script lang="ts">
  // Suya's face: three rows of meat on the grill, each glowing with its band's heat, and the curve
  // the sound is pushed through.
  import { SUYA, type Effect } from '../../effects.ts';
  import { app } from '../../state.svelte.ts';
  import Plate from '../Plate.svelte';
  import { control, set, value } from './face.svelte.ts';
  import FaceKnob from './FaceKnob.svelte';

  let { settings, index, still }: { settings: Effect; index: number; still: boolean } = $props();

  const sound = $derived(app.project!.sounds[index]!);
  const read = (k: number) => value(settings, sound.id, k);
  const curve = $derived(Math.round(read(SUYA.curve)));
  const names = control('suya', SUYA.curve).choices!;

  const HOT = [SUYA.high, SUYA.mid, SUYA.low].map((k, i) => ({ k, x: 72 + 106 * i, y: 278 }));
  const DARK = [SUYA.splitLow, SUYA.splitHigh, SUYA.pepper].map((k, i) => ({ k, x: 404 + 88 * i, y: 278 }));
  const LAST = [{ k: SUYA.blend, x: 698, y: 298 }, { k: SUYA.output, x: 836, y: 298 }];

  // The meat: pieces of slightly different sizes, the same every time.
  const ROWS = [{ name: 'High', k: SUYA.high, y: 44 }, { name: 'Mid', k: SUYA.mid, y: 115 }, { name: 'Low', k: SUYA.low, y: 187 }];
  const PIECES = ROWS.map((_, r) => Array.from({ length: 9 }, (_, i) => {
    const wobble = Math.sin(7.3 * i + 2.1 * r);
    return { x: 80 + 54 * i + 5 * Math.sin(3.7 * i + r), w: 37 + 3 * wobble, h: 36 + 5 * Math.cos(5.1 * i + r) };
  }));

  // What the middle band's curve does to a swing of the whole scale.
  const shape = (v: number) => [Math.tanh(v), v / Math.sqrt(1 + v * v), Math.sign(v) * (1 - Math.exp(-Math.abs(v))), Math.sin(v)][curve]!;
  const path = $derived.by(() => {
    const drive = 10 ** (read(SUYA.mid) / 20), bias = 0.8 * read(SUYA.pepper), rest = shape(bias);
    const ys = Array.from({ length: 121 }, (_, i) => shape(drive * (i / 60 - 1) + bias) - rest);
    const most = Math.max(...ys.map(Math.abs));
    return ys.map((y, i) => `${i ? 'L' : 'M'}${(i * 2).toFixed(1)} ${(60 - (54 * y) / most).toFixed(1)}`).join('');
  });
</script>

<div class="paint">
  <div class="stage">
    <svg class="grill" viewBox="0 0 596 220" role="img" aria-label="Heat: high {read(SUYA.high).toFixed(0)}, mid {read(SUYA.mid).toFixed(0)}, low {read(SUYA.low).toFixed(0)} dB">
      <defs>
        <radialGradient id="coal">
          <stop offset="0" stop-color="#ffb04a" />
          <stop offset="0.5" stop-color="#d9541a" stop-opacity="0.7" />
          <stop offset="1" stop-color="#d9541a" stop-opacity="0" />
        </radialGradient>
        <linearGradient id="meat" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#b0602c" />
          <stop offset="1" stop-color="#5a2a10" />
        </linearGradient>
      </defs>
      <rect width="596" height="220" fill="#0b0705" />
      {#each ROWS as row, r}
        <g opacity={0.12 + 0.88 * (read(row.k) / 36)}>
          {#each PIECES[r]! as piece}<ellipse cx={piece.x + piece.w / 2} cy={row.y + 22} rx="40" ry="22" fill="url(#coal)" />{/each}
        </g>
        <path d="M11 {row.y} H585" stroke="#d9c49c" stroke-width="3.5" />
        {#each PIECES[r]! as piece}
          <rect x={piece.x} y={row.y - piece.h / 2} width={piece.w} height={piece.h} rx="11" fill="url(#meat)" />
          <path d="M{piece.x + 8} {row.y - piece.h / 2 + 8} q{piece.w / 2 - 8} -6 {piece.w - 16} 0" fill="none" stroke="#e39a55" stroke-width="3" stroke-linecap="round" />
        {/each}
        <text x="11" y={row.y - 12}>{row.name}</text>
      {/each}
      {#each { length: 14 } as _, i}<path d="M{36 + 40 * i} 0 V220" stroke="#6a625a" stroke-width="3" opacity="0.5" />{/each}
    </svg>

    <p class="title">Multiband saturator</p>
    <div class="plate"><Plate model="TL-06" /></div>

    <svg class="curve" viewBox="0 0 240 124" role="img" aria-label="The {names[curve]!.label} curve">
      <path d="M120 0 V124 M0 60 H240" stroke="#4a433a" />
      <path d={path} fill="none" stroke="#ff9a3c" stroke-width="3" />
      <text x="8" y="116">in</text>
      <text x="232" y="116" text-anchor="end">out</text>
    </svg>

    <div class="curves" role="group" aria-label="Curve">
      {#each names as choice}
        <button aria-pressed={curve === choice.value} disabled={still} onclick={() => set(sound.id, index, 'suya', SUYA.curve, choice.value)}
          >{choice.label}</button
        >
      {/each}
    </div>

    <div class="hot">
      {#each HOT as knob}<FaceKnob {settings} {index} {still} {...knob} size={86} gap={-8} />{/each}
    </div>
    {#each DARK as knob}<FaceKnob {settings} {index} {still} {...knob} size={62} gap={-4} />{/each}
    {#each LAST as knob}<FaceKnob {settings} {index} {still} {...knob} size={62} gap={-4} />{/each}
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
    color: #f3eadb;
    background: #24201d url('../../assets/baked/charcoal.webp') center / cover;
  }
  .stage {
    position: relative;
    flex: none;
    width: 915px;
    height: 364px;
    --knob-image: url('../../assets/baked/knob.webp');
    --knob-pointer: #ffb000;
    --knob-tick: #e8dcc4;
    --knob-value: #f3eadb;
    --muted: #f3eadb;
    --mark: #ffb000;
  }
  .hot {
    --knob-image: url('../../assets/baked/knob-orange.webp');
    --knob-pointer: #fff3dd;
  }
  .grill {
    position: absolute;
    left: 25px;
    top: 14px;
    width: 596px;
    height: 220px;
    border: 1px solid #6a625a;
    border-radius: 10px;
  }
  .grill text {
    fill: #ffe9c4;
    font-size: 15px;
    font-weight: 700;
  }
  .title {
    position: absolute;
    left: 648px;
    top: 26px;
    margin: 0;
    max-width: 110px;
    font-size: 18px;
    font-weight: 700;
    line-height: 20px;
    color: #f3eadb;
  }
  .plate {
    position: absolute;
    left: 760px;
    top: 26px;
  }
  .curve {
    position: absolute;
    left: 650px;
    top: 80px;
    width: 240px;
    height: 124px;
    background: #0b0705;
    border-radius: 8px;
  }
  .curve text {
    fill: #cbbfa8;
    font-size: 13px;
  }
  .curves {
    position: absolute;
    left: 650px;
    top: 214px;
    width: 240px;
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 4px;
  }
  .curves button {
    height: 36px;
    padding: 0;
    font-weight: 700;
    color: #f3eadb;
    background: #26221e;
    border: 0;
    border-radius: 6px;
  }
  .curves button[aria-pressed='true'] {
    color: #1c1710;
    background: #ffb000;
  }
</style>
