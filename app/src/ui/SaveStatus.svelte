<script lang="ts">
  // Each file on its way to Downloads, and each just saved, with what can be done with it.
  import { app, cancelSave, dismissSave, handOver, retrySave } from '../state.svelte.ts';

  // The newest last; three are as many as the screen has room for.
  const shown = $derived(app.saves.filter((s) => s.state !== 'cancelled').slice(-3));
</script>

{#if shown.length}
  <ul class="saves" aria-label="Saving">
    {#each shown as save (save.id)}
      <li role="status">
        {#if save.state === 'saved'}
          <span>Saved to Downloads: {save.savedAs}</span>
          <button onclick={() => handOver(save, 'open')}>Open</button>
          <button onclick={() => handOver(save, 'share')}>Share</button>
          <button aria-label="Dismiss {save.savedAs}" onclick={() => dismissSave(save.id)}>✕</button>
        {:else if save.state === 'failed'}
          <span class="bad">{save.name} was not saved. {save.reason}</span>
          <button onclick={() => retrySave(save.id)}>Try again</button>
          <button aria-label="Dismiss {save.name}" onclick={() => dismissSave(save.id)}>✕</button>
        {:else}
          <span>{save.state === 'waiting' ? 'Waiting to save' : 'Saving'} {save.name}: {Math.floor(save.done * 100)}%</span>
          <progress max="1" value={save.done}></progress>
          <button onclick={() => cancelSave(save.id)}>Cancel</button>
        {/if}
      </li>
    {/each}
  </ul>
{/if}

<style>
  .saves {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    padding: 2px 8px;
    background: #211c17;
    border: 1px solid var(--line);
    border-radius: 8px;
    box-shadow: 0 3px 10px #000a;
    font-size: 14px;
  }
  span {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  progress {
    width: 120px;
    accent-color: var(--brand-line);
  }
  button {
    min-width: 40px;
    min-height: 40px;
    flex: none;
  }
</style>
