<script lang="ts">
  // A MIDI or OSC control set to move something by moving it: choose what, then turn the knob.
  import { controllers, describe, forget, useMidi, useOsc } from '../control/controllers.svelte.ts';
  import { MOVABLE, type Movable, type Target } from '../control/targets.ts';
  import { canTrack } from '../control/tracking.svelte.ts';
  import { app } from '../state.svelte.ts';

  const sound = $derived(app.project?.sounds[app.selected]);
  let what = $state('play');

  const chosen = $derived<Target | null>(
    what === 'play' || what === 'push' ? { kind: what } : sound ? { kind: 'sound', id: sound.id, what: what as Movable } : null,
  );
</script>

<label class="row">
  <span><b>MIDI</b><small>Knobs, faders and keys of a connected controller.</small></span>
  <input type="checkbox" aria-label="MIDI" checked={controllers.midi} onchange={(e) => void useMidi(e.currentTarget.checked)} />
</label>
{#if canTrack()}
  <label class="row">
    <span><b>OSC</b><small>Over Wi-Fi, on the port set under Listen, Head tracking.</small></span>
    <input type="checkbox" aria-label="OSC" checked={controllers.osc} onchange={(e) => useOsc(e.currentTarget.checked)} />
  </label>
{/if}
{#if controllers.problem}<p role="alert">{controllers.problem}</p>{/if}
{#if controllers.midi || controllers.osc}
  <div class="row">
    <select bind:value={what} aria-label="What to control">
      <option value="play">Play and pause</option>
      <option value="push">Master loudness</option>
      {#if sound}
        {#each Object.entries(MOVABLE) as [key, m] (key)}<option value={key}>{sound.name}: {m.name}</option>{/each}
      {/if}
    </select>
    <button aria-pressed={!!controllers.learning} onclick={() => (controllers.learning = controllers.learning ? null : chosen)}>
      {controllers.learning ? 'Move a control' : 'Learn'}
    </button>
  </div>
  <ul aria-label="Controls in use">
    {#each Object.entries(controllers.map) as [source, target] (source)}
      <li class="row"><span>{source} moves {describe(target)}</span><button aria-label="Forget {source}" onclick={() => forget(source)}>✕</button></li>
    {/each}
  </ul>
{/if}

<style>
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-height: 44px;
  }
  small {
    display: block;
    color: var(--muted);
  }
  select,
  button {
    min-height: 44px;
  }
  select {
    flex: 1;
    min-width: 0;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  p {
    color: var(--bad);
  }
</style>
