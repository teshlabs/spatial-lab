<script lang="ts">
  // Back to the start, play or pause, and record, in one pill.
  import { app, player, toggle, record } from '../state.svelte.ts';

  function back() {
    app.transport.frame = 0;
    player.seek(0);
  }
</script>

<div
  class="pill"
  role="group"
  aria-label="Transport"
  data-testid="transport"
  data-frame={app.transport.frame}
  data-peak={app.transport.peakDb.toFixed(1)}
  data-ears={app.transport.ears.map((v) => v.toFixed(1)).join()}
  data-stalls={app.transport.stalls}
  data-late={app.transport.lateMisses}
>
  <button aria-label="Back to start" onclick={back}>
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20"><path d="M4 4h2.5v12H4zM17 4v12L8 10z" /></svg>
  </button>
  <button aria-label={app.transport.playing ? 'Pause' : 'Play'} onclick={toggle}>
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20">
      <path d={app.transport.playing ? 'M5 4h3.5v12H5zM11.5 4H15v12h-3.5z' : 'M6 3l11 7-11 7z'} />
    </svg>
  </button>
  <button class="record" aria-label="Record" aria-pressed={app.recording} onclick={record}>
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20"><circle cx="10" cy="10" r="6" /></svg>
  </button>
</div>

<style>
  .pill {
    display: flex;
    flex: none;
    height: 44px;
    border: 1px solid var(--line);
    border-radius: 22px;
    background: #0f0c09;
    overflow: hidden;
  }
  button {
    display: grid;
    place-items: center;
    /* A narrow column sets it smaller. */
    width: var(--transport-cell, 44px);
    min-width: 0;
    height: 100%;
    min-height: 0;
    padding: 0;
    background: none;
    border: 0;
    border-radius: 0;
    box-shadow: none;
    fill: #f3e6d0;
  }
  button:active {
    background: #ffffff1a;
  }
  .record {
    fill: #c2503c;
  }
  .record[aria-pressed='true'] {
    background: #8b2f22;
    fill: #fff3dd;
  }
</style>
