<script lang="ts">
  // Setups kept from one song for another.
  import { applyTemplate, dropTemplate, keepTemplate, makeTemplate, templates } from '../templates.ts';
  import { app, edit } from '../state.svelte.ts';

  let { onclose }: { onclose: () => void } = $props();

  let kept = $state(templates());
  let name = $state(app.project!.name);
  let said = $state('');

  function save() {
    try {
      keepTemplate(makeTemplate(name.trim(), app.project!));
      said = `Kept as ${name.trim()}.`;
    } catch {
      said = 'There is no room to keep it.';
    }
    kept = templates();
  }

  function put(i: number) {
    let count = 0;
    edit((p) => (count = applyTemplate(p, kept[i]!)));
    said = `${kept[i]!.name} put on ${count} of ${app.project!.sounds.length} sounds. Undo takes it back.`;
  }

  function drop(i: number) {
    dropTemplate(kept[i]!.name);
    kept = templates();
  }

  const open = (dialog: HTMLDialogElement) => dialog.showModal();
</script>

<dialog {@attach open} {onclose} aria-label="Templates">
  <p>A template keeps the space, the master, groups and how each sound is set. Sounds are matched by name, then by kind.</p>
  <div class="row">
    <input aria-label="Name of the template" bind:value={name} />
    <button disabled={!name.trim()} onclick={save}>Keep this setup</button>
  </div>
  <ul aria-label="Kept templates">
    {#each kept as t, i (t.name)}
      <li class="row">
        <span>{t.name}</span>
        <button onclick={() => put(i)}>Use</button>
        <button aria-label="Delete {t.name}" onclick={() => drop(i)}>✕</button>
      </li>
    {/each}
  </ul>
  <p role="status">{said}</p>
  <button class="done" onclick={onclose}>Done</button>
</dialog>

<style>
  dialog {
    width: 380px;
    max-height: calc(100% - 16px);
    overflow-y: auto;
  }
  p {
    margin: 0 0 8px;
    font-size: 14px;
    color: var(--muted);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 8px;
  }
  .row input,
  .row span {
    flex: 1;
    min-width: 0;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .done {
    float: right;
  }
</style>
