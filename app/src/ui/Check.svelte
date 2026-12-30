<script lang="ts">
  import { backable } from '../back.ts';
  import { copy } from '../copy.ts';
  import { onDestroy } from 'svelte';
  import { runCheck, type Progress, type Result } from '../check/run.ts';
  import { BUDGET_MS } from '../check/stats.ts';
  import { COUNTS } from '../check/scene.ts';
  import { loadSettings, saveSettings } from '../settings.ts';

  let { onclose }: { onclose: () => void } = $props();

  const MINUTES = 10;
  const asked = Number(new URLSearchParams(location.search).get('checkSeconds'));
  let sounds = $state<number>(COUNTS[0]);
  // The stem counts are a shorter look; the full ten minutes is what settles the filters.
  const minutes = $derived(sounds === COUNTS[0] ? MINUTES : 2);
  const wanted = $derived(asked || minutes * 60);

  let settings = $state(loadSettings());
  let progress = $state<Progress | null>(null);
  let result = $state<Result | null>(null);
  let running = $state(false);
  let failure = $state('');
  let stop = () => {};
  const isolated = self.crossOriginIsolated;
  const canIsolate = !isolated && !!navigator.serviceWorker?.controller;

  async function start(short: boolean) {
    running = true;
    result = progress = null;
    failure = '';
    try {
      const run = await runCheck(short, sounds, wanted, (p) => (progress = p));
      stop = run.stop;
      const finished = await run.done;
      if (finished) {
        result = finished;
        // A failed full run turns on the short filters. A passed one turns them off.
        if (!short && finished.sounds === COUNTS[0]) setShort(finished.verdict === 'fail');
      }
    } catch (error) {
      failure = (error as Error).message;
    }
    running = false;
  }

  function setShort(on: boolean) {
    settings.shortFilters = on;
    saveSettings(copy(settings));
  }

  onDestroy(() => stop());

  const ms = (v: number) => `${v.toFixed(2)} ms (${Math.round((100 * v) / BUDGET_MS)}%)`;
  const shown = $derived(result ?? progress);
  const clockTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const report = $derived(
    result &&
      `Engine check ${result.verdict.toUpperCase()}, ${result.sounds} sounds, ${result.short ? 'short filters' : 'full room'}, ` +
        `${clockTime(result.seconds)}\naverage ${ms(result.averageMs)}, 99.9% ${result.precise ? ms(result.slowMs) : 'n/a'}, ` +
        `worst ${result.precise ? ms(result.worstMs) : 'n/a'}\nblocks over budget ${result.over} of ${result.blocks}, ` +
        `dropouts ${result.dropouts}, late tail pieces ${result.lateMisses < 0 ? 'no second thread' : result.lateMisses}\n` +
        result.device,
  );
</script>

<div class="check">
  <header>
    <button aria-label="Back" {@attach backable(onclose)} onclick={onclose}>‹</button>
    <h1>Engine check</h1>
  </header>

  <p class="muted">
    {sounds} moving {sounds === COUNTS[0] ? 'sounds' : 'stereo stems'} for {minutes} minutes. Each block of sound has {BUDGET_MS.toFixed(2)} ms to be made, and
    the check passes if the engine needs less than half of that and no sound is lost. Plug in your earphones, close
    other apps and leave this screen open. You will hear a faint hiss.
  </p>

  {#if !isolated}
    <p class="muted">
      The fine clock is off, so only the average time can be judged.
      {#if canIsolate}<button onclick={() => location.reload()}>Reload to turn it on</button>{/if}
    </p>
  {/if}

  <div class="row" role="group" aria-label="How many sounds">
    {#each COUNTS as count}
      <button aria-pressed={sounds === count} disabled={running} onclick={() => (sounds = count)}>{count}</button>
    {/each}
  </div>

  <div class="row">
    {#if running}
      <button onclick={() => stop()}>Stop</button>
    {:else}
      <button class="primary" onclick={() => start(false)}>Start check</button>
      <button onclick={() => start(true)}>Check short filters</button>
    {/if}
  </div>

  {#if failure}<p class="bad">{failure}</p>{/if}

  {#if result}
    <p class="verdict {result.verdict}" data-testid="verdict">{result.verdict === 'pass' ? 'Passed' : 'Failed'}</p>
  {:else if running}
    <p>Running {clockTime(progress?.seconds ?? 0)} of {clockTime(wanted)}</p>
  {/if}

  {#if shown}
    <dl data-testid="numbers">
      <dt>Average per block</dt>
      <dd>{ms(shown.averageMs)}</dd>
      <dt>999 of 1000 within</dt>
      <dd>{shown.precise ? ms(shown.slowMs) : 'needs the fine clock'}</dd>
      <dt>Worst block</dt>
      <dd>{shown.precise ? ms(shown.worstMs) : 'needs the fine clock'}</dd>
      <dt>Blocks over budget</dt>
      <dd>{shown.over} of {shown.blocks}</dd>
      <dt>Gaps in the sound</dt>
      <dd>{shown.dropouts}</dd>
      {#if shown.lateMisses >= 0}
        <dt>Room tail pieces that came late</dt>
        <dd>{shown.lateMisses}</dd>
      {/if}
    </dl>
  {/if}

  {#if report}
    <button onclick={() => navigator.clipboard.writeText(report)}>Copy result</button>
  {/if}

  <h2>While mixing, use</h2>
  <div class="row" role="group" aria-label="Filters">
    <button aria-pressed={!settings.shortFilters} onclick={() => setShort(false)}>Full room</button>
    <button aria-pressed={settings.shortFilters} onclick={() => setShort(true)}>Short filters</button>
  </div>
  <p class="muted">Short filters leave the room out to save power. Exports always use the full room.</p>
</div>

<style>
  .check {
    box-sizing: border-box;
    height: 100%;
    padding: 8px 24px 24px;
    overflow-y: auto;
  }
  header {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .check :global(p) {
    max-width: 70ch;
    user-select: text;
  }
  dl {
    max-width: 420px;
  }
  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 6px 16px;
    font-variant-numeric: tabular-nums;
  }
  dt {
    color: var(--muted);
  }
  dd {
    margin: 0;
    text-align: right;
  }
  .verdict {
    font-size: 28px;
    font-weight: 600;
    margin: 16px 0 0;
  }
  .pass {
    color: var(--good);
  }
  .fail {
    color: var(--bad);
  }
</style>
