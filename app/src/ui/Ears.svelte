<script lang="ts">
  // Which head hears like the listener's own, what their headphones need, and how the mix might
  // carry elsewhere.
  import { HEADS, type HeadName } from '../audio/filters.ts';
  import { PLACES as BOXES } from '../ears/places.ts';
  import { best, nameOf, PLACES, score, trials, type Trial } from '../ears/trials.ts';
  import { bandsOf, parseParametric, preampDb, responseAt, type Correction } from '../ears/filters.ts';
  import Monitor from './Monitor.svelte';
  import HeadTracking from './HeadTracking.svelte';
  import SpeakerOutput from './SpeakerOutput.svelte';
  import { tracking } from '../control/tracking.svelte.ts';
  import { app, chooseHead, hearIn, keepEars, playBurst, toggle } from '../state.svelte.ts';

  let tab = $state<'mix' | 'yours'>('mix');
  let turning = $state(false);
  let wiring = $state(false);

  const LETTERS: Record<HeadName, string> = { D1: 'A', H5: 'B', H6: 'C', H8: 'D' };

  let turns = $state<Trial[]>([]);
  let turn = $state(0);
  let said = $state('');
  let correcting = $state(false);
  let problem = $state('');

  const checking = $derived(turn < turns.length);
  const suggested = $derived(best(app.ears.answers));
  const trim = $derived(app.ears.correction);

  function start() {
    turns = trials();
    turn = 0;
    said = '';
    keepEars({ answers: [] });
    void playBurst(turns[0]!);
  }

  function answer(azimuth: number) {
    const asked = turns[turn]!;
    said = `You said ${nameOf(azimuth)}`;
    keepEars({ answers: [...app.ears.answers, { ...asked, said: azimuth }] });
    turn += 1;
    if (turn < turns.length) void playBurst(turns[turn]!);
  }

  const correct = (part: Partial<Correction>) => keepEars({ correction: { ...trim, ...part } });

  async function load(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    problem = '';
    try {
      correct({ file: parseParametric(await file.text(), file.name), on: true });
    } catch (error) {
      problem = `${file.name} was not loaded: ${(error as Error).message}`;
    }
  }

  // The correction's gain from 20 Hz to 20 kHz, as it is drawn.
  const curve = $derived.by(() => {
    const bands = bandsOf(trim);
    const pre = preampDb(trim, 48000);
    return Array.from({ length: 121 }, (_, i) => {
      const db = bands.length ? responseAt(bands, 20 * 1000 ** (i / 120), 48000) + pre : 0;
      return `${i},${20 - Math.max(-18, Math.min(18, db))}`;
    }).join(' ');
  });

  const ICONS: Record<string, string> = {
    car: 'M2 22v-8h4l5-9h14l6 9h7v8h-4a4 4 0 0 0-8 0H14a4 4 0 0 0-8 0z M10 22a3 3 0 1 0 .1 0z M30 22a3 3 0 1 0 .1 0z',
    phone: 'M13 2h14a3 3 0 0 1 3 3v26a3 3 0 0 1-3 3H13a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3z',
    box: 'M10 9h20a9 9 0 0 1 0 18H10a9 9 0 0 1 0-18z',
    club: 'M3 3h14v30H3z M23 3h14v30H23z',
    church: 'M19 1h2v3h3v2h-3v3h-2V6h-3V4h3z M8 18l12-9 12 9v16h-9v-9h-6v9H8z',
    living: 'M7 16V9h26v7h4v13h-3v3h-3v-3H9v3H6v-3H3V16z',
    danfo: 'M2 8h36v19h-3a4 4 0 0 0-8 0H13a4 4 0 0 0-8 0H2z M9 25a3 3 0 1 0 .1 0z M31 25a3 3 0 1 0 .1 0z',
    earbuds: 'M11 3a6 6 0 1 1-1 12v18H7V9a6 6 0 0 1 4-6z M29 3a6 6 0 1 0 1 12v18h3V9a6 6 0 0 0-4-6z',
  };
</script>

