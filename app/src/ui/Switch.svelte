<script lang="ts">
  // Stereo | Space, with what the loudness match is doing underneath.
  import { app, listen } from '../state.svelte.ts';

  const trim = $derived(app.trim[app.side]);
  const match = $derived(
    (app.match.done < 1 ? `matching ${Math.floor(app.match.done * 100)}%` : 'matched') +
      (Math.abs(trim) > 0.05 ? `, ${trim > 0 ? '+' : ''}${trim.toFixed(1)} dB` : ''),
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
    gap: 2px;
    padding: 2px;
    background: #0f0c09;
    border-radius: 8px;
  }
  .switch button {
    position: relative;
    min-width: 56px;
    height: 30px;
    min-height: 30px;
    padding: 0 6px;
  }
  /* A full-size target, taking in the line about matching below. */
  .switch button::after {
    content: '';
    position: absolute;
    inset: -5px 0 -13px;
  }
  .switch button[aria-pressed='false'] {
    background: none;
    border-color: transparent;
    box-shadow: none;
  }
  .match {
    font-size: 11px;
    line-height: 12px;
    text-align: center;
    color: var(--muted);
    white-space: nowrap;
  }
</style>
