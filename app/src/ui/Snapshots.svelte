<script lang="ts">
  // Whole mixes held for quick comparison. Tap an empty letter to keep the mix there, tap a full
  // one to go back to it, hold it to replace it.
  import { captureMix, sameMix, type Mix, type Project } from '../project.ts';
  import { app, keepSnapshot, recallSnapshot, undo } from '../state.svelte.ts';

  const HOLD_MS = 600;
  const letters = ['A', 'B', 'C', 'D'];

  let timer: ReturnType<typeof setTimeout> | undefined;
  let held = false;

  // Only worth working out once something has been kept.
  const mix = $derived(app.project?.snapshots.some(Boolean) ? captureMix($state.snapshot(app.project) as Project) : null);

  function matches(slot: number): boolean {
    const kept = app.project!.snapshots[slot];
    return !!kept && !!mix && sameMix($state.snapshot(kept) as Mix, mix);
  }

  function down(slot: number) {
    held = false;
    clearTimeout(timer);
    timer = setTimeout(() => {
      held = true;
      keepSnapshot(slot);
    }, HOLD_MS);
  }

  function tap(slot: number) {
    if (held) held = false;
    else if (app.project!.snapshots[slot]) recallSnapshot(slot);
    else keepSnapshot(slot);
  }
</script>

{#if app.project}
  <div class="snapshots" role="group" aria-label="Snapshots">
    {#each letters as letter, slot}
      <button
        class={{ kept: app.project.snapshots[slot] }}
        aria-label="Snapshot {letter}{app.project.snapshots[slot] ? '' : ', empty'}"
        aria-pressed={matches(slot)}
        onpointerdown={() => down(slot)}
        onpointerup={() => clearTimeout(timer)}
        onpointercancel={() => clearTimeout(timer)}
        onpointerleave={() => clearTimeout(timer)}
        oncontextmenu={(e) => e.preventDefault()}
        onclick={() => tap(slot)}>{letter}</button
      >
    {/each}
    <button aria-label="Undo" disabled={!app.undoable} onclick={undo}>↶</button>
  </div>
{/if}

<style>
  .snapshots {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 6px;
    padding: 0 12px 8px;
  }
  button {
    user-select: none;
  }
  button:not([aria-pressed]),
  button[aria-pressed='false']:not(.kept) {
    color: var(--muted);
    border-style: dashed;
  }
  button[aria-label='Undo'] {
    border-style: solid;
    color: var(--text);
  }
  .kept {
    border-color: var(--amber);
  }
</style>
