<script lang="ts">
  import { backable, backBase } from '../back.ts';
  import { untrack } from 'svelte';
    // What every screen of an open song shares: the navigation, the bar across the top with the
  // transport, and what is said when playback or the song needs attention.
  import { RATE } from '../audio/engine.ts';
  import { barAt, spanAt } from '../session/view.ts';
  import { clearPart, app, close, dearest, edit, freezeSound, length, player, record, redo, SCREENS, seconds, toggle, undo } from '../state.svelte.ts';
  import Console from './Console.svelte';
  import HistoryList from './HistoryList.svelte';
  import Icon from './Icon.svelte';
  import LastBusStop from './faces/LastBusStop.svelte';
  import Ears from './Ears.svelte';
  import Help from './Help.svelte';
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

  // The rail's screens. Notes, with the songs, lessons and settings, is behind the mark.
  const RAIL = ['session', 'stage', 'console', 'rack', 'ears'] as const;
  const names = { session: 'Session', stage: 'Stage', console: 'Console', rack: 'Rack', ears: 'Listen' };
  let menu = $state(false);
  let learning = $state(false);

  function go(screen: (typeof SCREENS)[number]) {
    app.screen = screen;
    app.face = null;
    app.bay = false;
    app.space = null;
    app.giveWay = null;
    app.glue = null;
    app.limiter = false;
    menu = false;
  }

  // The screens come through, for Back to return by; a new song starts afresh.
  const trail: (typeof app.screen)[] = [];
  let here = app.screen;
  $effect(() => {
    const next = app.screen;
    if (next === here) return;
    if (trail.at(-1) === next) trail.pop();
    else trail.push(here);
    here = next;
  });
  function stepBack() {
    if (app.editing) return void (app.editing = null);
    const before = trail.at(-1);
    if (before) go(before as Parameters<typeof go>[0]);
    else void close();
  }

  /** The menu's choices put it away as they are made. */
  const pick = (what: () => unknown) => () => ((menu = false), what());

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

  // Said only when the sound has actually broken up, with what weighs most. Stepping down to
  // keep up is logged and said nothing of.
  let broke = $state(0);
  $effect(() => {
    if (app.transport.dropped > untrack(() => broke)) broke = app.transport.dropped;
  });
  const costly = $derived(broke && app.project ? dearest(app.project).slice(0, 2) : []);

  // Notices lie over the screen, so each can be put away.
  let closedBroke = $state(false);
  let closedLate = $state(false);
  let closedOverflow = $state(false);

  async function freezeCostly() {
    for (const index of costly.slice()) await freezeSound(index);
  }

  // After the sound has broken up, the heaviest effects are frozen once the song is stopped, when
  // the work disturbs nothing. Each sound is tried once.
  const tried = new Set<string>();
  $effect(() => {
    if (app.transport.playing || app.recording || app.freezing || !costly.length || tried.size >= 2 * broke) return;
    const index = costly[0]!;
    untrack(() => {
      const { id } = app.project!.sounds[index]!;
      if (tried.has(id)) return;
      tried.add(id);
      void freezeSound(index, true);
    });
  });

  /** A clicked button gives up the focus, or space would press it again instead of playing. */
  function letGo(e: MouseEvent) {
    // A click made by the keyboard has no count, and keeps its place.
    if (e.detail) (e.target as HTMLElement).closest('button')?.blur();
  }

  const loop = () => edit((p) => (p.loop.on = !p.loop.on));

  /** The time, to a tenth of a second. */
  const clock = (frames: number) => `${seconds(frames)}.${Math.floor((frames % RATE) / (RATE / 10))}`;

  let history = $state(false);
  let longPress = false;
  /** Holding Undo opens the list of steps. */
  function held(button: HTMLButtonElement) {
    let timer = 0;
    const down = () => {
      longPress = false;
      timer = window.setTimeout(() => ((longPress = true), (history = true)), 450);
    };
    const up = () => clearTimeout(timer);
    const menu = (e: Event) => (e.preventDefault(), (history = true));
    const listeners = { pointerdown: down, pointerup: up, pointerleave: up, pointercancel: up, contextmenu: menu };
    for (const [type, listener] of Object.entries(listeners)) button.addEventListener(type, listener);
    return () => {
      up();
      for (const [type, listener] of Object.entries(listeners)) button.removeEventListener(type, listener);
    };
  }

  /** Space plays, R records, Z undoes, Shift+Z redoes, L loops and 1 to 6 change screen. */
  function keys(e: KeyboardEvent) {
    const at = e.target as HTMLElement;
    if (e.ctrlKey || e.metaKey || e.altKey || at.closest('input:not([type=range]), select, textarea, dialog, [role=dialog]')) return;
    const screen = SCREENS[Number(e.key) - 1];
    if (e.key === 'Escape') menu = false;
    // A button reached with the keyboard keeps space, to be pressed.
    if (e.key === ' ' && !at.closest('button, a')) toggle();
    else if (e.key === 'r') record();
    else if (e.key === 'z') undo();
    else if (e.key === 'Z') redo();
    else if (e.key === 'l') loop();
    else if (screen) app.screen = screen;
    else return;
    e.preventDefault();
  }
</script>

<svelte:window onkeydown={keys} onclick={letGo} />

