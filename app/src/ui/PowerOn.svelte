<script lang="ts" module>
  /** Set by the first touch, and kept for as long as the app is open. */
  let lit = $state(false);
</script>

{#if choosing}<SettingsDialog onclose={() => (choosing = false)} />{/if}

<script lang="ts">
  // The first screen: the songs kept on this phone, a new one and the demo. The first touch
  // lights the lens and, since browsers allow it only from a touch, starts the audio.
  import { bridge } from '../native/device.ts';
  import { app, createSong, open, openDemo, openFile, player, remove, seconds } from '../state.svelte.ts';
  import { songFrames, type Project } from '../project.ts';
  import FileButton from './FileButton.svelte';
  import Mark from './Mark.svelte';
  import { goSideways } from './screen.svelte.ts';
  import SettingsDialog from './SettingsDialog.svelte';
  import { update, useUpdate } from '../update.svelte.ts';

  let choosing = $state(false);
  let { oncheck }: { oncheck: () => void } = $props();

  let confirming = $state('');

  function power() {
    if (lit) return;
    lit = true;
    player.wake();
  }

  function enter(then: () => void) {
    void goSideways();
    then();
  }

  const DAY = 24 * 60 * 60 * 1000;

  function made(created: string): string {
    const then = new Date(created);
    const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(created).setHours(0, 0, 0, 0)) / DAY);
    if (days <= 0) return 'today';
    if (days === 1) return 'yesterday';
    if (days < 7) return then.toLocaleDateString('en-GB', { weekday: 'long' });
    return then.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  }

  /** Where a sound sits on the small map: front is up, three metres or more at the edge. */
  function dot({ azimuth, distance }: Project['sounds'][number]) {
    const r = (Math.min(distance, 3) / 3) * 20;
    const a = (azimuth * Math.PI) / 180;
    return { x: 29 - r * Math.sin(a), y: 23 - r * Math.cos(a) };
  }
</script>

<svelte:window onpointerdown={power} onkeydown={power} />

