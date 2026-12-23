<script lang="ts">
  // One tap says why the last change was made. Ignoring the row costs nothing.
  import { openDecision, REASONS, type Reason } from '../decisions.ts';
  import { app, edit } from '../state.svelte.ts';

  let noting = $state(false);

  const open = $derived(app.project ? openDecision(app.project) : undefined);
  const name = $derived(app.project?.sounds.find((s) => s.id === open?.soundId)?.name);

  function toggle(reason: Reason) {
    edit((p) => {
      const d = openDecision(p)!;
      d.reason = d.reason.includes(reason) ? d.reason.filter((r) => r !== reason) : [...d.reason, reason];
    });
  }

  const label = (r: Reason) => r[0]!.toUpperCase() + r.slice(1);
</script>

{#if open}
  <div class="reasons" role="group" aria-label="Why did you change {name}?">
    <div class="ask">Why did you change {name}?</div>
    <div class="chips">
      {#each REASONS as reason}
        <button aria-label={label(reason)} aria-pressed={open.reason.includes(reason)} onclick={() => toggle(reason)}
          >{reason === 'space for vox' ? 'For vox' : label(reason)}</button
        >
      {/each}
      <button aria-pressed={!!open.note} aria-expanded={noting} onclick={() => (noting = !noting)}>Note</button>
    </div>
    {#if noting}
      <input
        aria-label="Note about {name}"
        placeholder="What did you hear?"
        value={open.note}
        onchange={(e) => {
          edit((p) => (openDecision(p)!.note = e.currentTarget.value.trim()));
          noting = false;
        }}
      />
    {/if}
  </div>
{/if}

<style>
  .ask {
    margin-bottom: 3px;
    font-size: 13px;
    color: var(--muted);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  /* All in sight, so that each reason is one tap. */
  .chips {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 4px;
  }
  .chips button {
    min-width: 0;
    padding: 0 2px;
    font-size: 14px;
  }
  input {
    box-sizing: border-box;
    width: 100%;
    margin-top: 4px;
  }
</style>
