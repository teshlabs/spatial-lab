<script lang="ts">
  // The mix as another setup would play it: which speakers, what each is given, how loud the
  // whole is, and what would be lost in stereo. Nothing here changes the song or a render.
  import { FOLDS, LOUDNESS, SPEAKER_LEVELS, type Layout } from '../audio/engine.ts';
  import { app, cutSpeakers, listenAs, loudnessAgain } from '../state.svelte.ts';
  import { SETUPS } from '../setups.ts';
  import { speakersOf, type Speaker } from '../speakers.ts';

  const FORMATS: [Layout, string][] = [['7.1.4', '7.1.4'], ['5.1.4', '5.1.4'], ['5.1', '5.1'], ['stereo', 'Stereo'], ['free', 'Headphones']];
  /** A sound that loses this much when folded to stereo is named. */
  const DROP = -2;

  const own = $derived(app.project!.layout);
  const layout = $derived(app.listenAs ?? own);
  const speakers = $derived(speakersOf(layout));
  const readings = $derived(app.transport.readings);

  const level = (db: number | undefined) => (db === undefined || db <= -70 ? '--' : db.toFixed(1));
  const fill = (db: number | undefined) => Math.max(0, Math.min(1, ((db ?? -200) + 60) / 60));
  const short = $derived(level(readings[LOUDNESS]));
  const integrated = $derived(level(readings[LOUDNESS + 1]));
  const range = $derived(readings.length ? readings[LOUDNESS + 2]!.toFixed(1) : '--');
  const share = $derived(readings[1] ?? -1);
  let peak = $state(-120);
  $effect(() => {
    peak = Math.max(peak, app.transport.truePeak);
  });

  const dropped = $derived(
    app.project!.sounds.flatMap((s, i) => {
      const db = readings[FOLDS + i] ?? 0;
      return db < DROP && !s.mute ? [{ name: s.name, db }] : [];
    }),
  );

  const bits = (of: (s: Speaker) => boolean) => speakers.reduce((mask, s, i) => (of(s) ? mask | (1 << i) : mask), 0);
  const height = (s: Speaker) => !!s.at && s.at.elevation > 0;
  const surround = (s: Speaker) => !!s.at && s.at.elevation === 0 && Math.abs(s.at.azimuth) > 60;
  const groups = $derived(
    [
      { name: 'Heights', mask: bits(height) },
      { name: 'Surrounds', mask: bits(surround) },
    ].filter((g) => g.mask),
  );

  function again() {
    peak = -120;
    loudnessAgain();
  }
</script>

<div class="monitor">
  <div class="formats" role="group" aria-label="Heard as">
    <button aria-pressed={app.listenAs === null} onclick={() => listenAs(null)}>As the song</button>
    {#each FORMATS as [id, name]}
      <button aria-pressed={app.listenAs === id} onclick={() => listenAs(id)}>{name}</button>
    {/each}
  </div>

  <section class="speakers" aria-label="Speakers">
    <div class="title">
      <h2>{layout === 'free' ? 'Headphones' : SETUPS[layout].name}</h2>
      {#each groups as group}
        <button aria-pressed={app.soloed === group.mask} onclick={() => cutSpeakers(app.muted, app.soloed === group.mask ? 0 : group.mask)}>
          {group.name} only
        </button>
      {/each}
      {#if app.muted || app.soloed}<button onclick={() => cutSpeakers(0, 0)}>All on</button>{/if}
    </div>
    {#if !speakers.length}
      <p>Headphones have no speakers: every sound is heard from its own place.</p>
    {:else}
      <ul>
        {#each speakers as speaker, i (speaker.name)}
          {const bit = $derived(1 << i)}
          <li class={{ off: app.soloed ? !(app.soloed & bit) : !!(app.muted & bit) }}>
            <b>{speaker.name}</b>
            <span class="meter" role="meter" aria-label="Level of {speaker.name}" aria-valuemin={-60} aria-valuemax={0} aria-valuenow={Math.round(Math.max(-60, readings[SPEAKER_LEVELS + i] ?? -60))}>
              <span style:width="{100 * fill(readings[SPEAKER_LEVELS + i])}%"></span>
            </span>
            <button aria-pressed={!!(app.soloed & bit)} aria-label="Solo {speaker.name}" onclick={() => cutSpeakers(app.muted, app.soloed ^ bit)}>S</button>
            <button aria-pressed={!!(app.muted & bit)} aria-label="Mute {speaker.name}" onclick={() => cutSpeakers(app.muted ^ bit, app.soloed)}>M</button>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <section class="loudness" aria-label="Loudness">
    <div class="title">
      <h2>Loudness</h2>
      <button onclick={again}>Start again</button>
    </div>
    <dl>
      <dt>Momentary</dt>
      <dd>{level(app.transport.lufs)} <small>LUFS</small></dd>
      <dt>Short term</dt>
      <dd data-testid="short-term">{short} <small>LUFS</small></dd>
      <dt>Integrated</dt>
      <dd data-testid="integrated">{integrated} <small>LUFS</small></dd>
      <dt>Range</dt>
      <dd data-testid="range">{range} <small>LU</small></dd>
      <dt>True peak</dt>
      <dd>{level(peak)} <small>dBTP</small></dd>
      <dt>Ears share</dt>
      <dd>{share < 0 ? '--' : `${Math.round(share * 100)}%`}</dd>
    </dl>
    {#if speakers.length > 2}
      <div class="fold" role="status">
        {#if dropped.length}
          <b>Quieter in stereo</b>
          {#each dropped as sound}<span>{sound.name}: {sound.db.toFixed(1)} dB</span>{/each}
        {:else}
          <span>Nothing loses more than {-DROP} dB when folded to stereo.</span>
        {/if}
      </div>
    {/if}
  </section>
</div>

<style>
  .monitor {
    display: grid;
    grid-template-columns: minmax(130px, 0.6fr) minmax(0, 2fr) minmax(0, 1.2fr);
    gap: 8px;
    min-height: 0;
    padding: 8px 10px;
  }
  .formats,
  section {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-height: 0;
    overflow-y: auto;
  }
  .formats button {
    flex: 1 0 40px;
  }
  .title {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  h2 {
    flex: 1;
    margin: 0;
    font-size: 20px;
  }
  ul {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
    gap: 4px 12px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: grid;
    grid-template-columns: 38px minmax(0, 1fr) 40px 40px;
    align-items: center;
    gap: 4px;
  }
  li.off b,
  li.off .meter {
    opacity: 0.4;
  }
  li button {
    min-height: 40px;
    padding: 0;
  }
  .meter {
    height: 8px;
    overflow: hidden;
    background: #0f0c09;
    border-radius: 4px;
  }
  .meter span {
    display: block;
    height: 100%;
    background: var(--amber);
  }
  dl {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 2px 8px;
    margin: 0;
    font-size: 16px;
  }
  dt {
    color: var(--muted);
  }
  dd {
    margin: 0;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  small {
    font-size: 14px;
    color: var(--muted);
  }
  .fold {
    display: flex;
    flex-direction: column;
    font-size: 14px;
  }
</style>
