<script lang="ts">
  // Gangan's face: the talking drum, its strings drawn in as hard as the sound is being turned.
  import type { Effect } from '../../effects.ts';
  import { app } from '../../state.svelte.ts';
  import Plate from '../Plate.svelte';
  import { meter, settle } from './face.svelte.ts';
  import FaceKnob from './FaceKnob.svelte';
  import Marks from './Marks.svelte';

  let { settings, index, still }: { settings: Effect; index: number; still: boolean } = $props();

  const [STRIKE, RING, SENSE, SPEED, CLIP, BLEND] = [0, 1, 2, 3, 4, 5];
  const BIG = [{ k: STRIKE, x: 140, y: 172 }, { k: RING, x: 776, y: 172 }];
  const SMALL = [{ k: SENSE, x: 250 }, { k: SPEED, x: 322 }, { k: CLIP, x: 593 }, { k: BLEND, x: 665 }];

  let squeeze = $state(0);
  meter(
    () => index,
    'gangan',
    (values, ms) => {
      const working = app.transport.playing && settings.on && !still;
      squeeze = working ? settle(squeeze, Math.min(1, Math.abs(values[0]!) / 12), ms) : 0;
    },
  );

  // Twelve strings from rim to rim, drawn in at the waist.
  const strings = $derived(
    Array.from({ length: 13 }, (_, i) => {
      const at = i / 12 - 0.5;
      const rim = 200 * at, waist = rim * (0.62 - 0.2 * squeeze);
      return `M${107.5 + rim * 0.95} 50 Q${107.5 + waist} 152 ${107.5 + rim} 258`;
    }).join(''),
  );
</script>

<div class="paint">
  <div class="stage">
    <svg class="border top" viewBox="0 0 915 26" preserveAspectRatio="none" aria-hidden="true">
      <pattern id="teeth" width="36" height="26" patternUnits="userSpaceOnUse">
        <rect width="36" height="26" fill="#eec27e" />
        <path d="M0 26 L18 0 L36 26 Z" fill="#7a2c14" />
      </pattern>
      <rect width="915" height="26" fill="url(#teeth)" />
    </svg>
    <svg class="border bottom" viewBox="0 0 915 24" preserveAspectRatio="none" aria-hidden="true">
      <rect width="915" height="24" fill="url(#teeth)" />
    </svg>

    <p class="badge" aria-hidden="true">Transient shaper</p>
    <div class="plate"><Plate model="TL-08" /></div>

    <svg class="drum" viewBox="0 0 215 290" aria-hidden="true">
      <ellipse cx="107" cy="272" rx="118" ry="14" fill="#4a1c0a" opacity="0.55" />
      <path d="M12 46 C36 110 {62 + 16 * squeeze} 130 {62 + 16 * squeeze} 152 C{62 + 16 * squeeze} 174 34 210 8 258 L207 258 C181 210 {153 - 16 * squeeze} 174 {153 - 16 * squeeze} 152 C{153 - 16 * squeeze} 130 179 110 203 46 Z" fill="#8a4a22" />
      <path d={strings} fill="none" stroke="#f6deb0" stroke-width="3" />
      <ellipse cx="107" cy="258" rx="101" ry="12" fill="none" stroke="#4a1c0a" stroke-width="9" />
      <ellipse cx="107" cy="46" rx="103" ry="21" fill="#f7e6c0" stroke="#4a1c0a" stroke-width="7" />
      <ellipse cx="107" cy="44" rx="74" ry="12" fill="#e2bf87" />
      <rect x={45 + 10 * squeeze} y="145" width={125 - 20 * squeeze} height="14" rx="7" fill="#4a1c0a" />
      <path d="M{52 + 10 * squeeze} 152 H{163 - 10 * squeeze}" stroke="#ffb000" stroke-width="3" stroke-dasharray="7 5" />
      <path d="M172 40 C190 12 226 4 268 6" fill="none" stroke="#3e180a" stroke-width="11" stroke-linecap="round" />
      <ellipse cx="172" cy="44" rx="8" ry="14" transform="rotate(30 172 44)" fill="#e9c88e" />
    </svg>

    <div class="big">
      {#each BIG as knob}
        <Marks x={knob.x} y={knob.y} from={65} to={72} words={87} names={['-15', '', '', '0', '', '', '+15']} />
        <FaceKnob {settings} {index} {still} {...knob} size={182} gap={-22} large />
      {/each}
    </div>
    {#each SMALL as knob}<FaceKnob {settings} {index} {still} {...knob} y={282} size={60} gap={-4} />{/each}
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
    color: #fff0d6;
    background: #b0582c url('../../assets/baked/clay.webp') center / cover;
  }
  .stage {
    position: relative;
    flex: none;
    width: 915px;
    height: 364px;
    --knob-image: url('../../assets/baked/knob-brown.webp');
    --knob-pointer: #ffb000;
    --knob-tick: #fff0d6;
    --knob-value: #fff0d6;
    --muted: #fff0d6;
    --mark: #fff0d6;
  }
  .big {
    --knob-image: url('../../assets/baked/knob-cream.webp');
    --knob-pointer: #4a1c0a;
  }
  .border {
    position: absolute;
    left: 0;
    width: 915px;
  }
  .top {
    top: 0;
    height: 26px;
  }
  .bottom {
    bottom: 0;
    height: 24px;
  }
  .badge {
    position: absolute;
    left: 40px;
    top: 30px;
    margin: 0;
    font-family: 'Yeseva One', serif;
    font-size: 36px;
    line-height: 44px;
  }
  .plate {
    position: absolute;
    left: 734px;
    top: 35px;
  }
  .plate :global(.plate) {
    background: #3e180a;
  }
  .drum {
    position: absolute;
    left: 350px;
    top: 40px;
    width: 215px;
    height: 290px;
    overflow: visible;
  }
</style>
