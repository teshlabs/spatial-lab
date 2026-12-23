<script lang="ts">
  // What every screen of an open song shares: the navigation, the bar across the top with the
  // transport, and what is said when playback or the song needs attention.
  import { app, close, dearest, edit, freezeSound, length, player, record, SCREENS, seconds, toggle, undo } from '../state.svelte.ts';
  import Console from './Console.svelte';
  import Mark from './Mark.svelte';
  import Master from './Master.svelte';
  import Rack from './Rack.svelte';
  import Snapshots from './Snapshots.svelte';
  import Stage from './Stage.svelte';
  import Switch from './Switch.svelte';
  import Transport from './Transport.svelte';
  import { undoTap } from './undo-tap.ts';

  const names = { stage: 'Stage', console: 'Console', rack: 'Rack' };

  const costly = $derived(app.level >= 3 && app.project ? dearest(app.project).slice(0, 2) : []);

  async function freezeCostly() {
    for (const index of costly.slice()) await freezeSound(index);
  }

  /** A clicked button gives up the focus, or space would press it again instead of playing. */
  function letGo(e: MouseEvent) {
    // A click made by the keyboard has no count, and keeps its place.
    if (e.detail) (e.target as HTMLElement).closest('button')?.blur();
  }

  /** Space plays, R records, Z undoes and 1 to 3 change screen. */
  function keys(e: KeyboardEvent) {
    const at = e.target as HTMLElement;
    if (e.ctrlKey || e.metaKey || e.altKey || at.closest('input:not([type=range]), select, textarea, dialog')) return;
    const screen = SCREENS[Number(e.key) - 1];
    // A button reached with the keyboard keeps space, to be pressed.
    if (e.key === ' ' && !at.closest('button, a')) toggle();
    else if (e.key === 'r') record();
    else if (e.key === 'z') undo();
    else if (screen) app.screen = screen;
    else return;
    e.preventDefault();
  }
</script>

<svelte:window onkeydown={keys} onclick={letGo} />

{#if app.project}
  <div class="shell" {@attach undoTap(undo)}>
    <div class="wood">
      <button class="home" aria-label="Back to songs" disabled={!!app.busy} onclick={close}><Mark width={32} /></button>
      <nav aria-label="Screens">
        {#each SCREENS as screen}
          <button
            aria-current={app.screen === screen || (screen === 'console' && app.screen === 'master')}
            onclick={() => (app.screen = screen)}
          >
            <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              {#if screen === 'stage'}
                <circle cx="12" cy="12" r="9" /><ellipse cx="12" cy="12" rx="9" ry="3.5" /><circle cx="17" cy="8" r="2" fill="currentColor" />
              {:else if screen === 'console'}
                <path d="M5 3v18M12 3v18M19 3v18" /><path d="M2 15h6M9 8h6M16 13h6" stroke-width="4" />
              {:else}
                <rect x="3" y="3" width="18" height="7" rx="1" /><rect x="3" y="14" width="18" height="7" rx="1" />
                <path d="M7 6.5h.1M7 17.5h.1M12 6.5h5M12 17.5h5" />
              {/if}
            </svg>
            {names[screen]}
          </button>
        {/each}
      </nav>
    </div>

    <header class="bar">
      <div class="title">
        <input
          aria-label="Song name"
          value={app.project.name}
          onchange={(e) => edit((p) => (p.name = e.currentTarget.value.trim() || p.name))}
        />
        <small>{app.project.sounds.length === 1 ? '1 sound' : `${app.project.sounds.length} sounds`}</small>
      </div>
      <div class="clock">
        <span class="time">{seconds(app.transport.frame)}</span>
        <span class="of">of {seconds(length())}</span>
        <i style:width="{140 * Math.min(1, app.transport.frame / Math.max(1, length()))}px"></i>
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
      <div class="centre"><Transport /></div>
      <button class="undo" aria-label="Undo" disabled={!app.undoable} onclick={undo}>Undo</button>
      <Snapshots />
      <Switch />
    </header>

    <main>
      {#if app.screen === 'stage'}<Stage />
      {:else if app.screen === 'console'}<Console />
      {:else if app.screen === 'rack'}<Rack />
      {:else}<Master />{/if}
    </main>

    <div class="warnings" role="status">
      {#if app.level > 0}
        <p>
          This device is struggling, so it is playing with shorter head filters{app.level > 1 ? ' and a shorter room tail' : ''}.
          Export is not affected.
          {#if costly.length}
            <button disabled={!!app.freezing} onclick={freezeCostly}>
              Freeze {costly.map((i) => app.project!.sounds[i]!.name).join(' and ')}
            </button>
          {/if}
        </p>
      {/if}
      <!-- One or two late pieces, such as at a start, pass unnoticed. -->
      {#if app.transport.lateMisses > 2}
        <p>The end of the room's tail has been late {app.transport.lateMisses} times and was faded out.</p>
      {/if}
      {#if app.transport.overflow > 0}
        <p>
          {app.transport.overflow === 1 ? '1 point is' : `${app.transport.overflow} points are`} past the voice pool and placed
          less sharply.
        </p>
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
    gap: 3px;
    padding: 0 4px;
  }
  nav button {
    flex-direction: column;
    gap: 2px;
    height: 55px;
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
    position: relative;
    display: flex;
    align-items: center;
    justify-content: space-between;
    box-sizing: border-box;
    width: 156px;
    height: 42px;
    padding: 0 8px 4px;
    color: #ffc46b;
    background: #0f0b07;
    border-radius: 6px;
    box-shadow: inset 0 2px 4px #000;
  }
  .clock:focus-within {
    outline: 2px solid var(--amber);
  }
  .time {
    font-size: 24px;
    font-weight: 700;
  }
  .of {
    font-size: 13px;
    color: #c9a05c;
  }
  .clock i {
    position: absolute;
    left: 8px;
    bottom: 5px;
    height: 3px;
    background: var(--amber);
    border-radius: 2px;
  }
  /* The whole clock is the way to seek. */
  .clock input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    cursor: pointer;
  }
  /* The transport hangs from the top at the middle of the screen. */
  .centre {
    position: absolute;
    top: 0;
    left: calc(50% - 89px - 28px);
  }
  .undo {
    margin-left: auto;
    width: 52px;
    padding: 0;
  }
  main {
    min-width: 0;
    min-height: 0;
  }
  .warnings {
    position: absolute;
    left: 64px;
    bottom: 6px;
    max-width: 520px;
    z-index: 4;
  }
  .warnings p {
    margin: 4px 0 0;
    padding: 6px 10px;
    font-size: 14px;
    background: var(--raised);
    border: 1px solid var(--line);
    border-radius: 8px;
  }
</style>
