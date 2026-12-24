<script lang="ts">
  // Palmwine's face: a cream front panel with its knobs, the two valves, and the curve the
  // passive network gives.
  import { PALMWINE, type Effect } from '../../effects.ts';
  import { app } from '../../state.svelte.ts';
  import Plate from '../Plate.svelte';
  import { responseOf } from './palmwine.ts';
  import { control, set, value } from './face.svelte.ts';
  import FaceKnob from './FaceKnob.svelte';

  let { settings, index, still }: { settings: Effect; index: number; still: boolean } = $props();

  const sound = $derived(app.project!.sounds[index]!);
  const read = (k: number) => value(settings, sound.id, k);

  const TOP = [PALMWINE.lowBoost, PALMWINE.lowCut, PALMWINE.lowPitch, PALMWINE.output].map((k, i) => ({ k, x: 82 + 116 * i, y: 122 }));
  const BOTTOM = [PALMWINE.highBoost, PALMWINE.width, PALMWINE.highPitch].map((k, i) => ({ k, x: 82 + 116 * i, y: 260 }));

  // Holding High cut, or pressing what it is set to, chooses the pitch it works from.
  const cuts = [0, 1, 2].map((value) => ({ value, label: control('palmwine', PALMWINE.cutAt).format(value) }));
  const cutAt = $derived(Math.round(read(PALMWINE.cutAt)));
  let choosing = $state(false);
  let held: ReturnType<typeof setTimeout> | null = null;
  let from = { x: 0, y: 0 };
  function hold(e: PointerEvent) {
    from = { x: e.clientX, y: e.clientY };
    held = setTimeout(() => (choosing = !still), 500);
  }
  function drift(e: PointerEvent) {
    if (held && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 6) release();
  }
  function release() {
    if (held) clearTimeout(held);
    held = null;
  }

  const HZ = Array.from({ length: 100 }, (_, i) => 30 * (16000 / 30) ** (i / 99));
  const path = $derived.by(() => {
    const at = responseOf(Array.from({ length: 10 }, (_, k) => read(k)), HZ);
    return at.map((db, i) => `${i ? 'L' : 'M'}${(8 + i * 2.14).toFixed(1)} ${(53 - Math.max(-16, Math.min(16, db)) * 3).toFixed(1)}`).join('');
  });
  const glow = $derived(0.3 + 0.07 * read(PALMWINE.valve));
</script>

