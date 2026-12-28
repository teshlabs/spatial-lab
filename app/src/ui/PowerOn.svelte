<script lang="ts" module>
  /** Set by the first touch, and kept for as long as the app is open. */
  let lit = $state(false);
</script>

{#if choosing}<SettingsDialog onclose={() => (choosing = false)} />{/if}
{#if learning}<Help onclose={() => (learning = false)} />{/if}

<script lang="ts">
  import { SOUND_FILES } from '../import/decode.ts';
  // The first screen: the songs kept on this phone, a new one and the demo. The first touch
  // lights the lens and, since browsers allow it only from a touch, starts the audio.
  import { bridge } from '../native/device.ts';
  import { app, backUpSong, copySong, createSong, open, openDemo, openFile, player, remove, renameSong, seconds } from '../state.svelte.ts';
  import { songFrames, type Project } from '../project.ts';
  import FileButton from './FileButton.svelte';
  import { goSideways } from './screen.svelte.ts';
  import Help from './Help.svelte';
  import SettingsDialog from './SettingsDialog.svelte';
  import { update, useUpdate } from '../update.svelte.ts';
  import Album from './Album.svelte';
  import UpdateStatus from './UpdateStatus.svelte';

  let choosing = $state(false);

  let learning = $state(false);
  let { oncheck, onphone }: { oncheck: () => void; onphone: () => void } = $props();

  let compiling = $state(false);
  let confirming = $state('');
  let menu = $state('');

  // What a new song is for sets how its speakers start; all of it can be changed inside.
  const PURPOSES = [
    { name: 'Headphones', layout: 'free' },
    { name: 'Atmos music', layout: '7.1.4' },
    { name: 'Film', layout: '5.1' },
    { name: 'VR and 360', layout: 'free' },
  ] as const;
  let purpose = $state<(typeof PURPOSES)[number]['name']>('Headphones');
  const layout = $derived(PURPOSES.find((p) => p.name === purpose)!.layout);

  /** Holding a song's card opens its menu, as its button does. */
  const hold = (id: string) => (e: Event) => (e.preventDefault(), (menu = id));

  // A page just opened, and not yet touched, takes a newer version by itself, so that a refresh
  // shows it. Once touched, something may be under way, and the button is left to be pressed.
  $effect(() => {
    if (update.ready && !lit && !bridge() && !app.busy && !update.others) useUpdate();
  });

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
  <div class="lamp"></div>
  {#each ['tl', 'tr', 'bl', 'br'] as corner}<i class="screw {corner}"></i>{/each}

  <div class="logo">
    <svg aria-hidden="true" width="330" height="250" viewBox="117 63 330 250">
      <defs>
        <linearGradient id="rim" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#fffdf6" /><stop offset=".45" stop-color="#b9b3a6" />
          <stop offset=".55" stop-color="#8b8577" /><stop offset="1" stop-color="#d8d2c4" />
        </linearGradient>
        <radialGradient id="lens" cx=".5" cy=".42" r=".7">
          <stop offset="0" stop-color="#fff0bd" /><stop offset=".35" stop-color="#ffc23a" /><stop offset="1" stop-color="#d97a00" />
        </radialGradient>
      </defs>
      <g fill="none">
        <g stroke="#000" stroke-opacity=".5" stroke-width="36">
          <circle cx="237" cy="194" r="100" /><circle cx="329" cy="194" r="100" />
        </g>
        <g stroke="url(#rim)" stroke-width="30">
          <circle cx="236" cy="188" r="100" /><circle cx="328" cy="188" r="100" />
        </g>
        <g stroke="#fff" stroke-opacity=".5">
          <circle cx="236" cy="188" r="114" /><circle cx="328" cy="188" r="114" />
        </g>
        <g stroke="#000" stroke-opacity=".5">
          <circle cx="236" cy="188" r="86" /><circle cx="328" cy="188" r="86" />
        </g>
      </g>
      <path d="M282 99A100 100 0 0 1 282 277A100 100 0 0 1 282 99Z" fill="#6b3b05" />
      <path class="glow" d="M282 99A100 100 0 0 1 282 277A100 100 0 0 1 282 99Z" fill="url(#lens)" />
      <path d="M262 128Q250 160 252 196" stroke="#fff" stroke-opacity=".75" stroke-width="6" stroke-linecap="round" fill="none" />
    </svg>
    <h1>Tesh Labs</h1>
    <p>Spatial Lab. Two ears, one image.</p>
  </div>

  <div class="songs">
    <div class="label">Songs on this phone</div>
    <ul>
      {#each app.projects as project (project.id)}
        <li>
          <button class="song" onclick={() => enter(() => void open(project.id))} oncontextmenu={hold(project.id)}>
            <svg aria-hidden="true" width="58" height="46">
              <rect width="58" height="46" rx="5" fill="#0c0906" />
              <circle cx="29" cy="23" r="17" fill="none" stroke="#6b5a40" />
              <circle cx="29" cy="23" r="3" fill="#fff3dd" />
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
            <button class="danger" onclick={() => ((menu = ''), remove(project.id))}>Delete</button>
            <button onclick={() => (confirming = '')}>Keep</button>
          {:else}
            <button aria-label="More for {project.name}" aria-expanded={menu === project.id} onclick={() => (menu = menu === project.id ? '' : project.id)}>⋯</button>
          {/if}
        </li>
        {#if menu === project.id}
          <li class="more" role="group" aria-label="Menu of {project.name}">
            <input
              aria-label="Name"
              value={project.name}
              onchange={(e) => {
                const name = e.currentTarget.value.trim();
                if (name && name !== project.name) void renameSong(project.id, name);
              }}
            />
            <button disabled={!!app.busy} onclick={() => ((menu = ''), void copySong(project.id))}>Copy</button>
            <button disabled={!!app.busy} onclick={() => ((menu = ''), void backUpSong(project.id))}>Back up</button>
            <button class="danger" aria-label="Delete {project.name}" onclick={() => (confirming = project.id)}>Delete</button>
          </li>
        {/if}
      {:else}
        <li class="none">None yet. Import your stems to start a song, or hear the demo.</li>
      {/each}
    </ul>
    {#if compiling}<Album onclose={() => (compiling = false)} />{/if}
    {#if app.busy}<p class="small" role="status">{app.busy}</p>{/if}
    <UpdateStatus />
    {#if app.free < 1e9}
      <p class="small" role="alert">
        Only {Math.floor(app.free / 1e6)} MB is free. Songs may fail to load or save. Delete songs you no longer need, or save them as
        session files and move them off the phone.
      </p>
    {/if}
    <div class="label">New song for</div>
    <div class="purposes" role="group" aria-label="New song for">
      {#each PURPOSES as each}
        <button aria-pressed={purpose === each.name} onclick={() => (purpose = each.name)}>{each.name}</button>
      {/each}
    </div>
    <div class="start">
      <FileButton
        label="Choose stems"
        multiple
        primary
        testid="new-song"
        accept="{SOUND_FILES},.dawproject,.aaf"
        onfiles={(files) => void createSong(files, layout)}
      />
      <button disabled={!!app.busy} onclick={() => enter(() => void openDemo())}>Play the demo</button>
      <FileButton label="Open session file" accept=".spatiallab" testid="open-file" onfiles={(files) => void openFile(files)} />
      {#if app.projects.length > 1}<button onclick={() => (compiling = true)}>Album</button>{/if}
    </div>
    {#if app.free >= 1e9 && app.free < Infinity}<p class="small">{Math.floor(app.free / 1e9)} GB free</p>{/if}
    <p class="small">
      <button class="plain" onclick={() => (learning = true)}>How to use</button>
      <button class="plain" onclick={() => (choosing = true)}>Settings</button>
      {#if !bridge()}
        <button class="plain" onclick={oncheck}>Engine check</button>
        <a href="android.html">Android app</a>
      {:else}
        <button class="plain" onclick={onphone}>Phone check</button>
      {/if}
    </p>
  </div>
</div>

<style>
  .power {
    position: relative;
    display: flex;
    align-items: center;
    width: 100%;
    height: 100%;
    background: url('../assets/baked/brushed.webp') center / cover;
  }
  .screw {
    position: absolute;
    width: 14px;
    height: 14px;
    background: linear-gradient(115deg, transparent 43%, #1a1612 43% 57%, transparent 57%), #8b8175;
    border-radius: 50%;
    box-shadow: inset 0 1px 0 #fff9, 0 1px 1px 1px #0007;
  }
  .tl {
    top: 13px;
    left: 13px;
  }
  .tr {
    top: 13px;
    right: 13px;
    rotate: 100deg;
  }
  .bl {
    bottom: 13px;
    left: 13px;
    rotate: 50deg;
  }
  .br {
    bottom: 13px;
    right: 13px;
    rotate: -20deg;
  }
  .logo {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    /* Above the lamp's light. */
    z-index: 1;
  }
  .glow,
  .lamp {
    opacity: 0;
    transition: opacity 0.4s;
  }
  .lit .glow,
  .lit .lamp {
    opacity: 1;
  }
  .lamp {
    position: absolute;
    inset: 0;
    background: radial-gradient(ellipse 60% 60% at 33% 45%, #ff7a145c, #ff7a1400 100%);
    pointer-events: none;
  }
  .logo h1 {
    margin: 0;
    font: 600 31px Geist, sans-serif;
    line-height: 34px;
    color: var(--brand-line);
  }
  .logo p {
    margin: 4px 0 0;
    font-size: 19px;
    color: var(--muted);
  }
  .songs {
    z-index: 1;
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 340px;
    max-height: calc(100% - 16px);
    overflow-y: auto;
    margin-right: 45px;
  }
  .label {
    font-size: 15px;
    color: var(--muted);
  }
  ul {
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex: none;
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
    padding: 0 8px;
    text-align: left;
    background: linear-gradient(#2f2922, #211c17);
    border-radius: 9px;
    box-shadow: inset 0 1px 0 #5a5044, 0 2px 5px #000;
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
  .more {
    flex-wrap: wrap;
  }
  .more input {
    flex: 1 1 100%;
    height: 44px;
  }
  .more button {
    flex: 1;
  }
  .purposes {
    display: grid;
    grid-template-columns: repeat(4, auto);
    gap: 4px;
  }
  .purposes button {
    padding: 0 4px;
    font-size: 14px;
    white-space: nowrap;
  }
  .purposes button[aria-pressed='true'] {
    color: var(--amber);
    background: #2b2110;
    box-shadow: inset 0 0 0 1px var(--amber);
  }
  .start {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 9px;
  }
  .start :global(.button),
  .start button {
    height: 48px;
    font-size: 18px;
  }
  .small {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 12px;
    margin: 0;
    font-size: 14px;
  }
  .small button {
    color: #ffc46b;
    font-size: 14px;
    font-weight: 500;
    text-decoration: underline;
  }
  .small button {
    min-height: 44px;
  }
  .small a {
    padding: 15px 0;
  }
</style>