{#snippet face()}
  <path d="M22 2C11 2 4 10 4 21c0 7 3 11 7 15v10h19v-7h6c2 0 3-1 3-3v-6l5-2-5-9C38 9 32 2 22 2z" />
{/snippet}

<div class="ears">
  <header>
    <h1>Listen</h1>
    <div class="tabs" role="group" aria-label="Listen to">
      <button aria-pressed={tab === 'mix'} onclick={() => (tab = 'mix')}>Speakers</button>
      <button aria-pressed={tab === 'yours'} onclick={() => (tab = 'yours')}>Your ears</button>
    </div>
    <p>{tab === 'mix' ? 'Hear the mix on any setup, speaker by speaker' : 'Find the head that fits yours, then hear the mix somewhere else'}</p>
    <button aria-pressed={app.transport.playing} onclick={toggle}>{app.transport.playing ? 'Pause' : 'Play'}</button>
    {#if tab === 'mix'}
      <button onclick={() => (wiring = true)}>Loudspeakers</button>
    {/if}
    <button aria-pressed={tracking.on} onclick={() => (turning = true)}>Head tracking</button>
    {#if tab === 'yours'}
      <button class="primary" onclick={start}>{checking ? 'Start again' : 'Start check'}</button>
    {/if}
  </header>

  {#if tab === 'mix'}
    <Monitor />
  {:else}
  <div class="body">
    <section class="heads" aria-label="Heads">
      {#each HEADS as head}
        {const s = $derived(score(app.ears.answers, head))}
        <button aria-pressed={app.ears.head === head} aria-label="Head {LETTERS[head]}" disabled={checking} onclick={() => chooseHead(head)}>
          <svg viewBox="0 0 48 48" aria-hidden="true">{@render face()}<circle cx="21" cy="23" r="3.5" /></svg>
          <b>Head {LETTERS[head]}</b>
          <small>{checking ? 'being checked' : s.of ? `${s.right} of ${s.of} right` : 'not checked'}</small>
          {#if !checking && s.of}<small>{Math.round(s.off)}° off{s.flips ? `, ${s.flips} front-back` : ''}</small>{/if}
        </button>
      {/each}
      <div class="note" role="status">
        {#if checking}
          <b>Where was that sound?</b>
          <span>Sound {turn + 1} of {turns.length}. Tap the place on the ring.</span>
          <button onclick={() => playBurst(turns[turn]!)}>Play it again</button>
        {:else if suggested}
          <b>Head {LETTERS[suggested]} suits you best</b>
          {#if suggested === app.ears.head}<span>It is the one in use.</span>
          {:else}<button onclick={() => chooseHead(suggested)}>Use head {LETTERS[suggested]}</button>{/if}
        {:else}
          <b>Where was that sound?</b>
          <span>Eight sounds for each head, {HEADS.length * PLACES.length} taps. Wear headphones.</span>
        {/if}
      </div>
    </section>

    <section class="middle">
      <div class="ring" role="group" aria-label="Where it was">
        <svg class="nose" viewBox="0 0 48 48" aria-hidden="true">{@render face()}</svg>
        {#each PLACES as azimuth}
          <button
            aria-label={nameOf(azimuth)}
            disabled={!checking}
            style:left="{50 - 40 * Math.sin((azimuth * Math.PI) / 180)}%"
            style:top="{50 - 40 * Math.cos((azimuth * Math.PI) / 180)}%"
            onclick={() => answer(azimuth)}
          ></button>
        {/each}
      </div>
      <p class="said" role="status">{said || 'Front is at the top'}</p>
      <button class="correction" aria-label="Headphone correction" onclick={() => (correcting = true)}>
        <b>Headphone correction</b>
        <small>{!trim.on ? 'off' : (trim.file?.name ?? (bandsOf(trim).length ? 'trims' : 'none'))}</small>
        <svg viewBox="0 0 120 40" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="120" y1="20" y2="20" /><polyline points={curve} /></svg>
      </button>
    </section>

    <section class="places" aria-label="Hear it in">
      <div class="title"><h2>Hear it in</h2><small>Imitations, at matched loudness, never exported</small></div>
      {#each BOXES as box (box.id)}
        <button aria-pressed={app.place === box.id} onclick={() => hearIn(app.place === box.id ? null : box.id)}>
          <svg viewBox="0 0 40 36" aria-hidden="true"><path d={ICONS[box.id]} /></svg>
          <span><b>{box.name}</b><small>{box.detail}</small></span>
        </button>
      {/each}
    </section>
  </div>
  {/if}
</div>

{#if wiring}
  <SpeakerOutput onclose={() => (wiring = false)} />
{/if}

{#if turning}
  <HeadTracking onclose={() => (turning = false)} />
{/if}

{#if correcting}
  <dialog {@attach (d: HTMLDialogElement) => d.showModal()} onclose={() => (correcting = false)} aria-label="Headphone correction">
    <h2>Headphone correction</h2>
    <p>For playing only. Exports are not corrected.</p>
    {#each [['bass', 'Bass'], ['middle', 'Middle'], ['treble', 'Treble']] as const as [key, label]}
      <label>
        {label}
        <input type="range" min="-12" max="12" step="0.5" aria-label={label} value={trim[key]} oninput={(e) => correct({ [key]: Number(e.currentTarget.value), on: true })} />
        <output>{trim[key] > 0 ? '+' : ''}{trim[key]} dB</output>
      </label>
    {/each}
    <label>
      Parametric EQ file, as AutoEq writes it
      <input type="file" accept=".txt,text/plain" aria-label="Parametric EQ file" onchange={(e) => load(e.currentTarget)} />
    </label>
    {#if trim.file}<p>{trim.file.name}: {trim.file.bands.length} filters <button onclick={() => correct({ file: null })}>Remove</button></p>{/if}
    {#if problem}<p role="alert">{problem}</p>{/if}
    <div class="row">
      <button aria-pressed={trim.on} onclick={() => correct({ on: !trim.on })}>Correction {trim.on ? 'on' : 'off'}</button>
      <button class="primary" onclick={() => (correcting = false)}>Done</button>
    </div>
  </dialog>
{/if}

<style>
  .ears {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    height: 100%;
    background: #221d18;
  }
  header {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 4px 12px;
    background: linear-gradient(#3a332a, #241f19);
    box-shadow: 0 3px 6px #0009;
  }
  .tabs {
    display: flex;
    gap: 2px;
  }
  h1 {
    margin: 0;
    font-size: 21px;
  }
  header p {
    flex: 1;
    min-width: 0;
    margin: 0;
    overflow: hidden;
    color: var(--muted);
    font-size: 14px;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .body {
    display: grid;
    grid-template-columns: 1fr 1.05fr 1.9fr;
    gap: 10px;
    min-height: 0;
    padding: 8px 10px;
    overflow-y: auto;
  }
  .heads {
    display: grid;
    grid-template-columns: 1fr 1fr;
    grid-template-rows: 1fr 1fr auto;
    gap: 6px;
  }
  .heads > button {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    min-height: 0;
    padding: 2px;
    line-height: 16px;
  }
  .heads > button svg {
    width: 42px;
    height: 42px;
    fill: #a99b85;
  }
  .heads svg circle {
    fill: none;
    stroke: #221d18;
    stroke-width: 2.5;
  }
  .heads > button[aria-pressed='true'] {
    background: var(--amber);
    color: #1c140a;
  }
  .heads > button[aria-pressed='true'] svg {
    fill: #5a3300;
  }
  .heads small {
    font-size: 14px;
  }
  .note {
    display: flex;
    grid-column: span 2;
    flex-direction: column;
    gap: 3px;
    padding: 6px 10px;
    background: #15110d;
    border-radius: 8px;
    font-size: 14px;
  }
  .note b {
    font-size: 15px;
  }
  .middle {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    min-height: 0;
  }
  .ring {
    position: relative;
    height: min(196px, 58%);
    aspect-ratio: 1;
    background: #0d0a07;
    border: 3px solid #6b5a3e;
    border-radius: 50%;
  }
  .ring .nose {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 30%;
    translate: -50% -50%;
    fill: #e9e6e0;
  }
  .ring button {
    position: absolute;
    width: 17%;
    height: 17%;
    min-width: 30px;
    min-height: 30px;
    padding: 0;
    translate: -50% -50%;
    background: #6b5a3e;
    border-radius: 50%;
  }
  .ring button:not(:disabled) {
    background: var(--amber);
  }
  .said {
    margin: 0;
    color: #ffd28a;
    font-size: 15px;
  }
  .correction {
    display: grid;
    grid-template-columns: 1fr auto;
    align-content: center;
    width: 100%;
    flex: 1;
    min-height: 56px;
    padding: 4px 10px;
    text-align: left;
    background: #15110d;
  }
  .correction small {
    max-width: 90px;
    overflow: hidden;
    color: var(--muted);
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .correction svg {
    grid-column: span 2;
    width: 100%;
    height: 30px;
  }
  .correction line {
    stroke: #6b5a3e;
    vector-effect: non-scaling-stroke;
  }
  .correction polyline {
    fill: none;
    stroke: var(--amber);
    stroke-width: 2;
    vector-effect: non-scaling-stroke;
  }
  .places {
    display: grid;
    grid-template-columns: 1fr 1fr;
    grid-template-rows: auto repeat(4, minmax(44px, 1fr));
    gap: 6px;
    min-height: 0;
  }
  .title {
    display: flex;
    grid-column: span 2;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
  }
  h2 {
    margin: 0;
    font-size: 16px;
  }
  .title small {
    color: var(--muted);
    font-size: 14px;
  }
  .places button {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 0;
    padding: 2px 10px;
    text-align: left;
    line-height: 16px;
  }
  .places button svg {
    flex: none;
    width: 40px;
    height: 34px;
    fill: #f3ead9;
  }
  .places button span {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .places button small {
    font-size: 14px;
    color: var(--muted);
  }
  .places button[aria-pressed='true'] {
    background: var(--amber);
    color: #1c140a;
  }
  .places button[aria-pressed='true'] svg {
    fill: #1c140a;
  }
  .places button[aria-pressed='true'] small {
    color: #1c140a;
  }
  dialog {
    width: min(440px, 94vw);
    max-height: 92vh;
  }
  dialog label {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    margin-bottom: 6px;
  }
  dialog input[type='range'] {
    flex: 1;
  }
  .row {
    display: flex;
    justify-content: space-between;
  }
</style>
