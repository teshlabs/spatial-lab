<script lang="ts">
  // The sounds of the song down the side, by number and colour, to pick the one in hand.
  import { app } from '../state.svelte.ts';

  const modeName = { dry: 'Dry', near: 'Near', room: 'Room', far: 'Far' };
  const sounds = $derived(app.project?.sounds ?? []);
  const chosen = $derived(Math.min(app.selected, sounds.length - 1));
</script>

<ul aria-label="Objects">
  <li class="heading"><span>Objects</span><span>{sounds.length}</span></li>
  {#each sounds as s, i (s.id)}
    <li>
      <button aria-pressed={i === chosen} onclick={() => (app.selected = i)}>
        <span class="number" style:--mark={s.colour}>{i + 1}</span>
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
    background: var(--panel);
  }
  .heading {
    display: flex;
    justify-content: space-between;
    padding: 0 8px;
    font-size: 14px;
    line-height: 30px;
    color: var(--muted);
    background: var(--bg);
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
    border-bottom: 1px solid var(--line);
    border-radius: 0;
    box-shadow: none;
  }
  button[aria-pressed='true'] {
    color: var(--text);
    background: var(--raised);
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
    color: #0f1012;
  }
  .name {
    flex: 1;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .mode {
    padding-right: 7px;
    font-size: 13px;
    color: var(--muted);
  }
  .number {
    color: var(--mark, var(--muted));
    font-weight: 700;
    background: color-mix(in srgb, var(--mark, transparent) 18%, transparent);
    border-left: 3px solid var(--mark, var(--line));
  }
</style>
