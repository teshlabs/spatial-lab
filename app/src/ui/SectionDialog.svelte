<script lang="ts">
  // Adds a named section where the ruler was held, or renames or removes the one held.
  import { app, edit, length, seconds } from '../state.svelte.ts';

  let { id, start, onclose }: { id: string | null; start: number; onclose: () => void } = $props();

  const NAMES = ['Intro', 'Verse', 'Pre', 'Hook', 'Bridge', 'Break', 'Outro'];

  const old = $derived(app.project!.sections.find((s) => s.id === id));
  let name = $state('');

  function open(dialog: HTMLDialogElement) {
    name = old?.name ?? `Section ${app.project!.sections.length + 1}`;
    dialog.showModal();
  }

  function keep() {
    const to = name.trim();
    if (!to) return;
    edit((p) => {
      const here = p.sections.find((s) => s.id === id || s.start === start);
      if (here) here.name = to;
      else {
        p.sections.push({ id: crypto.randomUUID(), name: to, start });
        p.sections.sort((a, b) => a.start - b.start);
      }
    });
    onclose();
  }

  function loop() {
    const at = app.project!.sections.findIndex((s) => s.id === id);
    const from = app.project!.sections[at]!.start;
    const to = app.project!.sections[at + 1]?.start ?? length();
    edit((p) => (p.loop = { on: true, from, to }));
    onclose();
  }

  function remove() {
    edit((p) => (p.sections = p.sections.filter((s) => s.id !== id)));
    onclose();
  }
</script>

<dialog {@attach open} {onclose} aria-label={id ? 'Section' : 'New section'}>
  <form
    onsubmit={(e) => {
      e.preventDefault();
      keep();
    }}
  >
    <label>{id ? 'Section' : 'New section'} at {seconds(old?.start ?? start)}<input bind:value={name} /></label>
    <div class="names">
      {#each NAMES as suggestion}
        <button type="button" onclick={() => (name = suggestion)}>{suggestion}</button>
      {/each}
    </div>
    <div class="actions">
      {#if id}
        <button type="button" class="danger" onclick={remove}>Delete</button>
        <button type="button" onclick={loop}>Loop it</button>
      {/if}
      <button type="button" onclick={onclose}>Cancel</button>
      <button type="submit" class="primary">OK</button>
    </div>
  </form>
</dialog>

<style>
  dialog {
    width: 340px;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .names {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 10px 0;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
  }
</style>
