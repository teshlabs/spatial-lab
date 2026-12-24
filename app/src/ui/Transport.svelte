<script lang="ts">
  // Back to the start, play or pause, and record: where a desk has them.
  import { app, player, toggle, record } from '../state.svelte.ts';

  let { compact = false }: { compact?: boolean } = $props();

  function back() {
    app.transport.frame = 0;
    player.seek(0);
  }
</script>

<div
  class={['transport', { compact }]}
  role="group"
  aria-label="Transport"
  data-testid="transport"
  data-frame={app.transport.frame}
  data-peak={app.transport.peakDb.toFixed(1)}
  data-ears={app.transport.ears.map((v) => v.toFixed(1)).join()}
  data-stalls={app.transport.stalls}
  data-late={app.transport.lateMisses}
>
  <button class="back" aria-label="Back to start" onclick={back}>
    <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M6 5h2.5v14H6zM19 5v14l-10-7z" /></svg>
  </button>
  <button class="play" aria-label={app.transport.playing ? 'Pause' : 'Play'} onclick={toggle}>
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d={app.transport.playing ? 'M6 5h4v14H6zM14 5h4v14h-4z' : 'M7 4.5l13 7.5-13 7.5z'} />
    </svg>
  </button>
  <button class="record" aria-label="Record" aria-pressed={app.recording} onclick={record}>
    <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="6.5" /></svg>
  </button>
</div>

<style>
  .transport {
    display: flex;
    gap: 4px;
  }
  button {
    width: 40px;
    min-width: 0;
    height: 40px;
    padding: 0;
  }
  svg {
    width: 22px;
    height: 22px;
    fill: currentColor;
    pointer-events: none;
  }
  .play {
    width: 48px;
    color: var(--amber);
  }
  .record {
    color: #ff5a4d;
  }
  .record[aria-pressed='true'] {
    background: #ff5a4d;
    border-color: #ff5a4d;
    color: #14100a;
  }
  .compact button {
    width: 40px;
    height: 44px;
    min-width: 0;
  }
  .compact {
    gap: 2px;
  }
</style>
