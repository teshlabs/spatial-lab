<script lang="ts">
  import { app, dearest, freezeSound, length, player, seconds } from '../state.svelte.ts';

  function toggle() {
    if (app.transport.playing) {
      app.transport.playing = false;
      player.pause();
    } else {
      app.transport.playing = true;
      void player.play();
    }
  }

  const costly = $derived(app.level >= 3 && app.project ? dearest(app.project).slice(0, 2) : []);

  async function freezeCostly() {
    for (const index of costly.slice()) await freezeSound(index);
  }

  const level = $derived(Math.max(0, Math.min(1, (app.transport.peakDb + 48) / 48)));
</script>

<div
  class="transport"
  data-testid="transport"
  data-frame={app.transport.frame}
  data-peak={app.transport.peakDb.toFixed(1)}
  data-stalls={app.transport.stalls}
  data-late={app.transport.lateMisses}
>
  <button aria-label={app.transport.playing ? 'Pause' : 'Play'} onclick={toggle}>
    {app.transport.playing ? '❚❚' : '▶'}
  </button>
  <div class="seek">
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
    <div class="meter" aria-hidden="true"><div style:width="{level * 100}%"></div></div>
  </div>
  <span class="time">{seconds(app.transport.frame)}</span>
  {#if app.level > 0}
    <p class="full" role="status">
      This device is struggling, so it is playing with shorter head filters{app.level > 1 ? ' and a shorter room tail' : ''}. Export is
      not affected.
      {#if costly.length}
        <button disabled={!!app.freezing} onclick={freezeCostly}>
          Freeze {costly.map((i) => app.project!.sounds[i]!.name).join(' and ')}
        </button>
      {/if}
    </p>
  {/if}
  <!-- One or two late pieces, such as at a start, pass unnoticed. -->
  {#if app.transport.lateMisses > 2}
    <p class="full" role="status">The end of the room's tail has been late {app.transport.lateMisses} times and was faded out.</p>
  {/if}
  {#if app.transport.overflow > 0}
    <p class="full" role="status">
      {app.transport.overflow === 1 ? '1 point is' : `${app.transport.overflow} points are`} past the voice pool and placed less
      sharply.
    </p>
  {/if}
</div>

<style>
  .transport {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    align-items: center;
    padding: 8px 12px;
    background: var(--panel);
    border-radius: 14px;
  }
  .seek {
    flex: 1;
    min-width: 0;
  }
  input {
    width: 100%;
  }
  .meter {
    height: 3px;
    background: var(--line);
    border-radius: 2px;
  }
  .meter div {
    height: 100%;
    background: var(--amber);
    border-radius: 2px;
  }
  .full {
    width: 100%;
    margin: 0;
    font-size: 0.8rem;
    color: var(--muted);
  }
  .time {
    font-variant-numeric: tabular-nums;
    color: var(--muted);
    min-width: 3ch;
  }
</style>
