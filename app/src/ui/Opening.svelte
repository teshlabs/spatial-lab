<script lang="ts">
  // The first thing seen: the two ears come together while sounds circle in and settle round
  // them. Browsers give a page no sound before a touch, so there it is seen and not heard, and
  // the songs are not kept waiting for one.
  import { onMount } from 'svelte';
  import { bridge } from '../native/device.ts';
  import { choose, settings } from '../settings.svelte.ts';
  import { LENGTH, openingSound } from '../opening/sound.ts';

  let { ondone }: { ondone: () => void } = $props();

  // Seen in full, with its sound, the first time after installing; then short and silent.
  const again = settings.opened;
  const seconds = again ? 1.2 : LENGTH;

  let context: AudioContext | null = null;
  let ending: ReturnType<typeof setTimeout>;

  async function sounded() {
    try {
      context = new AudioContext();
      const source = new AudioBufferSourceNode(context, { buffer: await openingSound() });
      source.connect(context.destination);
      source.start();
    } catch {
      // Without sound it is still seen.
    }
  }

  function finish() {
    clearTimeout(ending);
    void context?.close();
    context = null;
    ondone();
  }

  onMount(() => {
    ending = setTimeout(finish, seconds * 1000);
    const native = bridge();
    // Never over another app's audio, or when the phone is silenced.
    if (!again && native && settings.opening !== 'silent' && !native.quiet?.()) void sounded();
    choose('opened', true);
    return () => clearTimeout(ending);
  });
</script>

<button class={['opening', 'playing', { again }]} aria-label="Skip the opening" onclick={finish}>
  <svg viewBox="0 0 400 240" width="400" height="240" aria-hidden="true">
    <g class="orbit">
      {#each [0, 72, 144, 216, 288] as angle, i}
        <circle class="dot" cx="200" cy="100" r="5" style:--from="{angle}deg" style:--late="{0.25 + i * 0.2}s" />
      {/each}
    </g>
    <circle class="ring left" cx="178" cy="100" r="44" />
    <circle class="ring right" cx="222" cy="100" r="44" />
    <path class="lens" d="M200 61.9A44 44 0 0 1 200 138.1A44 44 0 0 1 200 61.9Z" />
    <text class="name" x="200" y="212">Spatial Lab</text>
    <text class="maker" x="200" y="235">Tesh Labs</text>
  </svg>
</button>

<style>
  .opening {
    position: absolute;
    inset: 0;
    z-index: 20;
    flex-direction: column;
    width: 100%;
    height: 100%;
    background: var(--brand-ground);
    border: 0;
    border-radius: 0;
  }
  .ring {
    fill: none;
    stroke: var(--brand-line);
    stroke-width: 12;
  }
  .lens {
    fill: var(--amber);
    opacity: 0;
  }
  text {
    fill: var(--brand-line);
    text-anchor: middle;
  }
  .name {
    font-size: 34px;
    font-weight: 700;
    letter-spacing: 0.04em;
  }
  .maker {
    font-size: 16px;
    fill: var(--muted);
  }
  .dot {
    fill: var(--amber);
    opacity: 0;
  }
  /* The same movements, in the time the short opening has. */
  .again {
    --pace: 0.3;
  }
  .playing .left {
    animation: from-left calc(1.6s * var(--pace, 1)) cubic-bezier(0.2, 0.8, 0.2, 1) both;
  }
  .playing .right {
    animation: from-right calc(1.6s * var(--pace, 1)) cubic-bezier(0.2, 0.8, 0.2, 1) both;
  }
  .playing .lens {
    animation: light calc(0.9s * var(--pace, 1)) calc(1.45s * var(--pace, 1)) ease-out forwards;
  }
  .playing .dot {
    transform-origin: 200px 100px;
    animation: circle calc(2.4s * var(--pace, 1)) calc(var(--late) * var(--pace, 1)) cubic-bezier(0.25, 0.7, 0.3, 1) forwards;
  }
  .playing .name,
  .playing .maker {
    animation: appear calc(0.9s * var(--pace, 1)) calc(1.8s * var(--pace, 1)) both;
  }
  @keyframes from-left {
    from { transform: translateX(-150px); opacity: 0; }
  }
  @keyframes from-right {
    from { transform: translateX(150px); opacity: 0; }
  }
  @keyframes light {
    40% { opacity: 1; filter: drop-shadow(0 0 18px var(--amber)); }
    100% { opacity: 1; }
  }
  @keyframes circle {
    0% { transform: rotate(var(--from)) translateX(190px); opacity: 0; }
    25% { opacity: 1; }
    100% { transform: rotate(calc(var(--from) + 300deg)) translateX(76px); opacity: 0.85; }
  }
  @keyframes appear {
    from { opacity: 0; transform: translateY(8px); }
  }
</style>