<div class={['power', { lit }]}>
  <div class="logo">
    <div class="mark"><Mark width={150} /></div>
    <p class="product">Spatial Lab</p>
    <p>3D mixing and mastering</p>
    <h1>Tesh Labs</h1>
  </div>

  <div class="songs">
    <div class="start">
      <FileButton label="Import stems" multiple primary testid="new-song" onfiles={createSong} />
      <button disabled={!!app.busy} onclick={() => enter(() => void openDemo())}>Play the demo</button>
      <FileButton label="Open session file" accept=".spatiallab" testid="open-file" onfiles={(files) => void openFile(files)} />
    </div>
    <div class="label">Your songs</div>
    <ul>
      {#each app.projects as project (project.id)}
        <li>
          <button class="song" onclick={() => enter(() => void open(project.id))}>
            <svg aria-hidden="true" width="58" height="46">
              <rect width="58" height="46" rx="5" fill="#08090a" />
              <circle cx="29" cy="23" r="17" fill="none" stroke="#4e545d" />
              <circle cx="29" cy="23" r="3" fill="#eceef0" />
              {#each project.sounds.slice(0, 16) as sound (sound.id)}
                <circle cx={dot(sound).x} cy={dot(sound).y} r="3.5" fill={sound.colour} />
              {/each}
            </svg>
            <span class="what">
              <b>{project.name}</b>
              <small
                >{project.sounds.length === 1 ? '1 sound' : `${project.sounds.length} sounds`}, {seconds(songFrames(project))},
                {made(project.created)}</small
              >
            </span>
          </button>
          {#if confirming === project.id}
            <button class="danger" onclick={() => remove(project.id)}>Delete</button>
            <button onclick={() => (confirming = '')}>Keep</button>
          {:else}
            <span class="hint" aria-hidden="true">Open</span>
            <button class="forget" aria-label="Delete {project.name}" onclick={() => (confirming = project.id)}>✕</button>
          {/if}
        </li>
      {:else}
        <li class="none">None yet. Import your stems to start a song, or hear the demo.</li>
      {/each}
    </ul>
    {#if app.busy}<p class="small" role="status">{app.busy}</p>{/if}
    {#if update.ready}
      <p class="update" role="status">
        {update.others ? 'Close the other copies of Spatial Lab first.' : 'A new version is ready.'}
        <button onclick={useUpdate}>Update now</button>
      </p>
    {/if}
    <p class="small">
      <button class="plain" onclick={() => (choosing = true)}>Settings</button>
      {#if !bridge()}
        <button class="plain" onclick={oncheck}>Engine check</button>
        <a href="android.html">Android app</a>
      {/if}
      <a href="filters/LICENSE.txt">Renderer licence</a>
      <a href="filters/PATENTS.txt">Patent licence</a>
      <a href="fonts/LICENSE.txt">Font licences</a>
    </p>
  </div>
</div>

<style>
  .power {
    display: grid;
    grid-template-columns: 320px minmax(0, 1fr);
    width: 100%;
    height: 100%;
    background: var(--bg);
  }
  .logo {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    background: radial-gradient(circle at 50% 42%, color-mix(in srgb, var(--amber) 22%, transparent), transparent 62%),
      linear-gradient(#191f26, #0e1115);
    border-right: 1px solid var(--line);
  }
  .mark {
    margin-bottom: 14px;
    filter: drop-shadow(0 8px 14px #000a);
    transition: filter 0.4s;
  }
  .lit .mark {
    filter: drop-shadow(0 0 18px color-mix(in srgb, var(--amber) 70%, transparent));
  }
  .logo p {
    margin: 2px 0 0;
    font-size: 15px;
    color: var(--muted);
  }
  .logo .product {
    font-size: 34px;
    font-weight: 700;
    line-height: 36px;
    color: var(--text);
  }
  .logo h1 {
    margin: 22px 0 0;
    font-size: 13px;
    font-weight: 600;
    color: var(--muted);
  }
  .songs {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
    min-height: 0;
    padding: 16px 22px 8px;
  }
  .label {
    font-size: 15px;
    color: var(--muted);
  }
  ul {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-height: 0;
    margin: 0;
    padding: 0 0 4px;
    overflow-y: auto;
    list-style: none;
  }
  li {
    position: relative;
    display: flex;
    flex: none;
    gap: 4px;
  }
  .update {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin: 0;
    font-size: 15px;
  }
  .none {
    font-size: 15px;
    color: var(--muted);
  }
  .song {
    flex: 1;
    min-width: 0;
    justify-content: flex-start;
    gap: 12px;
    height: 60px;
    padding: 0 84px 0 8px;
    text-align: left;
    background: linear-gradient(#20272f, #191f25);
    border-left: 3px solid var(--amber);
    border-radius: 3px;
  }
  .song svg {
    flex: none;
  }
  .what {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .what b {
    font-size: 19px;
    line-height: 21px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .what small {
    font-size: 14px;
    color: var(--muted);
  }
  /* Both lie over the right end of the card. */
  .hint {
    position: absolute;
    top: 21px;
    right: 48px;
    font-size: 15px;
    color: var(--amber);
    pointer-events: none;
  }
  .forget {
    position: absolute;
    top: 10px;
    right: 4px;
    color: var(--muted);
    background: none;
    border: 0;
    box-shadow: none;
    padding: 0;
  }
  .start {
    display: grid;
    grid-template-columns: 1.3fr 1fr 1fr;
    gap: 8px;
  }
  .start :global(.button),
  .start button {
    height: 56px;
    padding: 0 6px;
    font-size: 17px;
    font-weight: 700;
  }
  .small {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 12px;
    margin: 0;
    font-size: 13px;
  }
  .small button {
    color: var(--amber);
    font-size: 13px;
    font-weight: 500;
    text-decoration: underline;
  }
  .small a {
    padding: 12px 0;
  }
</style>
