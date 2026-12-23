<script lang="ts">
  import { EFFECTS, FX, isSend, MAX_DELAYS, newEffect, ordered, type Control, type Effect, type FxType } from '../effects.ts';
  import { app, edit, freezeSound, unfreezeSound } from '../state.svelte.ts';
  import { inserts, isFrozen } from '../project.ts';
  import Master from './Master.svelte';
  import Slider from './Slider.svelte';

  let selected = $state(0);
  let open = $state<Record<string, boolean>>({});
  let dragging = $state<FxType | null>(null);
  let list = $state<HTMLElement>();

  const sounds = $derived(app.project?.sounds ?? []);
  const index = $derived(Math.min(selected, sounds.length - 1));
  const sound = $derived(sounds[index]);
  const delaysFull = $derived(sounds.filter((s) => s.effects.some((e) => e.type === 'delay')).length >= MAX_DELAYS);
  const missing = $derived(
    FX.filter(
      (t) =>
        !sound?.effects.some((e) => e.type === t) &&
        !(t === 'delay' && delaysFull) &&
        // A new insert would undo the freeze, so it waits for Unfreeze.
        !(sound && isFrozen(app.project!, sound) && !isSend(t)),
    ),
  );

  function change(f: (effects: Effect[]) => Effect[] | void, key = '') {
    edit((p) => {
      const s = p.sounds[index]!;
      const next = f(s.effects);
      if (next) s.effects = next;
    }, key);
  }

  const set = (type: FxType, k: number, value: number) =>
    change((effects) => {
      effects.find((e) => e.type === type)!.p[k] = value;
    }, `fx:${index}:${type}:${k}`);

  /** Moves an insert to the given place among the inserts. */
  function move(type: FxType, to: number) {
    const inserts = sound!.effects.filter((e) => !isSend(e.type));
    const from = inserts.findIndex((e) => e.type === type);
    const at = Math.max(0, Math.min(inserts.length - 1, to));
    if (from < 0 || from === at) return;
    change((effects) => {
      const next = effects.filter((e) => e.type !== type);
      next.splice(at, 0, effects.find((e) => e.type === type)!);
      return ordered(next);
    }, `order:${index}:${type}`);
  }

  function drag(event: PointerEvent) {
    if (!dragging || !list) return;
    // The card goes above every card whose middle the finger has passed.
    const middles = [...list.querySelectorAll<HTMLElement>('[data-insert]')]
      .filter((card) => card.dataset.insert !== dragging)
      .map((card) => card.getBoundingClientRect())
      .map((box) => box.top + box.height / 2);
    move(dragging, middles.filter((y) => event.clientY > y).length);
  }

  function keys(event: KeyboardEvent, type: FxType) {
    const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (!step) return;
    event.preventDefault();
    move(type, sound!.effects.findIndex((e) => e.type === type) + step);
  }

  const shown = (type: FxType) =>
    EFFECTS[type].controls.map((c, k) => [c, k] as [Control, number]).filter(([c]) => open[type] || !c.more);
</script>

{#if app.project && sound}
  <div class="chips">
    {#each sounds as s, i (s.id)}
      <button aria-pressed={i === index} onclick={() => (selected = i)}>{s.name}</button>
    {/each}
  </div>

  {#if isFrozen(app.project!, sound)}
    <p class="muted" role="status">
      {sound.name} is frozen: it plays a render of its effects, made at export quality.
      <button onclick={() => unfreezeSound(index)}>Unfreeze</button>
    </p>
  {:else if inserts(sound).length}
    <button class="freeze" disabled={!!app.freezing} onclick={() => freezeSound(index)}>
      {app.freezing === sound.name ? `Freezing ${sound.name}` : `Freeze ${sound.name}`}
    </button>
  {/if}

  <div bind:this={list}>
    {#each sound.effects as effect (effect.type)}
      {@render card(effect)}
    {/each}
  </div>

  {#if missing.length}
    <select
      class="add"
      aria-label="Add effect"
      value=""
      onchange={(e) => {
        const type = e.currentTarget.value as FxType;
        e.currentTarget.value = '';
        if (type) change((effects) => ordered([...effects, newEffect(type)]));
      }}
    >
      <option value="">Add effect to {sound.name}</option>
      {#each missing as type}<option value={type}>{EFFECTS[type].name}</option>{/each}
    </select>
  {/if}
  {#if delaysFull && !sound.effects.some((e) => e.type === 'delay')}
    <p class="muted">All {MAX_DELAYS} spatial delays are in use. Remove one from another sound to add it here.</p>
  {/if}

  <Master />
{:else}
  <p class="muted">Add sounds on the Mix tab first.</p>
{/if}

{#snippet card(effect: Effect)}
  {const info = $derived(EFFECTS[effect.type])}
  {const fixed = $derived(!!sound && isFrozen(app.project!, sound) && !isSend(effect.type))}
  <section class={['card', { off: !effect.on }]} aria-label={info.name} data-insert={isSend(effect.type) ? undefined : effect.type}>
    <!-- A frozen sound's inserts are in its audio, so they cannot be changed until it is unfrozen. -->
    <fieldset disabled={fixed}>
    <div class="head">
      {#if !isSend(effect.type)}
        <button
          class="grip"
          aria-label="Move {info.name}: drag, or use the arrow keys"
          onpointerdown={(e) => {
            dragging = effect.type;
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onpointermove={drag}
          onpointerup={() => (dragging = null)}
          onpointercancel={() => (dragging = null)}
          onkeydown={(e) => keys(e, effect.type)}>≡</button
        >
      {/if}
      <h3>{info.name}</h3>
      <button
        aria-label="{info.name} on"
        aria-pressed={effect.on}
        onclick={() => change((effects) => {
          const e = effects.find((x) => x.type === effect.type)!;
          e.on = !e.on;
        })}>{effect.on ? 'On' : 'Off'}</button
      >
      <button aria-label="Remove {info.name}" onclick={() => change((effects) => effects.filter((e) => e.type !== effect.type))}
        >✕</button
      >
    </div>
    {#each shown(effect.type) as [control, k]}
      <Slider {control} value={effect.p[k] ?? control.initial} onchange={(v) => set(effect.type, k, v)} />
    {/each}
    {#if effect.type === 'reverb'}
      <p class="muted">The room itself is one for the whole song: see below.</p>
    {/if}
    {#if info.controls.some((c) => c.more)}
      <button class="plain muted" aria-expanded={!!open[effect.type]} onclick={() => (open[effect.type] = !open[effect.type])}>
        {open[effect.type] ? 'Less' : 'More'}
      </button>
    {/if}
    </fieldset>
  </section>
{/snippet}

<style>
  .chips {
    display: flex;
    gap: 6px;
    overflow-x: auto;
    margin-bottom: 8px;
  }
  .chips button {
    flex: none;
  }
  .card {
    margin-bottom: 8px;
  }
  .off h3 {
    color: var(--muted);
  }
  .head {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  h3 {
    flex: 1;
    margin: 0;
    font-size: 15px;
  }
  .grip {
    touch-action: none;
    cursor: grab;
  }
  .add,
  .freeze {
    width: 100%;
  }
  .freeze {
    margin-bottom: 8px;
  }
  fieldset {
    margin: 0;
    padding: 0;
    border: 0;
    min-width: 0;
  }
</style>
