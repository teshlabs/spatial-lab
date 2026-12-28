<script lang="ts">
  import { LEVELS } from '../audio/governor.ts';
  // What every screen of an open song shares: the navigation, the bar across the top with the
  // transport, and what is said when playback or the song needs attention.
  import { RATE } from '../audio/engine.ts';
  import { barAt } from '../session/view.ts';
  import { clearPart, app, close, dearest, edit, freezeSound, length, player, record, SCREENS, seconds, toggle, undo } from '../state.svelte.ts';
  import Console from './Console.svelte';
  import LastBusStop from './faces/LastBusStop.svelte';
  import Ears from './Ears.svelte';
  import Mark from './Mark.svelte';
  import Master from './Master.svelte';
  import Loudness from './Loudness.svelte';
  import Rack from './Rack.svelte';
  import RenderDialog from './RenderDialog.svelte';
  import ClipEditor from './ClipEditor.svelte';
  import Session from './Session.svelte';
  import Motion from './Motion.svelte';
  import Notebook from './Notebook.svelte';
  import SettingsDialog from './SettingsDialog.svelte';
  import Stage from './Stage.svelte';
  import Notice from './Notice.svelte';
  import { settings } from '../settings.svelte.ts';
  import TempoDialog from './TempoDialog.svelte';
  import Switch from './Switch.svelte';
  import Transport from './Transport.svelte';
  import { undoTap } from './undo-tap.ts';

  const names = { session: 'Session', stage: 'Stage', console: 'Console', rack: 'Rack', ears: 'Ears', notes: 'Notes' };

  let timing = $state(false);
  let rendering = $state(false);
  let choosing = $state(false);

  $effect(() => {
    if (!settings.awake || !app.transport.playing) return;
    const lock = navigator.wakeLock?.request('screen').catch(() => null);
    return () => void lock?.then((held) => held?.release());
  });

  const tempo = $derived(app.project?.tempo);
  const count = $derived(app.project?.sounds.length === 1 ? '1 object' : `${app.project?.sounds.length} objects`);

  // Stepping down is logged and said nothing of; only when there is nothing left to give up is
  // it a fault the person can act on.
  const beaten = $derived(app.level >= LEVELS.length - 1);
  const costly = $derived(beaten && app.project ? dearest(app.project).slice(0, 2) : []);

  // Notices lie over the screen, so each can be put away.
  let closedBeaten = $state(false);
  let closedLate = $state(false);
  let closedOverflow = $state(false);

  async function freezeCostly() {
    for (const index of costly.slice()) await freezeSound(index);
  }

  /** A clicked button gives up the focus, or space would press it again instead of playing. */
  function letGo(e: MouseEvent) {
    // A click made by the keyboard has no count, and keeps its place.
    if (e.detail) (e.target as HTMLElement).closest('button')?.blur();
  }

  const loop = () => edit((p) => (p.loop.on = !p.loop.on));

  /** The time, to a tenth of a second. */
  const clock = (frames: number) => `${seconds(frames)}.${Math.floor((frames % RATE) / (RATE / 10))}`;

  /** Space plays, R records, Z undoes, L loops and 1 to 6 change screen. */
  function keys(e: KeyboardEvent) {
    const at = e.target as HTMLElement;
    if (e.ctrlKey || e.metaKey || e.altKey || at.closest('input:not([type=range]), select, textarea, dialog, [role=dialog]')) return;
    const screen = SCREENS[Number(e.key) - 1];
    // A button reached with the keyboard keeps space, to be pressed.
    if (e.key === ' ' && !at.closest('button, a')) toggle();
    else if (e.key === 'r') record();
    else if (e.key === 'z') undo();
    else if (e.key === 'l') loop();
    else if (screen) app.screen = screen;
    else return;
    e.preventDefault();
  }
</script>

<svelte:window onkeydown={keys} onclick={letGo} />

