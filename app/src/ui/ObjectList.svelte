<script lang="ts">
  // The sounds of the song down the side, by number and colour, to pick the one in hand.
  import { found } from '../find.ts';
  import { app, pick, pickSeveral } from '../state.svelte.ts';

  const modeName = { dry: 'Dry', near: 'Near', room: 'Room', far: 'Far' };
  const sounds = $derived(app.project?.sounds ?? []);
  const chosen = $derived(Math.min(app.selected, sounds.length - 1));
</script>

<ul aria-label="Objects">
  <li class="heading">
    <span>Objects {sounds.length}</span>
    <button class="several" aria-pressed={app.picking} onclick={() => pickSeveral(!app.picking)}>Several</button>
  </li>
  <li class="find"><input type="search" aria-label="Find sounds" placeholder="Find" bind:value={app.find} /></li>
  {#each sounds as s, i (s.id)}
    <li hidden={!found(app.project!, s, app.find)}>
      <button aria-pressed={app.picking ? app.picked.includes(s.id) : i === chosen} onclick={() => (app.picking ? pick(s.id) : (app.selected = i))}>
        <span class="number" style:background={s.colour}>{i + 1}</span>
        <span class="name">{s.name}</span>
        <span class="mode">{modeName[s.mode]}</span>
      </button>
    </li>
  {/each}
</ul>

<style>
  ul {
    z-index: 1;
    min-height: 0;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
    background: #1f1b16;
    box-shadow: 3px 0 6px #0009;
  }
  .heading {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding-left: 8px;
    font-size: 14px;
    color: var(--muted);
    background: #17130f;
  }
  button {
    justify-content: flex-start;
    gap: 7px;
    width: 100%;
    height: 40px;
    padding: 0;
    text-align: left;
    background: none;
    border: 0;
    border-bottom: 1px solid #0d0b09;
    border-radius: 0;
    box-shadow: none;
  }
  .find input {
    box-sizing: border-box;
    width: 100%;
    height: 40px;
    font-size: 15px;
    border-radius: 0;
  }
  button.several {
    justify-content: center;
    width: auto;
    padding: 0 12px;
    font-size: 14px;
  }
  button[aria-pressed='true'] {
    color: var(--text);
    background: linear-gradient(#4f3d2a, #3f3022);
    box-shadow: none;
  }
  .number {
    align-self: stretch;
    display: flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 26px;
    font-weight: 700;
    color: #17100a;
  }
  .name {
    flex: 1;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .mode {
    padding-right: 7px;
    font-size: 14px;
    color: var(--muted);
  }
</style>
