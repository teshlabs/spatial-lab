<script lang="ts">
  import { backable } from '../back.ts';
  import { onDestroy } from 'svelte';
  import { LENGTHS, phoneCheck, savePhoneReport, summary, type PhoneReport } from '../check/phone.ts';

  let { onclose }: { onclose: () => void } = $props();

  // `?phoneCheck=quick` lets the automated test run it without the ten minutes of playback.
  const length: keyof typeof LENGTHS = new URLSearchParams(location.search).get('phoneCheck') === 'quick' ? 'quick' : 'full';
  const plan = LENGTHS[length];

  let running = $state(false);
  let step = $state('');
  let report = $state<PhoneReport | null>(null);
  let stopping = false;

  async function start() {
    running = true;
    stopping = false;
    report = null;
    report = await phoneCheck(length, (line) => (step = line), () => stopping);
    savePhoneReport(report);
    running = false;
  }

  onDestroy(() => (stopping = true));
</script>

<div class="phone">
  <header>
    <button aria-label="Back" disabled={running} {@attach backable(() => running || onclose())} onclick={onclose}>‹</button>
    <h1>Phone check</h1>
  </header>

  <p class="muted">
    Makes a test song of {plan.stems} stems, loads it, renders it every way and plays it for {plan.play >= 60 ? `${plan.play / 60} minutes` : `${plan.play} seconds`}.
    The report goes to Downloads. Your songs are not touched. Plug in your earphones, close other apps and leave the phone on this screen. You will hear test tones.
  </p>

  {#if running}
    <p role="status" data-testid="phone-step">{step}</p>
    <button onclick={() => (stopping = true)}>Stop</button>
  {:else}
    <button class="primary" onclick={start}>Start phone check</button>
  {/if}

  {#if report}
    <ul data-testid="phone-report">
      {#each summary(report) as line}<li>{line}</li>{/each}
    </ul>
  {/if}
</div>

<style>
  .phone {
    position: absolute;
    inset: 0;
    z-index: 8;
    box-sizing: border-box;
    padding: 8px 24px 96px;
    overflow-y: auto;
    background: var(--bg);
  }
  header {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  p,
  li {
    max-width: 70ch;
    user-select: text;
  }
</style>
