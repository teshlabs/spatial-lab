<script lang="ts">
  // Stereo | Space, with what the loudness match is doing underneath.
  import { app, listen } from '../state.svelte.ts';

  const trim = $derived(app.trim[app.side]);
  const match = $derived(
    (app.match.done < 1 ? `matching ${Math.floor(app.match.done * 100)}%` : 'matched') +
      (trim < -0.05 ? `, ${trim.toFixed(1)} dB` : ''),
  );
</script>

<div>
  <div class="switch" role="group" aria-label="Listen to">
    <button aria-pressed={app.side === 'stereo'} onclick={() => listen('stereo')}>Stereo</button>
    <button aria-pressed={app.side === 'space'} onclick={() => listen('space')}>Space</button>
  </div>
  <div
    class="match"
    data-testid="match"
    data-done={app.match.done}
    data-space={app.match.space.toFixed(2)}
    data-stereo={app.match.stereo.toFixed(2)}
  >
    {match}
  </div>
</div>

<style>
  .switch {
    display: flex;
  }
  .switch button {
    padding: 0 8px;
    min-width: 62px;
  }
  .switch button:first-child {
    border-radius: 10px 0 0 10px;
  }
  .switch button:last-child {
    border-radius: 0 10px 10px 0;
  }
  .match {
    font-size: 11px;
    line-height: 14px;
    text-align: center;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
</style>
