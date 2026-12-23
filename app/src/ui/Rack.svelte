<script lang="ts">
  import { EFFECTS, FX, isSend, MAX_DELAYS, newEffect, ordered, swapSides, type Effect, type FxType } from '../effects.ts';
  import { app, edit, freezeSound, unfreezeSound } from '../state.svelte.ts';
  import { inserts, isFrozen } from '../project.ts';
  import Knob from './Knob.svelte';
  import ObjectList from './ObjectList.svelte';
  import PluginFrame from './PluginFrame.svelte';

  /** The effect whose face is up. */
  let face = $state<FxType | null>(null);
  let dragging = $state<FxType | null>(null);
  let list = $state<HTMLElement>();

  const sounds = $derived(app.project?.sounds ?? []);
  const index = $derived(Math.min(app.selected, sounds.length - 1));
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

  const shown = $derived(sound?.effects.find((e) => e.type === face));
  const frozen = $derived(!!sound && isFrozen(app.project!, sound));
  // A frozen sound's inserts are in its audio, so they cannot be changed until it is unfrozen.
  const fixed = (type: FxType) => frozen && !isSend(type);

  // An undo can take away the effect whose face is up.
  $effect(() => {
    if (face && !shown) face = null;
  });

  const toggle = (type: FxType) =>
    change((effects) => {
      const e = effects.find((x) => x.type === type)!;
      e.on = !e.on;
    });

  /** Whether a lane is moving this control. */
  const moved = (type: FxType, k: number) =>
    !!app.project?.lanes.some((l) => l.target === sound!.id && l.control === `fx.${type}.${k}` && l.points.length);
</script>

{#if app.project && sound}
  <div class="rack">
    <ObjectList />

    <div class="chain">
      <div class="top">
        <h1>{sound.name}</h1>
        {#if frozen}
          <p role="status">{sound.name} is frozen: it plays a render of its effects, made at export quality.</p>
          <button onclick={() => unfreezeSound(index)}>Unfreeze</button>
        {:else if inserts(sound).length}
          <button class="freeze" disabled={!!app.freezing} onclick={() => freezeSound(index)}>
            {app.freezing === sound.name ? `Freezing ${sound.name}` : `Freeze ${sound.name}`}
          </button>
        {/if}
      </div>

      <div class="cards" bind:this={list}>
        {#each sound.effects as effect (effect.type)}
          {const name = $derived(EFFECTS[effect.type].name)}
          <section class={['card', { off: !effect.on }]} aria-label={name} data-insert={isSend(effect.type) ? undefined : effect.type}>
            {#if !isSend(effect.type)}
              <button
                class="grip"
                aria-label="Move {name}: drag, or use the arrow keys"
                disabled={fixed(effect.type)}
                onpointerdown={(e) => {
                  dragging = effect.type;
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onpointermove={drag}
                onpointerup={() => (dragging = null)}
                onpointercancel={() => (dragging = null)}
                onkeydown={(e) => keys(e, effect.type)}>≡</button
              >
            {:else}
              <span class="send">send</span>
            {/if}
            <button class="open" aria-label="Open {name}" onclick={() => (face = effect.type)}>{name}</button>
            <button aria-label="{name} on" aria-pressed={effect.on} disabled={fixed(effect.type)} onclick={() => toggle(effect.type)}
              >{effect.on ? 'On' : 'Off'}</button
            >
            <button
              aria-label="Remove {name}"
              disabled={fixed(effect.type)}
              onclick={() => change((effects) => effects.filter((e) => e.type !== effect.type))}>✕</button
            >
          </section>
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
        <p>All {MAX_DELAYS} spatial delays are in use. Remove one from another sound to add it here.</p>
      {/if}
    </div>
  </div>

  {#if shown}
    {const info = $derived(EFFECTS[shown.type])}
    {const still = $derived(fixed(shown.type))}
    <PluginFrame
      title={info.name}
      number={index + 1}
      name={sound.name}
      colour={sound.colour}
      side={shown.side ?? 'A'}
      frozen={still}
      on={shown.on}
      onback={() => (face = null)}
      onswap={() => change((effects) => swapSides(effects.find((e) => e.type === shown.type)!))}
      onfreeze={isSend(shown.type) ? undefined : () => (frozen ? unfreezeSound(index) : freezeSound(index))}
      onon={() => toggle(shown.type)}
    >
      <div class="knobs">
        {#each info.controls as control, k}
          {#if control.choices}
            <div class="choices" role="group" aria-label={control.label}>
              <span>{control.label}</span>
              {#each control.choices as choice}
                <button
                  aria-pressed={(shown.p[k] ?? control.initial) === choice.value}
                  disabled={still}
                  onclick={() => set(shown.type, k, choice.value)}>{choice.label}</button
                >
              {/each}
            </div>
          {:else}
            <Knob
              {control}
              value={shown.p[k] ?? control.initial}
              disabled={still}
              moved={moved(shown.type, k)}
              onchange={(v) => set(shown.type, k, v)}
            />
          {/if}
        {/each}
      </div>
      {#if shown.type === 'reverb'}
        <p class="muted">The room itself is one for the whole song. Set it on the Master screen.</p>
      {/if}
    </PluginFrame>
  {/if}
{:else}
  <p class="empty">This song has no sounds. Add some in the Console.</p>
{/if}

<style>
  .rack {
    display: grid;
    grid-template-columns: 158px minmax(0, 1fr);
    height: 100%;
  }
  .chain {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-height: 0;
    padding: 8px 14px;
    overflow-y: auto;
  }
  .chain > :global(*) {
    flex: none;
  }
  .top {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 40px;
  }
  .top h1 {
    flex: 1;
    font-size: 20px;
  }
  .top p,
  .chain > p {
    margin: 0;
    font-size: 14px;
    color: var(--muted);
  }
  /* One column, so that dragging up and down is the whole of reordering. */
  .cards {
    display: grid;
    grid-template-columns: minmax(0, 460px);
    gap: 6px;
  }
  .card {
    padding: 4px 10px;
    display: flex;
    gap: 6px;
    align-items: center;
    background: linear-gradient(#2f2922, #211c17);
    box-shadow: inset 0 1px 0 #5a5044, 0 2px 5px #000;
  }
  .open {
    flex: 1;
    justify-content: flex-start;
    height: 40px;
    font-size: 19px;
  }
  .off .open {
    color: var(--muted);
  }
  .grip {
    padding: 0;
    touch-action: none;
    cursor: grab;
  }
  .send {
    width: 40px;
    font-size: 12px;
    text-align: center;
    color: var(--muted);
  }
  .add {
    max-width: 320px;
  }
  .knobs {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
    gap: 14px 24px;
    max-width: 760px;
  }
  .choices {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 112px;
    text-align: center;
    font-size: 14px;
    font-weight: 600;
  }
  .empty {
    padding: 0 16px;
  }
</style>
