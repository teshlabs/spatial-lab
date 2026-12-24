<script lang="ts">
  // A group's name, and the way to take it apart.
  import { membersOf, ungroup } from '../../console/strips.ts';
  import { app, edit, openGiveWay, openGlue, removeGiveWay, removeGlue } from '../../state.svelte.ts';

  let { id, onclose }: { id: string; onclose: () => void } = $props();

  const group = $derived(app.project!.groups.find((g) => g.id === id));
</script>

<dialog {@attach (d: HTMLDialogElement) => d.showModal()} {onclose} aria-label="Group">
  {#if group}
    <label>
      Name
      <input
        value={group.name}
        onchange={(e) => edit((p) => {
          const g = p.groups.find((x) => x.id === id)!;
          g.name = e.currentTarget.value.trim() || g.name;
        })}
      />
    </label>
    <p>{membersOf(app.project!, id).map((i) => app.project!.sounds[i]!.name).join(', ')}</p>
    <p class="plugin">
      <button
        onclick={() => {
          const which = id;
          onclose();
          openGlue(which);
        }}>{group.glue ? 'Open Third Mainland' : 'Add Third Mainland'}</button
      >
      {#if group.glue}<button onclick={() => removeGlue(id)}>Remove Third Mainland</button>{/if}
    </p>
    <p class="plugin">
      <button
        onclick={() => {
          // Closing clears the id this reads.
          const target = { group: id };
          onclose();
          openGiveWay(target);
        }}>{group.giveWay ? 'Open Give Way' : 'Add Give Way'}</button
      >
      {#if group.giveWay}<button onclick={() => removeGiveWay({ group: id })}>Remove Give Way</button>{/if}
    </p>
  {/if}
  <div>
    <button
      class="danger"
      onclick={() => {
        edit((p) => ungroup(p, id));
        onclose();
      }}>Ungroup</button
    >
    <button class="primary" onclick={onclose}>Done</button>
  </div>
</dialog>

<style>
  dialog {
    width: 300px;
  }
  label {
    display: grid;
    grid-template-columns: 52px 1fr;
    align-items: center;
    gap: 8px;
  }
  p {
    color: var(--muted);
  }
  .plugin {
    display: flex;
    gap: 8px;
  }
  div {
    display: flex;
    justify-content: space-between;
  }
</style>