<div class="paint">
  <div class="stage">
    {#each [[18, 22], [897, 22], [18, 334], [897, 334]] as [x, y], i}
      <span class="screw" style:left="{x! - 8}px" style:top="{y! - 8}px" style:rotate="{[-70, 60, 90, 40][i]}deg"></span>
    {/each}
    <p class="badge" aria-hidden="true">Palmwine</p>
    <div class="plate"><Plate model="TL-05" /></div>

    {#each TOP as knob}<FaceKnob {settings} {index} {still} {...knob} size={88} gap={-10} />{/each}
    {#each BOTTOM as knob}<FaceKnob {settings} {index} {still} {...knob} size={88} gap={-10} />{/each}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div onpointerdown={hold} onpointermove={drift} onpointerup={release} onpointercancel={release}>
      <FaceKnob {settings} {index} {still} k={PALMWINE.highCut} x={430} y={260} size={88} gap={-10} />
    </div>
    <button class="at" aria-label="High cut at {cuts[cutAt]!.label}" aria-expanded={choosing} disabled={still} onclick={() => (choosing = !choosing)}
      >at {cuts[cutAt]!.label}</button
    >
    {#if choosing}
      <div class="choose" role="group" aria-label="High cut pitch">
        {#each cuts as choice}
          <button
            aria-pressed={cutAt === choice.value}
            onclick={() => {
              set(sound.id, index, 'palmwine', PALMWINE.cutAt, choice.value);
              choosing = false;
            }}>{choice.label}</button
          >
        {/each}
      </div>
    {/if}

    <svg class="valves" viewBox="0 0 370 195" aria-hidden="true">
      <rect x="3" y="3" width="364" height="189" rx="94" fill="#150a05" stroke="#8b6b36" stroke-width="5" />
      {#each { length: 20 } as _, i}<path d="M{40 + 16 * i} 14 V181" stroke="#7a552c" stroke-width="1" opacity="0.35" />{/each}
      {#each [113, 255] as x}
        <ellipse cx={x} cy="100" rx="70" ry="80" fill="url(#heat)" opacity={glow} />
        <path d="M{x - 34} 178 V52 A34 38 0 0 1 {x + 34} 52 V178 Z" fill="#ffffff" fill-opacity="0.07" stroke="#d8cdbb" stroke-opacity="0.45" />
        <ellipse cx={x} cy="30" rx="15" ry="7" fill="#e8e0d2" opacity="0.5" />
        <path d="M{x - 24} 62 h48 M{x - 24} 156 h48" stroke="#d8cdbb" stroke-width="3" />
        <rect x={x - 17} y="66" width="34" height="86" rx="4" fill="#57493a" stroke="#a89880" />
        <path d="M{x - 6} 74 v70 M{x + 6} 74 v70" stroke="#ffc46a" stroke-width="3" opacity={0.4 + glow / 2} />
      {/each}
      <defs>
        <radialGradient id="heat">
          <stop offset="0" stop-color="#ffab47" />
          <stop offset="1" stop-color="#ffab47" stop-opacity="0" />
        </radialGradient>
      </defs>
    </svg>

    <svg class="curve" viewBox="0 0 228 106" role="img" aria-label="Frequency response">
      <path d="M8 53 H220" stroke="#6b5434" />
      <path d={path} fill="none" stroke="#ffd070" stroke-width="3" />
      <text x="12" y="97">30</text>
      <text x="216" y="97" text-anchor="end">16k</text>
    </svg>
    <FaceKnob {settings} {index} {still} k={PALMWINE.valve} x={822} y={272} size={72} gap={-6} />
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
    color: #3a1a0b;
    background: #e3d5b5 url('../../assets/baked/cream.webp') center / cover;
    border-block: 8px solid #5a2414;
  }
  .stage {
    position: relative;
    flex: none;
    width: 915px;
    height: 364px;
    --knob-image: url('../../assets/baked/knob-brown.webp');
    --knob-pointer: #ffe2a8;
    --knob-tick: #3a1a0b;
    --knob-value: #3a1a0b;
    --muted: #3a1a0b;
    --mark: #9a4a1c;
  }
  .screw {
    position: absolute;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: linear-gradient(transparent 43%, #3a2a10 43% 57%, transparent 57%), #b59a62;
    box-shadow: 0 1px 2px #0006;
  }
  .badge {
    position: absolute;
    left: 40px;
    top: 14px;
    margin: 0;
    font-family: 'Yeseva One', serif;
    font-size: 36px;
    line-height: 44px;
    color: #5a2414;
  }
  .plate {
    position: absolute;
    left: 246px;
    top: 24px;
  }
  .plate :global(.plate) {
    background: #3a1a0b;
  }
  .at {
    position: absolute;
    left: 466px;
    top: 284px;
    width: 56px;
    height: 28px;
    padding: 0;
    font-size: 13px;
    font-weight: 700;
    color: #3a1a0b;
    background: none;
    border: 1px solid #3a1a0b55;
    border-radius: 6px;
  }
  .choose {
    position: absolute;
    left: 470px;
    top: 160px;
    z-index: 2;
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 6px;
    background: #2a140a;
    border-radius: 8px;
  }
  .choose button {
    width: 72px;
    height: 36px;
    font-weight: 700;
    color: #f3e6c8;
    background: #46220f;
    border: 0;
    border-radius: 6px;
  }
  .choose button[aria-pressed='true'] {
    color: #2a140a;
    background: #ffd070;
  }
  .valves {
    position: absolute;
    left: 505px;
    top: 14px;
    width: 370px;
    height: 195px;
  }
  .curve {
    position: absolute;
    left: 528px;
    top: 226px;
    width: 228px;
    height: 106px;
    background: #1f0f06;
    border-radius: 10px;
  }
  .curve text {
    fill: #e8d6ae;
    font-size: 12px;
    font-weight: 600;
  }
</style>
