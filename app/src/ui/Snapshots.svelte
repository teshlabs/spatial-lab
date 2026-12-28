<script lang="ts">
  // Whole mixes held for quick comparison. Tap an empty letter to keep the mix there, tap a full
  // one to go back to it, hold it to replace it.
  import { copy } from '../copy.ts';
  import { GLIDES } from '../glide.ts';
  import { captureMix, sameMix, type Mix, type Project } from '../project.ts';
  import { app, keepSnapshot, recallSnapshot } from '../state.svelte.ts';

  const HOLD_MS = 600;
  let { count = 4 }: {
    /** How many letters to offer. */
    count?: number;
  } = $props();
  const letters = $derived(['A', 'B', 'C', 'D'].slice(0, count));

  let timer: ReturnType<typeof setTimeout> | undefined;
  let held = false;

  // Only worth working out once something has been kept.
  const mix = $derived(app.project?.snapshots.some(Boolean) ? captureMix(copy(app.project) as Project) : null);

  function matches(slot: number): boolean {
    const kept = app.project!.snapshots[slot];
    return !!kept && !!mix && sameMix(copy(kept) as Mix, mix);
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
    <select aria-label="Glide time" bind:value={app.glide}>
      {#each GLIDES as s}<option value={s}>{s ? `${s} s` : 'At once'}</option>{/each}
    </select>
  </div>
{/if}

<style>
  .snapshots {
    display: flex;
    gap: 2px;
  }
  select {
    width: 76px;
  }
  button {
    width: 40px;
    padding: 0;
    user-select: none;
  }
  button[aria-pressed='false']:not(.kept) {
    color: var(--muted);
    background: none;
    border: 1px dashed var(--line);
    box-shadow: none;
  }
  .kept {
    border-color: var(--amber);
  }
</style>
