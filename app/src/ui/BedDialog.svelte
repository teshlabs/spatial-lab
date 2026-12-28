<script lang="ts">
  // EQ and a compressor over the bed: one setting for every sound in it, and one detector, so
  // that the bed moves together.
  import { EFFECTS, newEffect, type FxType } from '../effects.ts';
  import { app, edit } from '../state.svelte.ts';

  const { onclose }: { onclose: () => void } = $props();

  const bus = $derived(app.project!.bedBus);
  const sounds = $derived(app.project!.sounds.filter((s) => s.bed).map((s) => s.name));
  const PARTS = [
    { key: 'eq', type: 'bedeq', name: 'EQ' },
    { key: 'glue', type: 'mainland', name: 'Compressor' },
  ] as const;

  const toggle = (key: 'eq' | 'glue', type: FxType) =>
    edit((p) => {
      const now = p.bedBus?.[key];
      p.bedBus = { ...p.bedBus, [key]: now ? { ...now, on: !now.on } : newEffect(type) };
    });
  const set = (key: 'eq' | 'glue', k: number, value: number) =>
    edit((p) => void (p.bedBus![key]!.p[k] = value), `bed:${key}:${k}`, 1000);
</script>

<dialog {@attach (d: HTMLDialogElement) => d.showModal()} {onclose} aria-label="Bed">
  <h2>Bed</h2>
  <p>
    {sounds.length
      ? `In the bed: ${sounds.join(', ')}.`
      : 'No sound is in the bed. Send one to it from its options, under Speakers.'}
  </p>
  <div class="parts">
    {#each PARTS as part}
      {const effect = $derived(bus?.[part.key])}
      <section>
        <button aria-pressed={!!effect?.on} onclick={() => toggle(part.key, part.type)}>{part.name}</button>
        {#if effect?.on}
          <!-- The compressor's last knob sets how far each sound listens to itself; the bed listens as one. -->
          {#each EFFECTS[part.type].controls.slice(0, part.key === 'glue' ? 7 : undefined) as control, k}
            <label>
              <span>{control.label}</span>
              <input
                type="range"
                aria-label="Bed {part.name} {control.label}"
                min={control.min}
                max={control.max}
                step={control.step}
                value={effect.p[k] ?? control.initial}
                oninput={(e) => set(part.key, k, +e.currentTarget.value)}
              />
              <output>{control.format(effect.p[k] ?? control.initial)}</output>
            </label>
          {/each}
        {/if}
      </section>
    {/each}
  </div>
  <p>The bed's compressor takes the place of a group's Bus compressor on a sound that has both.</p>
  <div class="row"><button class="primary" onclick={onclose}>Done</button></div>
</dialog>

<style>
  dialog {
    width: min(640px, calc(100% - 16px));
    max-height: calc(100% - 16px);
    overflow-y: auto;
  }
  h2,
  p {
    margin: 0 0 8px;
  }
  p {
    font-size: 14px;
    color: var(--muted);
  }
  .parts {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0 24px;
    align-content: start;
  }
  section button {
    width: 100%;
    min-height: 44px;
    margin-bottom: 8px;
  }
  label {
    display: grid;
    grid-template-columns: 6.5em minmax(0, 1fr) 4.5em;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    font-size: 14px;
  }
  output {
    text-align: right;
  }
</style>
