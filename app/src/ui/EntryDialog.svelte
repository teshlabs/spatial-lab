<script lang="ts">
  // One logged change: why it was made, and how it stands. Setting the standing here is the
  // mixer's own word, and the entry records that.
  import { REASONS, setStanding, type Reason } from '../decisions.ts';
  import { STANDINGS } from '../notebook.ts';
  import { app, edit } from '../state.svelte.ts';

  let { id, onclose }: { id: string; onclose: () => void } = $props();

  const entry = $derived(app.project!.decisions.find((d) => d.id === id));
  const name = $derived(app.project!.sounds.find((s) => s.id === entry?.soundId)?.name);
  const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1);

  function toggle(reason: Reason) {
    edit((p) => {
      const d = p.decisions.find((x) => x.id === id)!;
      d.reason = d.reason.includes(reason) ? d.reason.filter((r) => r !== reason) : [...d.reason, reason];
    });
  }

  function open(dialog: HTMLDialogElement) {
    dialog.showModal();
  }
</script>

{#if entry}
  <dialog {@attach open} {onclose} aria-label="{name}: why and standing">
    <h2>{name}</h2>
    <div class="row" role="group" aria-label="Why">
      {#each REASONS as reason}
        <button aria-pressed={entry.reason.includes(reason)} onclick={() => toggle(reason)}>{capital(reason)}</button>
      {/each}
    </div>
    <input
      aria-label="Note"
      placeholder="What did you hear?"
      value={entry.note}
      onchange={(e) => edit((p) => (p.decisions.find((x) => x.id === id)!.note = e.currentTarget.value.trim()))}
    />
    <div class="row" role="group" aria-label="Standing">
      {#each STANDINGS as standing}
        <button aria-pressed={entry.standing === standing} onclick={() => edit((p) => setStanding(p, id, standing, 'hand'))}
          >{capital(standing)}</button
        >
      {/each}
    </div>
    <div class="actions"><button class="primary" onclick={onclose}>Done</button></div>
  </dialog>
{/if}

<style>
  dialog {
    width: 420px;
  }
  h2 {
    margin: 0 0 8px;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  input {
    width: 100%;
    margin: 10px 0;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    margin-top: 10px;
  }
</style>
