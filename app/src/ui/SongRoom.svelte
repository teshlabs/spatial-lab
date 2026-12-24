<script lang="ts">
  // The room every send feeds, and keeping room for speech: both belong to the whole song.
  import { REVERB, type Control } from '../effects.ts';
  import { NO_SPACE, SPACE_MODES, SPACE_NAMES, type SpaceMode } from '../make-space.ts';
  import { app, edit } from '../state.svelte.ts';
  import Knob from './Knob.svelte';

  let { onclose }: { onclose: () => void } = $props();

  const seconds = (v: number) => `${v.toFixed(1)} s`;
  const room: [keyof typeof REVERB, Control][] = [
    ['seconds', { label: 'Time', min: 0.2, max: 6, step: 0.1, initial: REVERB.seconds, format: seconds }],
    ['damping', { label: 'Damping', min: 0, max: 0.9, step: 0.01, initial: REVERB.damping, shown: 100, format: (v) => `${Math.round(v * 100)}%` }],
    ['predelayMs', { label: 'Pre-delay', min: 0, max: 100, step: 1, initial: REVERB.predelayMs, format: (v) => `${v} ms` }],
  ];
  const amount: Control = {
    label: 'Amount', min: 0.25, max: 1.5, step: 0.05, initial: NO_SPACE.amount, shown: 100, format: (v) => `${Math.round(v * 100)}%`,
  };

  // Choosing a way of making space picks the likely voice if none is chosen yet.
  function setMode(mode: SpaceMode) {
    edit((p) => {
      p.makeSpace.mode = mode;
      if (!p.sounds.some((s) => s.id === p.makeSpace.voice)) {
        p.makeSpace.voice = (p.sounds.find((s) => s.role === 'spotlight') ?? p.sounds[0])?.id ?? null;
      }
    });
  }
</script>

<dialog {@attach (d: HTMLDialogElement) => d.showModal()} {onclose} aria-label="Room and speech">
  <section aria-label="Reverb room">
    <h3>Reverb room</h3>
    <div class="knobs">
      {#each room as [key, control]}
        <Knob {control} value={app.project!.returns[0]!.reverb![key]} onchange={(v) => edit((p) => (p.returns[0]!.reverb![key] = v), `room:${key}`)} />
      {/each}
    </div>
  </section>
  <section aria-label="Make space">
    <h3>Make space for speech</h3>
    <div class="picks">
      <label>
        While it talks
        <select value={app.project!.makeSpace.mode} onchange={(e) => setMode(e.currentTarget.value as SpaceMode)}>
          {#each SPACE_MODES as mode}<option value={mode}>{SPACE_NAMES[mode]}</option>{/each}
        </select>
      </label>
      {#if app.project!.makeSpace.mode !== 'off'}
        <label>
          Speech is
          <select value={app.project!.makeSpace.voice} onchange={(e) => edit((p) => (p.makeSpace.voice = e.currentTarget.value))}>
            {#each app.project!.sounds as sound (sound.id)}<option value={sound.id}>{sound.name}</option>{/each}
          </select>
        </label>
        <Knob control={amount} value={app.project!.makeSpace.amount} onchange={(v) => edit((p) => (p.makeSpace.amount = v), 'space')} />
      {/if}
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
    align-items: flex-end;
    gap: 10px;
    --knob-width: 80px;
    --knob-size: 56px;
  }
  label {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
    font-size: 13px;
    color: var(--muted);
  }
  form {
    display: flex;
    justify-content: flex-end;
    margin-top: 8px;
  }
</style>
