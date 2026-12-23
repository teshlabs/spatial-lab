<script lang="ts">
  // The mark as the transport: the left ring goes back to the start, the lens plays and the
  // right ring records. Each ring fills with its ear's level.
  import { app, player, toggle, record } from '../state.svelte.ts';

  const RING = 2 * Math.PI * 22;
  /** The quietest level a ring shows. */
  const FLOOR_DB = -48;

  const fill = (db: number) => Math.max(0, Math.min(1, (db - FLOOR_DB) / -FLOOR_DB)) * RING;
  const left = $derived(app.transport.playing ? fill(app.transport.ears[0]) : 0);
  const right = $derived(app.transport.playing ? fill(app.transport.ears[1]) : 0);

  function back() {
    app.transport.frame = 0;
    player.seek(0);
  }
</script>

<div
  class="notch"
  role="group"
  aria-label="Transport"
  data-testid="transport"
  data-frame={app.transport.frame}
  data-peak={app.transport.peakDb.toFixed(1)}
  data-stalls={app.transport.stalls}
  data-late={app.transport.lateMisses}
>
  <svg aria-hidden="true" width="178" height="62">
    <path d="M8 0H170V34a26 26 0 0 1 -26 26H34A26 26 0 0 1 8 34Z" fill="#0e0e0c" stroke="#5a5044" />
    <g fill="none" stroke-width="8">
      <circle cx="76.4" cy="30" r="22" stroke="#3a3630" />
      <circle cx="101.6" cy="30" r="22" stroke="#3a3630" />
      <circle cx="76.4" cy="30" r="22" stroke="#e8e6e1" stroke-dasharray="{left} {RING}" transform="rotate(90 76.4 30)" />
      <circle cx="101.6" cy="30" r="22" stroke="#e8e6e1" stroke-dasharray="{right} {RING}" transform="rotate(90 101.6 30)" />
    </g>
    <path d="M89 8.5A24 24 0 0 1 89 51.5A24 24 0 0 1 89 8.5Z" fill="#ffb000" />
    {#if app.transport.playing}
      <path d="M84 23h3.5v14H84zM90.5 23H94v14h-3.5z" fill="#1a1208" />
    {:else}
      <path d="M85 22l11 8-11 8z" fill="#1a1208" />
    {/if}
    <path d="M37 24v12M47 24l-8 6 8 6z" fill="#e8e6e1" stroke="#e8e6e1" stroke-width="1.6" />
    <circle cx="137" cy="30" r="7" fill={app.recording ? '#ff5a3c' : '#8a3a2c'} />
    {#if app.recording}<circle cx="137" cy="30" r="11" fill="none" stroke="#ff5a3c" stroke-width="1.5" />{/if}
  </svg>
  <button class="back" aria-label="Back to start" onclick={back}></button>
  <button class="play" aria-label={app.transport.playing ? 'Pause' : 'Play'} onclick={toggle}></button>
  <button class="record" aria-label="Record" aria-pressed={app.recording} onclick={record}></button>
</div>

<style>
  .notch {
    position: relative;
    width: 178px;
    height: 62px;
  }
  svg {
    display: block;
    pointer-events: none;
  }
  button {
    position: absolute;
    top: 0;
    min-width: 0;
    height: 60px;
    background: none;
    border: 0;
    border-radius: 12px;
    box-shadow: none;
  }
  .back {
    left: 10px;
    width: 54px;
  }
  .play {
    left: 64px;
    width: 50px;
  }
  .record {
    left: 114px;
    width: 54px;
  }
</style>
