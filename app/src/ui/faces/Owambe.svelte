<script lang="ts">
  // Owambe's face: a knob for each band's width, the fan they make round the listener, and a lamp
  // for what a fold to mono would lose.
  import type { Effect } from '../../effects.ts';
  import { app } from '../../state.svelte.ts';
  import Plate from '../Plate.svelte';
  import { meter } from './face.svelte.ts';
  import FaceKnob from './FaceKnob.svelte';

  let { settings, index, still }: { settings: Effect; index: number; still: boolean } = $props();

  const [SUB, LOW, MID, HIGH, AIR, LIFT, CENTRE, BLUR] = [0, 1, 2, 3, 4, 5, 6, 7];
  const BANDS = [
    { k: SUB, colour: '#d69a00', knob: 'amber', x: 74, y: 156 },
    { k: LOW, colour: '#cc5a34', knob: 'vermilion', x: 180, y: 156 },
    { k: MID, colour: '#b8305a', knob: 'crimson', x: 74, y: 278 },
    { k: HIGH, colour: '#7a3480', knob: 'purple', x: 180, y: 278 },
    { k: AIR, colour: '#3a7a50', knob: 'green', x: 725, y: 82 },
  ];
  const OTHERS = [{ k: LIFT, x: 836, y: 82 }, { k: CENTRE, x: 725, y: 202 }, { k: BLUR, x: 836, y: 202 }];

  const knobs = import.meta.glob<string>('../../assets/baked/knob-{amber,vermilion,crimson,purple,green}.webp', {
    eager: true,
    query: '?url',
    import: 'default',
  });
  const image = (name: string) => `url('${knobs[`../../assets/baked/knob-${name}.webp`]}')`;

  // Where the listener sits in the fan, and how deep each band's ring is.
  const [X, Y, FIRST, DEEP] = [208, 284, 26, 36];

  const at = (r: number, degrees: number) => {
    const a = (degrees * Math.PI) / 180;
    return `${(X + r * Math.sin(a)).toFixed(1)} ${(Y - r * Math.cos(a)).toFixed(1)}`;
  };
  /** A piece of a ring `width` degrees wide, straight ahead at its middle. */
  function arc(band: number, width: number) {
    const half = Math.max(1.2, width / 2), near = FIRST + band * DEEP, far = near + DEEP - 2;
    const large = half > 90 ? 1 : 0;
    return `M${at(far, -half)}A${far} ${far} 0 ${large} 1 ${at(far, half)}L${at(near, half)}A${near} ${near} 0 ${large} 0 ${at(near, -half)}Z`;
  }
  /** Lines across a ring every 7.5 degrees, so that its width can be judged. */
  function marks(band: number, width: number) {
    const near = FIRST + band * DEEP, far = near + DEEP - 2;
    let d = '';
    for (let a = -90; a <= 90; a += 7.5) if (Math.abs(a) < width / 2 - 1) d += `M${at(near, a)}L${at(far, a)}`;
    return d;
  }

  let loss = $state<number | null>(null);
  let short = $state(false);
  meter(
    () => index,
    'owambe',
    (values) => {
      if (!app.transport.playing || !settings.on) return;
      loss = values[2] ? Math.max(0, values[0]!) : null;
      short = values[1]! > 0;
    },
  );

  const dry = $derived(app.project?.sounds[index]?.mode === 'dry');
  const rest = $derived(!settings.on || [SUB, LOW, MID, HIGH, AIR, LIFT].every((k) => !settings.p[k]));
  const lamp = $derived.by(() => {
    if (dry) return ['Dry: nothing spreads', 'place the sound to use Pitch spreader'];
    if (rest) return ['Folds to mono: safe', 'loses 0.0 dB'];
    if (loss === null) return ['Folds to mono', 'play to measure it'];
    return [`Folds to mono: ${loss < 1 ? 'safe' : 'thinner'}`, `loses ${loss.toFixed(1)} dB${short ? ', in part' : ''}`];
  });
</script>

<div class="paint">
  <div class="stage">
    <p class="badge" aria-hidden="true">Pitch spreader</p>
    <div class="plate"><Plate model="TL-14" /></div>

    <div class="fan">
      <svg viewBox="0 0 415 344" role="img" aria-label="How wide each band is spread">
        {#each BANDS as band, i}
          <path d={arc(i, settings.p[band.k] ?? 0)} fill={band.colour} />
          <path d={marks(i, settings.p[band.k] ?? 0)} stroke="#fff" stroke-opacity="0.28" />
        {/each}
        <path d="M{X - 12} {Y - 8}L{X} {Y - 26}L{X + 12} {Y - 8}Z" fill="#fff2d4" />
        <circle cx={X} cy={Y} r="17" fill="#fff2d4" />
      </svg>
      <p>Each colour is a band. Wide fan, wide sound.</p>
    </div>

    {#each BANDS as band}
      <div style:--knob-image={image(band.knob)}>
        <FaceKnob {settings} {index} {still} k={band.k} x={band.x} y={band.y} size={76} gap={-6} />
      </div>
    {/each}
    <div class="pale">
      {#each OTHERS as knob}<FaceKnob {settings} {index} {still} {...knob} size={76} gap={-6} />{/each}
    </div>

    <div class={['lamp', { over: !dry && !rest && loss !== null && loss >= 1 }]} role="status">
      <strong>{lamp[0]}</strong>
      <span>{lamp[1]}</span>
    </div>
  </div>
</div>

<style>
  .paint {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 0;
    overflow: hidden;
    color: #f4efe0;
    background: #0c4533 url('../../assets/baked/cloth.webp') center / cover;
  }
  .stage {
    position: relative;
    flex: none;
    width: 915px;
    height: 364px;
    --knob-pointer: #fff;
    --knob-tick: #f4efe0;
    --knob-value: #f4efe0;
    --muted: #f4efe0;
    --mark: #f4efe0;
  }
  .pale {
    --knob-image: url('../../assets/baked/knob-cream.webp');
    --knob-pointer: #20180a;
  }
  .badge {
    position: absolute;
    left: 28px;
    top: 12px;
    margin: 0;
    font-family: 'Yeseva One', serif;
    font-size: 36px;
    line-height: 44px;
    color: #ffd98a;
  }
  .plate {
    position: absolute;
    left: 28px;
    top: 66px;
  }
  .plate :global(.plate) {
    background: #06241a;
  }
  .fan {
    position: absolute;
    left: 249px;
    top: 8px;
    width: 415px;
    height: 344px;
    border-radius: 14px;
    background: rgb(3 24 17 / 0.72);
  }
  .fan svg {
    display: block;
    width: 415px;
    height: 344px;
  }
  .fan p {
    position: absolute;
    bottom: 12px;
    width: 100%;
    margin: 0;
    text-align: center;
    font-size: 14px;
  }
  .lamp {
    position: absolute;
    left: 684px;
    top: 294px;
    width: 194px;
    height: 48px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    border-radius: 8px;
    background: #04180f;
  }
  .lamp strong {
    color: #ffd98a;
    font-size: 15px;
  }
  .lamp.over strong {
    color: #ff9a6a;
  }
  .lamp span {
    font-size: 13px;
  }
</style>
