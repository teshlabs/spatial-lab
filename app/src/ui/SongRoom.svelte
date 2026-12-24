<script lang="ts">
  // The room every send feeds, and Give Way for the whole mix: both belong to the song.
  import { REVERB, type Control } from '../effects.ts';
  import { app, edit, openGiveWay, removeGiveWay } from '../state.svelte.ts';
  import Knob from './Knob.svelte';

  let { onclose }: { onclose: () => void } = $props();

  const seconds = (v: number) => `${v.toFixed(1)} s`;
  const room: [keyof typeof REVERB, Control][] = [
    ['seconds', { label: 'Time', min: 0.2, max: 6, step: 0.1, initial: REVERB.seconds, format: seconds }],
    ['damping', { label: 'Damping', min: 0, max: 0.9, step: 0.01, initial: REVERB.damping, shown: 100, format: (v) => `${Math.round(v * 100)}%` }],
    ['predelayMs', { label: 'Pre-delay', min: 0, max: 100, step: 1, initial: REVERB.predelayMs, format: (v) => `${v} ms` }],
  ];
</script>

<dialog {@attach (d: HTMLDialogElement) => d.showModal()} {onclose} aria-label="Room and voice">
  <section aria-label="Reverb room">
    <h3>Reverb room</h3>
    <div class="knobs">
      {#each room as [key, control]}
        <Knob {control} value={app.project!.returns[0]!.reverb![key]} onchange={(v) => edit((p) => (p.returns[0]!.reverb![key] = v), `room:${key}`)} />
      {/each}
    </div>
  </section>
  <section aria-label="Give Way">
    <h3>Make room for a voice</h3>
    <div class="picks">
      <button
        onclick={() => {
          onclose();
          openGiveWay('mix');
        }}>{app.project!.giveWay ? 'Open Give Way' : 'Add Give Way'}</button
      >
      {#if app.project!.giveWay}<button onclick={() => removeGiveWay('mix')}>Remove</button>{/if}
    </div>
  </section>
  <form method="dialog"><button class="primary">Done</button></form>
</dialog>

<style>
  dialog {
    width: 420px;
  }
  h3 {
    margin: 0 0 4px;
    font-size: 15px;
  }
  .knobs {
    display: flex;
    justify-content: space-around;
    --knob-width: 90px;
    --knob-size: 60px;
  }
  .picks {
    display: flex;
    gap: 8px;
  }
  form {
    display: flex;
    justify-content: flex-end;
    margin-top: 8px;
  }
</style>
