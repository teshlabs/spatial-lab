<script lang="ts">
  // Every step that can be gone back or forward to; a tap goes there.
  import { goTo, steps } from '../state.svelte.ts';

  let { onclose }: { onclose: () => void } = $props();
  let list = $state(steps());
  const rows = $derived([{ at: 0, name: 'The earliest kept' }, ...list.names.map((name, i) => ({ at: i + 1, name }))].reverse());

  function go(to: number) {
    goTo(to);
    list = steps();
  }
  function open(dialog: HTMLDialogElement) {
    dialog.showModal();
  }
</script>

<dialog {@attach open} {onclose} aria-label="History">
  <header>
    <h2>History</h2>
    <button onclick={onclose}>Done</button>
  </header>
  <ol>
    {#each rows as row (row.at)}
      <li><button aria-current={row.at === list.at ? 'step' : undefined} class={{ ahead: row.at > list.at }} onclick={() => go(row.at)}>{row.name}</button></li>
    {/each}
  </ol>
</dialog>

<style>
  dialog {
    width: 420px;
    max-height: 340px;
  }
  header {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  h2 {
    margin: 0;
    font-size: 20px;
  }
  ol {
    margin: 8px 0 0;
    padding: 0;
    list-style: none;
  }
  li button {
    width: 100%;
    margin-bottom: 4px;
    text-align: left;
  }
  [aria-current] {
    border-color: var(--amber);
    color: var(--amber);
  }
  .ahead {
    color: var(--muted);
  }
</style>
