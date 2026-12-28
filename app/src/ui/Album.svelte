<script lang="ts">
  // Several songs as one album: chosen, put in order, and said which run into the next.
  import { app, makeAlbum, stopAlbum } from '../state.svelte.ts';
  import SaveStatus from './SaveStatus.svelte';

  let { onclose }: { onclose: () => void } = $props();

  let order = $state(app.projects.map((p) => ({ id: p.id, name: p.name, chosen: false, joined: false })).reverse());
  let side = $state<'binaural' | 'stereo'>('stereo');
  const chosen = $derived(order.filter((s) => s.chosen));

  function move(at: number, by: -1 | 1) {
    const next = [...order];
    [next[at], next[at + by]] = [next[at + by]!, next[at]!];
    order = next;
  }
  function open(dialog: HTMLDialogElement) {
    dialog.showModal();
  }
  function close() {
    stopAlbum();
    onclose();
  }
</script>

<dialog {@attach open} onclose={close} aria-label="Album">
  <header>
    <h2>Album</h2>
    <button onclick={close}>Done</button>
  </header>
  <p>Choose the songs and put them in order. A song that runs into the next has no gap after it, and its rooms ring on into the next.</p>
  <ol>
    {#each order as song, i (song.id)}
      <li>
        <label><input type="checkbox" bind:checked={song.chosen} /> <b>{song.name}</b></label>
        <label><input type="checkbox" bind:checked={song.joined} disabled={!song.chosen} aria-label="{song.name} runs into the next" /> Runs into the next</label>
        <button aria-label="Move {song.name} up" disabled={i === 0} onclick={() => move(i, -1)}>▲</button>
        <button aria-label="Move {song.name} down" disabled={i === order.length - 1} onclick={() => move(i, 1)}>▼</button>
      </li>
    {/each}
  </ol>
  <div class="make">
    <div role="group" aria-label="Which mix">
      <button aria-pressed={side === 'stereo'} onclick={() => (side = 'stereo')}>Stereo</button>
      <button aria-pressed={side === 'binaural'} onclick={() => (side = 'binaural')}>Binaural</button>
    </div>
    <button class="primary" disabled={chosen.length < 2 || app.album !== null} onclick={() => void makeAlbum(chosen.map(({ id, joined }) => ({ id, joined })), side)}>
      {app.album === null ? 'Render album' : `${Math.floor(app.album * 100)}%`}
    </button>
  </div>
  {#each app.problems as problem}<p class="bad" role="alert">{problem}</p>{/each}
  <SaveStatus />
</dialog>

<style>
  dialog {
    width: 620px;
    max-height: 396px;
  }
  header,
  .make {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  h2 {
    margin: 0;
    font-size: 20px;
  }
  ol {
    margin: 0 0 8px;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 8px;
    border-top: 1px solid var(--line);
    padding: 4px 0;
  }
  li label:first-child {
    flex: 1;
  }
  label {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
  }
  p {
    font-size: 14px;
    color: var(--muted);
  }
  input {
    width: 24px;
    height: 24px;
    accent-color: var(--amber);
  }
  .bad {
    color: var(--bad);
  }
</style>
