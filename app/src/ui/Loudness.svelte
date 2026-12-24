<script lang="ts">
  // Loudness, true peak and the level in each ear, which leads to the Master screen.
  import { app } from '../state.svelte.ts';

  const shown = (v: number) => (v > -100 ? v.toFixed(1) : '—');
  /** How much of a bar a level in dB fills, from -48 to 0. */
  const fill = (db: number) => 100 * Math.max(0, Math.min(1, 1 + db / 48));
</script>

<button
  aria-label="Loudness {shown(app.transport.lufs)} LUFS, true peak {shown(app.transport.truePeak)} dB. Open Master"
  onclick={() => (app.screen = 'master')}
>
  <span><b>{shown(app.transport.lufs)} LUFS</b><b>{shown(app.transport.truePeak)}</b></span>
  {#each app.transport.ears as ear}
    <i><i style:width="{fill(ear)}%"></i></i>
  {/each}
</button>

<style>
  button {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    justify-content: center;
    gap: 2px;
    width: 92px;
    padding: 0;
    color: var(--muted);
    background: none;
    border: 0;
    box-shadow: none;
  }
  span {
    display: flex;
    justify-content: space-between;
    gap: 6px;
    font-size: 12px;
    line-height: 14px;
    white-space: nowrap;
  }
  b {
    font-weight: 500;
  }
  i {
    display: block;
    height: 5px;
    overflow: hidden;
    background: #090a0b;
    border-radius: 1px;
  }
  i i {
    background: var(--amber);
  }
</style>