{#if app.project}
  {const desk = $derived(['console', 'motion', 'master', 'ears', 'notes'].includes(app.screen) || (app.screen === 'rack' && app.bay && !app.face))}
  <div class={['shell', { desk, full: app.screen === 'stage' }]} {@attach undoTap(undo)}>
    <div class="wood">
      <button class="home" aria-label="Back to songs" disabled={!!app.busy} onclick={close}><Mark width={32} /></button>
      <nav aria-label="Screens">
        {#each SCREENS as screen}
          <button
            aria-current={app.screen === screen || (screen === 'console' && app.screen === 'master') || (screen === 'stage' && app.screen === 'motion')}
            onclick={() => {
              app.screen = screen;
              app.face = null;
              app.bay = false;
              app.space = null;
              app.giveWay = null;
              app.glue = null;
              app.limiter = false;
            }}
          >
            <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              {#if screen === 'session'}
                <path d="M3 6h11M8 12h13M3 18h8" />
              {:else if screen === 'stage'}
                <circle cx="12" cy="12" r="9" /><ellipse cx="12" cy="12" rx="9" ry="3.5" /><circle cx="17" cy="8" r="2" fill="currentColor" />
              {:else if screen === 'console'}
                <path d="M5 3v18M12 3v18M19 3v18" /><path d="M2 15h6M9 8h6M16 13h6" stroke-width="4" />
              {:else if screen === 'ears'}
                <path d="M4 14v-2a8 8 0 0 1 16 0v2" /><rect x="3" y="14" width="4" height="7" rx="1" /><rect x="17" y="14" width="4" height="7" rx="1" />
              {:else if screen === 'notes'}
                <path d="M5 3h14v18H5zM9 8h6M9 12h6M9 16h3" />
              {:else}
                <rect x="3" y="3" width="18" height="7" rx="1" /><rect x="3" y="14" width="18" height="7" rx="1" />
                <path d="M7 6.5h.1M7 17.5h.1M12 6.5h5M12 17.5h5" />
              {/if}
            </svg>
            {names[screen]}
          </button>
        {/each}
      </nav>
      <button class="gear" aria-label="Settings" onclick={() => (choosing = true)}>
        <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" />
        </svg>
      </button>
    </div>

    <!-- The Stage keeps the whole window for the space. The console, Motion, Master, Ears, the notebook and the patch bay have their own bars, and the whole height. -->
    {#if !desk && app.screen !== 'stage'}
      <header class="bar">
        <div class="title">
          <input
            aria-label="Song name"
            value={app.project.name}
            onchange={(e) => edit((p) => (p.name = e.currentTarget.value.trim() || p.name))}
          />
          <small>{count}{app.project.key ? `, ${app.project.key}` : ''}</small>
        </div>
        <div class="clock">
          <div class="seek">
            <span class="time">{clock(app.transport.frame)}</span>
            <i style:width="{92 * Math.min(1, app.transport.frame / Math.max(1, length()))}px"></i>
            <input
              type="range"
              aria-label="Position"
              min="0"
              max={length()}
              value={app.transport.frame}
              oninput={(e) => {
                app.transport.frame = Number(e.currentTarget.value);
                player.seek(app.transport.frame);
              }}
            />
          </div>
          <button class="tempo" aria-label="Tempo and key" onclick={() => (timing = true)}>
            {#if tempo?.bpm}
              <span>bar {barAt({ ...tempo, bpm: tempo.bpm }, app.transport.frame)}</span><span>{tempo.bpm} BPM</span>
            {:else}
              <span>of {seconds(length())}</span><span>Set tempo</span>
            {/if}
          </button>
        </div>
        <div class="centre"><Transport /></div>
        <button class="undo" aria-label="Undo" disabled={!app.undoable} onclick={undo}>Undo</button>
        {#if app.project.loop.on && app.project.loop.to}
          <button class="loop" aria-label="Clear loop part" aria-pressed="true" onclick={clearPart}>Part ✕</button>
        {:else}
          <button class="loop" aria-pressed={app.project.loop.on} onclick={loop}>Loop</button>
        {/if}
        {#if settings.loudness}<Loudness />{/if}
        <Switch />
        <button class="render" onclick={() => (rendering = true)}>Render</button>
      </header>
    {/if}

    <main>
      {#if app.screen === 'session' && app.editing}<ClipEditor />
      {:else if app.screen === 'session'}<Session />
      {:else if app.screen === 'stage'}<Stage />
      {:else if app.screen === 'console'}<Console />
      {:else if app.screen === 'motion'}<Motion />
      {:else if app.screen === 'rack'}<Rack />
      {:else if app.screen === 'ears'}<Ears />
      {:else if app.screen === 'notes'}<Notebook />
      {:else}<Master />{/if}
    </main>

    {#if app.limiter}<LastBusStop />{/if}
    {#if timing}<TempoDialog onclose={() => (timing = false)} />{/if}
    {#if choosing}<SettingsDialog onclose={() => (choosing = false)} />{/if}
    {#if rendering}<RenderDialog onclose={() => (rendering = false)} />{/if}

    <div class="warnings" role="status">
      {#if app.hint}<Notice>{app.hint}</Notice>{/if}
      {#if settings.notices && beaten && !closedBeaten}
        <Notice put={() => (closedBeaten = true)}>
          This device cannot keep up with the song. Export is not affected.
          {#if costly.length}
            <button disabled={!!app.freezing} onclick={freezeCostly}>
              Freeze {costly.map((i) => app.project!.sounds[i]!.name).join(' and ')}
            </button>
          {/if}
        </Notice>
      {/if}
      <!-- One or two late pieces, such as at a start, pass unnoticed. -->
      {#if settings.notices && app.transport.lateMisses > 2 && !closedLate}
        <Notice put={() => (closedLate = true)}>The end of the room's tail has been late {app.transport.lateMisses} times and was faded out.</Notice>
      {/if}
      {#if settings.notices && app.transport.overflow > 0 && !closedOverflow}
        <Notice put={() => (closedOverflow = true)}>
          {app.transport.overflow === 1 ? '1 point is' : `${app.transport.overflow} points are`} past the voice pool and placed less sharply.
        </Notice>
      {/if}
    </div>
  </div>
{/if}

<style>
  .shell {
    display: grid;
    grid-template-columns: 56px minmax(0, 1fr);
    grid-template-rows: 48px minmax(0, 1fr);
    width: 100%;
    height: 100%;
  }
  .render {
    flex: none;
    padding: 0 10px;
    font-weight: 600;
    color: #14100a;
    background: var(--amber);
    border-color: var(--amber);
  }
  .wood {
    grid-row: 1 / 3;
    z-index: 3;
    background: url('../assets/baked/wood.webp') 0 0 / 56px 100%;
    box-shadow: 2px 0 6px #000;
  }
  .home {
    display: flex;
    width: 46px;
    height: 40px;
    margin: 7px 5px 5px;
    padding: 0;
    background: linear-gradient(#1f1b17, var(--brand-ground));
    border: 0;
    border-radius: 7px;
    box-shadow: inset 0 1px 0 #6b5a48, 0 1px 3px #000;
  }
  nav {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 0 4px;
  }
  nav button {
    flex-direction: column;
    gap: 2px;
    height: 50px;
    padding: 0;
    color: #f3dfc4;
    font-size: 12px;
    background: none;
    border: 0;
    border-radius: 7px;
    box-shadow: none;
  }
  nav button[aria-current='true'] {
    color: #ffc46b;
    background: #120e0b;
    box-shadow: inset 0 2px 5px #000;
  }
  .bar {
    position: relative;
    z-index: 2;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 10px;
    background: linear-gradient(#3a332b, #26211b 55%, #1d1915);
    box-shadow: inset 0 1px 0 #5a5044, 0 2px 5px #000;
  }
  .title {
    position: relative;
    width: 118px;
  }
  .bar .title input {
    width: 100%;
    height: 42px;
    padding: 0 0 13px;
    font-size: 19px;
    background: none;
    border: 0;
    box-shadow: none;
    text-overflow: ellipsis;
  }
  /* Over the foot of the name's touch area, which it lets through. */
  .title small {
    position: absolute;
    left: 0;
    bottom: 2px;
    white-space: nowrap;
    font-size: 13px;
    line-height: 14px;
    color: var(--muted);
    pointer-events: none;
  }
  .clock {
    display: flex;
    box-sizing: border-box;
    width: 166px;
    height: 42px;
    color: #ffc46b;
    background: #0f0b07;
    border-radius: 6px;
    box-shadow: inset 0 2px 4px #000;
  }
  .seek {
    position: relative;
    display: flex;
    flex: 1;
    align-items: center;
    padding: 0 8px 4px;
  }
  .seek:focus-within {
    outline: 2px solid var(--amber);
  }
  .time {
    font-size: 23px;
    font-weight: 700;
  }
  .seek i {
    position: absolute;
    left: 8px;
    bottom: 5px;
    height: 3px;
    background: var(--amber);
    border-radius: 2px;
  }
  /* The whole of the time is the way to seek. */
  .seek input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    cursor: pointer;
  }
  .tempo {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    justify-content: center;
    width: 64px;
    height: 42px;
    min-height: 0;
    padding: 0 8px 0 0;
    font-size: 13px;
    line-height: 14px;
    color: #c9a05c;
    background: none;
    border: 0;
    box-shadow: none;
  }
  /* The transport stands in the middle of the bar. */
  .centre {
    position: absolute;
    top: 4px;
    left: calc(50% - 67px - 28px);
  }
  .undo {
    margin-left: auto;
    width: 52px;
    padding: 0;
  }
  .desk main {
    grid-row: 1 / 3;
  }
  main {
    min-width: 0;
    min-height: 0;
  }
  .warnings {
    position: absolute;
    right: 6px;
    bottom: 6px;
    width: 300px;
    z-index: 4;
    /* Only the notices themselves take a touch. */
    pointer-events: none;
  }
  .gear {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 48px;
    height: 40px;
    margin: 2px 4px;
    padding: 0;
    color: var(--muted);
    background: none;
    border: 0;
    box-shadow: none;
  }
  /* The Stage alone, edge to edge. */
  .full main {
    grid-area: 1 / 1 / -1 / -1;
  }
  .full .bar,
  .full .wood {
    display: none;
  }
  /* Room in the bar for Render beside what was there. */
  .bar {
    gap: 5px;
  }
  .title {
    width: 104px;
  }
  .clock {
    width: 150px;
  }
  .centre {
    left: calc(50% - 67px - 58px);
  }
  .undo,
  .loop {
    width: 46px;
    min-width: 0;
    padding: 0;
  }
  .bar :global(button[aria-label^='Loudness']) {
    width: 72px;
  }
  .bar :global(button[aria-label^='Loudness'] span) {
    gap: 3px;
    font-size: 11px;
  }
</style>
