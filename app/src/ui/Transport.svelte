<script lang="ts">
  import { app, length, player, seconds } from '../state.svelte.ts';

  function toggle() {
    if (app.transport.playing) {
      app.transport.playing = false;
      player.pause();
    } else {
      app.transport.playing = true;
      void player.play();
    }
  }

  const level = $derived(Math.max(0, Math.min(1, (app.transport.peakDb + 48) / 48)));
</script>

<div
  class="transport"
  data-testid="transport"
  data-frame={app.transport.frame}
  data-peak={app.transport.peakDb.toFixed(1)}
  data-stalls={app.transport.stalls}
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