{#if app.project}
  {const desk = $derived(['console', 'motion', 'master', 'ears', 'notes'].includes(app.screen) || (app.screen === 'rack' && app.bay && !app.face))}
  {#if history}<HistoryList onclose={() => (history = false)} />{/if}
  <div class={['shell', { desk: desk || app.screen === 'stage' }]} {@attach undoTap(undo)} {@attach backBase(stepBack)}>
    <div class="wood">
      <button class="home" aria-label="Menu" aria-expanded={menu} onclick={() => (menu = !menu)}><Mark width={32} /></button>
      <nav aria-label="Screens">
        {#each RAIL as screen}
          <button
            aria-current={app.screen === screen || (screen === 'console' && app.screen === 'master') || (screen === 'stage' && app.screen === 'motion')}
            onclick={() => go(screen)}
          >
            <Icon name={screen === 'ears' ? 'listen' : screen} />
            {names[screen]}
          </button>
        {/each}
        <button class="render" onclick={() => (rendering = true)}>
          <Icon name="render" />
          Render
        </button>
      </nav>
    </div>

    {#if menu}
      <button class="shade" aria-label="Close menu" {@attach backable(() => (menu = false))} onclick={() => (menu = false)}></button>
      <div class="menu" role="group" aria-label="Menu">
        <button disabled={!!app.busy} onclick={pick(close)}><Icon name="songs" />Songs</button>
        <button aria-current={app.screen === 'notes'} onclick={() => go('notes')}><Icon name="notes" />Notes</button>
        <button onclick={pick(() => (learning = true))}><Icon name="learn" />Learn</button>
        <button onclick={pick(() => (choosing = true))}><Icon name="settings" />Settings</button>
      </div>
    {/if}
    {#if learning}<Help onclose={() => (learning = false)} />{/if}

    <!-- The Stage, console, Motion, Master, Ears, notebook and patch bay have their own bars, and the whole height. -->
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
              <span>bar {barAt({ ...tempo, bpm: tempo.bpm }, app.transport.frame)}</span><span>{spanAt({ ...tempo, bpm: tempo.bpm }, app.transport.frame).bpm} BPM</span>
            {:else}
              <span>of {seconds(length())}</span><span>Set tempo</span>
            {/if}
          </button>
        </div>
        <div class="centre"><Transport /></div>
        <button class="undo" aria-label="Undo" disabled={!app.undoable && !app.redoable} {@attach held} onclick={() => (longPress ? (longPress = false) : undo())}>Undo</button>
        <button class="undo redo" aria-label="Redo" disabled={!app.redoable} onclick={redo}>Redo</button>
        {#if app.project.loop.on && app.project.loop.to}
          <button class="loop" aria-label="Clear loop part" aria-pressed="true" onclick={clearPart}>Part ✕</button>
        {:else}
          <button class="loop" aria-pressed={app.project.loop.on} onclick={loop}>Loop</button>
        {/if}
        {#if settings.loudness}<div class="lufs"><Loudness /></div>{/if}
        <Switch />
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
      {#if settings.notices && broke && !closedBroke}
        <Notice put={() => (closedBroke = true)}>
          The sound broke up {broke === 1 ? 'once' : `${broke} times`}. Renders are not affected.
          {#if costly.length}
            Heaviest now: the effects on {costly.map((i) => app.project!.sounds[i]!.name).join(' and ')}.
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
    font-size: 14px;
    background: none;
    border: 0;
    border-radius: 7px;
    box-shadow: none;
  }
  nav .render {
    margin-top: 2px;
    font-weight: 700;
    color: #14100a;
    background: var(--amber);
  }
  .shade {
    position: absolute;
    inset: 0;
    z-index: 5;
    background: #0008;
    border: 0;
    border-radius: 0;
    box-shadow: none;
  }
  .menu {
    position: absolute;
    top: 6px;
    left: 60px;
    z-index: 6;
    display: flex;
    flex-direction: column;
    gap: 6px;
    width: 180px;
    padding: 8px;
    background: #221d17;
    border-radius: 10px;
    box-shadow: 0 6px 18px #000, inset 0 1px 0 #5a5044;
  }
  .menu button {
    display: flex;
    align-items: center;
    gap: 12px;
    height: 48px;
    padding: 0 14px;
    font-size: 16px;
  }
  .menu button[aria-current='true'] {
    color: var(--amber);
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
    height: 44px;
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
    font-size: 14px;
    line-height: 14px;
    color: var(--muted);
    pointer-events: none;
  }
  .clock {
    display: flex;
    box-sizing: border-box;
    width: 166px;
    height: 44px;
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
    font-size: 26px;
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
    height: 44px;
    min-height: 0;
    padding: 0 8px 0 0;
    font-size: 14px;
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
  .redo {
    margin-left: 0;
  }
  .bar :global(button[aria-label^='Loudness']) {
    width: 72px;
  }
  .bar :global(button[aria-label^='Loudness'] span) {
    gap: 3px;
    font-size: 14px;
  }
  /* A small phone, where controls keep their size and the bar has less room: the transport
     takes its place in the row, and the loudness reading gives way (the Master screen has it). */
  .bar {
    container-type: inline-size;
  }
  .lufs {
    display: contents;
  }
  @container (max-width: 830px) {
    .centre {
      position: static;
    }
    .undo {
      margin-left: 0;
    }
    .title {
      flex: 1;
      min-width: 0;
      width: auto;
    }
    .lufs {
      display: none;
    }
  }
</style>
